import { useState, useEffect, useRef, useCallback } from "react";
import {
  useHostContext,
  usePluginData,
  usePluginAction,
  usePluginStream,
} from "@paperclipai/plugin-sdk/ui";
import type { PluginPageProps } from "@paperclipai/plugin-sdk/ui";
import type { ChatMessage, AgentStreamEvent } from "../worker.js";

// ── Types ─────────────────────────────────────────────────────

interface Agent {
  id: string;
  name: string;
  role?: string;
  urlKey?: string;
}

interface SessionRecord {
  sessionId: string;
  agentId: string;
  agentName: string;
  createdAt: string;
}

// ── Helpers ───────────────────────────────────────────────────

function agentInitials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// ── Agent selector ────────────────────────────────────────────

interface AgentSelectorProps {
  companyId: string;
  onSelect: (agent: Agent) => void;
}

function AgentSelector({ companyId, onSelect }: AgentSelectorProps) {
  const { data, loading, error } = usePluginData<{ agents: Agent[] }>(
    "agents",
    { companyId },
  );

  if (loading) {
    return (
      <div className="chat-loading">
        <div className="chat-spinner" />
        Loading agents…
      </div>
    );
  }

  if (error) {
    return (
      <div className="chat-agent-selector">
        <div className="chat-error">
          <span>⚠</span> Failed to load agents: {error.message}
        </div>
      </div>
    );
  }

  const agents = data?.agents ?? [];

  return (
    <div className="chat-agent-selector">
      <div className="chat-agent-selector__title">Start a conversation</div>
      <div className="chat-agent-selector__subtitle">
        Choose an agent to chat with
      </div>
      <div className="chat-agent-list">
        {agents.length === 0 && (
          <div
            style={{ color: "var(--chat-text-tertiary)", textAlign: "center" }}
          >
            No agents available
          </div>
        )}
        {agents.map((agent) => (
          <button
            key={agent.id}
            className="chat-agent-item"
            onClick={() => onSelect(agent)}
            type="button"
          >
            <div className="chat-agent-avatar">{agentInitials(agent.name)}</div>
            <div className="chat-agent-info">
              <span className="chat-agent-name">{agent.name}</span>
              {agent.role && (
                <span className="chat-agent-role">{agent.role}</span>
              )}
            </div>
            <span
              style={{
                color: "var(--chat-text-tertiary)",
                fontSize: "18px",
              }}
            >
              ›
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ── Session list ──────────────────────────────────────────────

interface SessionListProps {
  sessions: SessionRecord[];
  onSelectSession: (session: SessionRecord) => void;
  onNewChat: () => void;
}

function SessionList({ sessions, onSelectSession, onNewChat }: SessionListProps) {
  return (
    <div className="chat-session-list">
      <div className="chat-session-list__header">
        <span className="chat-session-list__title">Conversations</span>
        <button
          className="chat-session-list__new"
          onClick={onNewChat}
          type="button"
          title="New conversation"
        >
          +
        </button>
      </div>

      {sessions.length === 0 && (
        <div
          style={{
            color: "var(--chat-text-tertiary)",
            fontSize: "13px",
            textAlign: "center",
            padding: "32px 20px",
          }}
        >
          No conversations yet.
          <br />
          Start a new chat above.
        </div>
      )}

      {sessions.map((session) => (
        <button
          key={session.sessionId}
          className="chat-session-item"
          onClick={() => onSelectSession(session)}
          type="button"
        >
          <div className="chat-session-item__avatar">
            {agentInitials(session.agentName)}
          </div>
          <div className="chat-session-item__info">
            <span className="chat-session-item__title">{session.agentName}</span>
            <span className="chat-session-item__meta">
              {formatDate(session.createdAt)}
            </span>
          </div>
        </button>
      ))}
    </div>
  );
}

// ── Message bubble ────────────────────────────────────────────

interface MessageBubbleProps {
  message: ChatMessage;
  initials: string;
  showAvatar: boolean;
  isStreaming?: boolean;
}

function MessageBubble({ message, initials, showAvatar, isStreaming }: MessageBubbleProps) {
  const isUser = message.role === "user";
  return (
    <div
      className={`chat-message-row chat-message-row--${isUser ? "user" : "agent"}`}
    >
      {!isUser && (
        <div
          className={`chat-message-avatar${showAvatar ? "" : " chat-message-avatar--hidden"}`}
        >
          {initials}
        </div>
      )}
      <div className={`chat-bubble chat-bubble--${isUser ? "user" : "agent"}${isStreaming ? " chat-bubble--streaming" : ""}`}>
        {message.text}
        {isStreaming && <span className="chat-cursor" />}
      </div>
    </div>
  );
}

// ── Waiting indicator ─────────────────────────────────────────

function WaitingIndicator({ initials }: { initials: string }) {
  return (
    <div className="chat-typing-indicator">
      <div className="chat-message-avatar">{initials}</div>
      <div className="chat-typing-dots">
        <div className="chat-typing-dot" />
        <div className="chat-typing-dot" />
        <div className="chat-typing-dot" />
      </div>
    </div>
  );
}

// ── Chat window ───────────────────────────────────────────────

interface ChatWindowProps {
  agent: Agent;
  initialSessionId: string | null;
  companyId: string;
  onSessionCreated: (sessionId: string) => void;
  onBack: () => void;
}

function ChatWindow({ agent, initialSessionId, companyId, onSessionCreated, onBack }: ChatWindowProps) {
  const [sessionId, setSessionId] = useState<string | null>(initialSessionId);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [streamingText, setStreamingText] = useState<string | null>(null);
  // Ref accumulates stream chunks to avoid stale-closure reads of state
  const streamingAccumRef = useRef<string>("");
  const [sending, setSending] = useState(false);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [historyLoaded, setHistoryLoaded] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const createSession = usePluginAction("create-session");
  const sendMessage = usePluginAction("send-message");

  const channel = sessionId ? `agent:${agent.id}:${sessionId}` : null;

  const { events: streamEvents } = usePluginStream<AgentStreamEvent>(
    channel ?? "__none__",
    { companyId: channel ? companyId : undefined },
  );

  // Load history when session is available (handles re-navigation to existing session)
  const { data: historyData } = usePluginData<{ messages: ChatMessage[] }>(
    "history",
    sessionId ? { sessionId, companyId } : undefined,
  );

  useEffect(() => {
    if (historyData?.messages && !historyLoaded) {
      setMessages(historyData.messages);
      setHistoryLoaded(true);
    }
  }, [historyData, historyLoaded]);

  // Create new session on mount if none provided
  useEffect(() => {
    if (initialSessionId) return;
    let cancelled = false;
    createSession({ agentId: agent.id, companyId })
      .then((result) => {
        if (!cancelled) {
          const { sessionId: sid } = result as { sessionId: string };
          setSessionId(sid);
          onSessionCreated(sid);
        }
      })
      .catch((err: Error) => {
        if (!cancelled) setError(`Failed to start session: ${err.message}`);
      });
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agent.id, companyId]);

  // Process SSE stream events
  useEffect(() => {
    if (streamEvents.length === 0) return;
    const latest = streamEvents[streamEvents.length - 1];

    if (latest.type === "chunk") {
      streamingAccumRef.current += latest.text;
      setStreamingText(streamingAccumRef.current);
    } else if (latest.type === "done") {
      const finalText = streamingAccumRef.current;
      streamingAccumRef.current = "";
      if (finalText) {
        const agentMsg: ChatMessage = {
          id: `${Date.now()}-agent`,
          role: "agent",
          text: finalText,
          timestamp: new Date().toISOString(),
          agentId: agent.id,
        };
        setMessages((prev) => [...prev, agentMsg]);
      }
      setStreamingText(null);
      setSending(false);
    } else if (latest.type === "error") {
      setError(latest.text);
      streamingAccumRef.current = "";
      setStreamingText(null);
      setSending(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [streamEvents]);

  // Scroll to bottom
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streamingText]);

  const handleSend = useCallback(async () => {
    const text = input.trim();
    if (!text || !sessionId || sending) return;

    setInput("");
    setSending(true);
    setError(null);
    streamingAccumRef.current = "";

    const userMsg: ChatMessage = {
      id: `${Date.now()}-user`,
      role: "user",
      text,
      timestamp: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);

    try {
      await sendMessage({
        agentId: agent.id,
        companyId,
        sessionId,
        prompt: text,
      });
    } catch (err) {
      setError((err as Error).message);
      setSending(false);
      streamingAccumRef.current = "";
      setStreamingText(null);
    }
  }, [input, sessionId, sending, sendMessage, agent.id, companyId]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    const el = e.target;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  };

  const initials = agentInitials(agent.name);
  const isStreaming = streamingText !== null;
  const showTyping = sending && !isStreaming;

  if (!sessionId) {
    return (
      <div className="chat-window">
        <div className="chat-loading">
          <div className="chat-spinner" />
          Starting session with {agent.name}…
        </div>
      </div>
    );
  }

  // Build display messages — show streaming text as a live bubble
  const streamingMsg: ChatMessage | null = isStreaming
    ? { id: "streaming", role: "agent", text: streamingText ?? "", timestamp: new Date().toISOString(), agentId: agent.id }
    : null;
  const displayMessages = streamingMsg ? [...messages, streamingMsg] : messages;

  return (
    <div className="chat-window">
      <div className="chat-header">
        <button
          className="chat-header__back"
          onClick={onBack}
          type="button"
          title="Back"
        >
          ←
        </button>
        <div className="chat-header__avatar">{initials}</div>
        <div className="chat-header__info">
          <span className="chat-header__name">{agent.name}</span>
          <span
            className={`chat-header__status${sending ? "" : " chat-header__status--active"}`}
          >
            {sending ? (isStreaming ? "Responding…" : "Waiting for agent…") : "Active"}
          </span>
        </div>
      </div>

      <div className="chat-messages">
        {displayMessages.length === 0 && !showTyping && (
          <div className="chat-empty">
            <div className="chat-empty__icon">💬</div>
            <div className="chat-empty__text">
              Send a message to start chatting with {agent.name}
            </div>
          </div>
        )}

        {displayMessages.map((msg, idx) => {
          const next = displayMessages[idx + 1];
          const showAvatar =
            msg.role === "agent" && (!next || next.role !== "agent");
          return (
            <MessageBubble
              key={msg.id}
              message={msg}
              initials={initials}
              showAvatar={showAvatar}
              isStreaming={msg.id === "streaming"}
            />
          );
        })}

        {showTyping && <WaitingIndicator initials={initials} />}

        <div ref={messagesEndRef} />
      </div>

      {error && (
        <div className="chat-error">
          <span>⚠</span> {error}
        </div>
      )}

      <div className="chat-input-area">
        <div className="chat-input-wrapper">
          <textarea
            ref={inputRef}
            className="chat-input"
            placeholder={`Message ${agent.name}…`}
            value={input}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            rows={1}
            disabled={sending}
          />
        </div>
        <button
          className="chat-send-btn"
          onClick={() => void handleSend()}
          disabled={!input.trim() || sending}
          type="button"
          title="Send message"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <path
              d="M14 8L2 2l2 6-2 6 12-6z"
              fill="currentColor"
              fillRule="evenodd"
            />
          </svg>
        </button>
      </div>
    </div>
  );
}

// ── Chat page (root) ─────────────────────────────────────────

type View =
  | { kind: "sessions" }
  | { kind: "new-chat" }
  | { kind: "window"; agent: Agent; sessionId: string | null };

export function ChatPage({ context }: PluginPageProps) {
  const hostContext = useHostContext();
  const companyId = context.companyId ?? hostContext.companyId ?? "";

  const [view, setView] = useState<View>({ kind: "sessions" });
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [pendingAgent, setPendingAgent] = useState<Agent | null>(null);

  const handleAgentSelect = useCallback((agent: Agent) => {
    setPendingAgent(agent);
    setView({ kind: "window", agent, sessionId: null });
  }, []);

  const handleSessionCreated = useCallback((sessionId: string) => {
    if (!pendingAgent) return;
    setSessions((prev) => [
      {
        sessionId,
        agentId: pendingAgent.id,
        agentName: pendingAgent.name,
        createdAt: new Date().toISOString(),
      },
      ...prev,
    ]);
    setPendingAgent(null);
  }, [pendingAgent]);

  const handleSelectSession = useCallback((session: SessionRecord) => {
    // Find agent info from session record
    const agent: Agent = { id: session.agentId, name: session.agentName };
    setView({ kind: "window", agent, sessionId: session.sessionId });
  }, []);

  if (!companyId) {
    return (
      <div className="chat-root">
        <div className="chat-loading">No active company context.</div>
      </div>
    );
  }

  if (view.kind === "new-chat") {
    return (
      <div className="chat-root">
        <AgentSelector companyId={companyId} onSelect={handleAgentSelect} />
      </div>
    );
  }

  if (view.kind === "window") {
    return (
      <div className="chat-root">
        <ChatWindow
          agent={view.agent}
          initialSessionId={view.sessionId}
          companyId={companyId}
          onSessionCreated={handleSessionCreated}
          onBack={() => setView({ kind: "sessions" })}
        />
      </div>
    );
  }

  // Default: session list
  return (
    <div className="chat-root">
      <div className="chat-window">
        <div className="chat-header">
          <div className="chat-header__info" style={{ marginLeft: 0 }}>
            <span className="chat-header__name">Paperclip Chat</span>
          </div>
        </div>
        <SessionList
          sessions={sessions}
          onSelectSession={handleSelectSession}
          onNewChat={() => setView({ kind: "new-chat" })}
        />
      </div>
    </div>
  );
}
