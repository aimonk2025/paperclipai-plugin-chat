import { definePlugin, runWorker } from "@paperclipai/plugin-sdk";
import type { PluginContext } from "@paperclipai/plugin-sdk";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ChatMessage {
  id: string;
  role: "user" | "agent";
  text: string;
  timestamp: string;
  agentId?: string;
}

export interface AgentStreamEvent {
  type: "chunk" | "done" | "error";
  text: string;
}

interface ChatSession {
  sessionId: string;
  agentId: string;
  companyId: string;
  userId: string;
  createdAt: string;
  lastActivityAt: string;
}

// ---------------------------------------------------------------------------
// State helpers
// ---------------------------------------------------------------------------

const HISTORY_SCOPE = "instance" as const;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 20;
const MAX_PROMPT_LENGTH = 10_000;

function historyKey(sessionId: string): string {
  return `chat:history:${sessionId}`;
}

function sessionKey(sessionId: string): string {
  return `chat:session:${sessionId}`;
}

function sessionsIndexKey(companyId: string, userId: string): string {
  return `chat:sessions:${companyId}:${userId}`;
}

function rateLimitKey(companyId: string, userId: string): string {
  return `chat:ratelimit:${companyId}:${userId}`;
}

async function getHistory(ctx: PluginContext, sessionId: string): Promise<ChatMessage[]> {
  const stored = await ctx.state.get({
    scopeKind: HISTORY_SCOPE,
    stateKey: historyKey(sessionId),
  });
  return (stored as ChatMessage[]) ?? [];
}

async function appendHistory(
  ctx: PluginContext,
  sessionId: string,
  messages: ChatMessage[],
): Promise<void> {
  const existing = await getHistory(ctx, sessionId);
  await ctx.state.set(
    { scopeKind: HISTORY_SCOPE, stateKey: historyKey(sessionId) },
    [...existing, ...messages],
  );
}

async function getSessionMeta(
  ctx: PluginContext,
  sessionId: string,
): Promise<ChatSession | null> {
  const stored = await ctx.state.get({
    scopeKind: HISTORY_SCOPE,
    stateKey: sessionKey(sessionId),
  });
  return (stored as ChatSession) ?? null;
}

async function saveSessionMeta(ctx: PluginContext, meta: ChatSession): Promise<void> {
  await ctx.state.set(
    { scopeKind: HISTORY_SCOPE, stateKey: sessionKey(meta.sessionId) },
    meta as unknown,
  );
  // Maintain per-user sessions index
  const indexKey = sessionsIndexKey(meta.companyId, meta.userId);
  const existing = ((await ctx.state.get({ scopeKind: HISTORY_SCOPE, stateKey: indexKey })) as string[]) ?? [];
  if (!existing.includes(meta.sessionId)) {
    await ctx.state.set({ scopeKind: HISTORY_SCOPE, stateKey: indexKey }, [meta.sessionId, ...existing]);
  }
}

async function checkRateLimit(ctx: PluginContext, companyId: string, userId: string): Promise<void> {
  const key = rateLimitKey(companyId, userId);
  const now = Date.now();
  const timestamps = ((await ctx.state.get({ scopeKind: HISTORY_SCOPE, stateKey: key })) as number[]) ?? [];
  const recent = timestamps.filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  if (recent.length >= RATE_LIMIT_MAX) {
    throw new Error("Rate limit exceeded: max 20 messages per minute");
  }
  await ctx.state.set({ scopeKind: HISTORY_SCOPE, stateKey: key }, [...recent, now]);
}

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

// ---------------------------------------------------------------------------
// Plugin definition
// ---------------------------------------------------------------------------

const plugin = definePlugin({
  async setup(ctx) {
    // ── Data: list agents ────────────────────────────────────────────
    ctx.data.register("agents", async (_params) => {
      // Fix 5: Use caller's companyId — never trust caller-supplied companyId
      const companyId = ctx.caller.companyId;
      if (!companyId) return { agents: [] };
      const agents = await ctx.agents.list({ companyId });
      return {
        agents: agents.map((a) => ({
          id: a.id,
          name: a.name,
          role: a.role,
          urlKey: a.urlKey,
          title: (a as unknown as Record<string, unknown>).title ?? null,
        })),
      };
    });

    // ── Data: message history for a session ──────────────────────────
    ctx.data.register("history", async (params) => {
      const { sessionId, companyId } = params as {
        sessionId?: string;
        companyId?: string;
      };
      if (!sessionId || !companyId) return { messages: [] };

      // Fix 1: IDOR — verify caller owns this session
      const session = await getSessionMeta(ctx, sessionId);
      if (!session || session.userId !== ctx.caller.userId) {
        throw new Error("Not authorized to access this session");
      }

      const messages = await getHistory(ctx, sessionId);
      return { messages };
    });

    // ── Data: session metadata ───────────────────────────────────────
    ctx.data.register("session", async (params) => {
      const { sessionId } = params as { sessionId?: string };
      if (!sessionId) return null;
      const meta = await getSessionMeta(ctx, sessionId);
      if (!meta || meta.userId !== ctx.caller.userId) return null;
      return meta;
    });

    // ── Data: list sessions for a company ────────────────────────────
    ctx.data.register("sessions", async (_params) => {
      // Fix 4: Use caller's companyId and userId — only return caller's own sessions
      const companyId = ctx.caller.companyId;
      const userId = ctx.caller.userId;
      if (!companyId || !userId) return { sessions: [] };
      const indexKey = sessionsIndexKey(companyId, userId);
      const sessionIds = ((await ctx.state.get({ scopeKind: HISTORY_SCOPE, stateKey: indexKey })) as string[]) ?? [];
      const sessions = (
        await Promise.all(sessionIds.map((sid) => getSessionMeta(ctx, sid)))
      ).filter(Boolean) as ChatSession[];
      return { sessions };
    });

    // ── Action: create a new agent session ───────────────────────────
    ctx.actions.register("create-session", async (params) => {
      const { agentId } = params as { agentId: string };
      // Fix #5: always use caller's companyId
      const companyId = ctx.caller.companyId;
      const userId = ctx.caller.userId;
      if (!agentId || !companyId || !userId) {
        throw new Error("agentId is required and caller must be authenticated");
      }

      const session = await ctx.agents.sessions.create(agentId, companyId);
      const meta: ChatSession = {
        sessionId: session.sessionId,
        agentId,
        companyId,
        userId,
        createdAt: new Date().toISOString(),
        lastActivityAt: new Date().toISOString(),
      };
      await saveSessionMeta(ctx, meta);
      return { sessionId: session.sessionId };
    });

    // ── Action: send a message and stream the response ───────────────
    ctx.actions.register("send-message", async (params) => {
      const { agentId, sessionId, prompt } = params as {
        agentId: string;
        sessionId: string;
        prompt: string;
      };

      if (!agentId || !sessionId || !prompt?.trim()) {
        throw new Error("agentId, sessionId, and prompt are required");
      }

      // Fix 7: Max prompt length
      if (prompt.length > MAX_PROMPT_LENGTH) {
        throw new Error(`Message too long (max ${MAX_PROMPT_LENGTH} chars)`);
      }

      // Fix 2: IDOR — verify caller owns this session
      const sessionMeta = await getSessionMeta(ctx, sessionId);
      if (!sessionMeta || sessionMeta.userId !== ctx.caller.userId) {
        throw new Error("Not authorized to send messages to this session");
      }

      // Fix 6: Rate limiting — sliding window 20/min per user
      await checkRateLimit(ctx, ctx.caller.companyId, ctx.caller.userId);

      // Use trusted values from session meta (never caller-supplied companyId/agentId)
      const companyId = sessionMeta.companyId;
      const channel = `agent:${agentId}:${sessionId}`;
      ctx.streams.open(channel, companyId);

      // Persist user message
      const userMsg: ChatMessage = {
        id: generateId(),
        role: "user",
        text: prompt.trim(),
        timestamp: new Date().toISOString(),
        agentId,
      };
      await appendHistory(ctx, sessionId, [userMsg]);

      let agentText = "";
      const TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes

      try {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => {
            reject(new Error("Agent response timed out after 5 minutes"));
          }, TIMEOUT_MS);

          ctx.agents.sessions
            .sendMessage(sessionId, companyId, {
              prompt: prompt.trim(),
              onEvent: (event) => {
                if (event.eventType === "chunk" && event.message) {
                  agentText += event.message;
                  ctx.streams.emit(channel, {
                    type: "chunk",
                    text: event.message,
                  } satisfies AgentStreamEvent);
                } else if (event.eventType === "done") {
                  clearTimeout(timer);
                  ctx.streams.emit(channel, {
                    type: "done",
                    text: "",
                  } satisfies AgentStreamEvent);
                  resolve();
                } else if (event.eventType === "error") {
                  clearTimeout(timer);
                  ctx.streams.emit(channel, {
                    type: "error",
                    text: event.message ?? "Unknown agent error",
                  } satisfies AgentStreamEvent);
                  reject(new Error(event.message ?? "Agent error"));
                }
              },
            })
            .catch((err: unknown) => {
              clearTimeout(timer);
              reject(err);
            });
        });
      } catch (err: unknown) {
        const errMsg = err instanceof Error ? err.message : String(err);
        ctx.streams.emit(channel, {
          type: "error",
          text: errMsg,
        } satisfies AgentStreamEvent);
        ctx.logger.error("send-message error", { sessionId, error: errMsg });
        ctx.streams.close(channel);
        throw err;
      }

      // Persist agent response
      if (agentText) {
        const agentMsg: ChatMessage = {
          id: generateId(),
          role: "agent",
          text: agentText,
          timestamp: new Date().toISOString(),
          agentId,
        };
        await appendHistory(ctx, sessionId, [agentMsg]);
      }

      // Update session last activity
      const meta = await getSessionMeta(ctx, sessionId);
      if (meta) {
        meta.lastActivityAt = new Date().toISOString();
        await saveSessionMeta(ctx, meta);
      }

      ctx.streams.close(channel);
      return { ok: true };
    });

    // ── Action: close a session ──────────────────────────────────────
    ctx.actions.register("close-session", async (params) => {
      const { sessionId } = params as { sessionId: string };
      // Fix #5: use caller's companyId
      const companyId = ctx.caller.companyId;
      if (!sessionId || !companyId) {
        throw new Error("sessionId is required and caller must be authenticated");
      }
      // Ownership check before closing
      const session = await getSessionMeta(ctx, sessionId);
      if (!session || session.userId !== ctx.caller.userId) {
        throw new Error("Not authorized to close this session");
      }
      await ctx.agents.sessions.close(sessionId, companyId);
      return { ok: true };
    });

    // ── Action: clear history for a session ─────────────────────────
    ctx.actions.register("clear-history", async (params) => {
      const { sessionId } = params as { sessionId: string };
      if (!sessionId) throw new Error("sessionId is required");

      // Fix 3: IDOR — verify caller owns this session before clearing
      const session = await getSessionMeta(ctx, sessionId);
      if (!session || session.userId !== ctx.caller.userId) {
        throw new Error("Not authorized to clear history for this session");
      }

      await ctx.state.set(
        { scopeKind: HISTORY_SCOPE, stateKey: historyKey(sessionId) },
        [],
      );
      return { ok: true };
    });
  },

  async onHealth() {
    return { status: "ok", message: "paperclip-chat worker ready" };
  },
});

export default plugin;
runWorker(plugin, import.meta.url);
