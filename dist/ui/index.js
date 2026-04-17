// src/ui/ChatPage.tsx
import { useState, useEffect, useRef, useCallback } from "react";
import {
  useHostContext,
  usePluginData,
  usePluginAction,
  usePluginStream
} from "@paperclipai/plugin-sdk/ui";
import { jsx, jsxs } from "react/jsx-runtime";
function agentInitials(name) {
  return name.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("");
}
function formatDate(iso) {
  return new Date(iso).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}
function AgentSelector({ companyId, onSelect }) {
  const { data, loading, error } = usePluginData(
    "agents",
    { companyId }
  );
  if (loading) {
    return /* @__PURE__ */ jsxs("div", { className: "chat-loading", children: [
      /* @__PURE__ */ jsx("div", { className: "chat-spinner" }),
      "Loading agents\u2026"
    ] });
  }
  if (error) {
    return /* @__PURE__ */ jsx("div", { className: "chat-agent-selector", children: /* @__PURE__ */ jsxs("div", { className: "chat-error", children: [
      /* @__PURE__ */ jsx("span", { children: "\u26A0" }),
      " Failed to load agents: ",
      error.message
    ] }) });
  }
  const agents = data?.agents ?? [];
  return /* @__PURE__ */ jsxs("div", { className: "chat-agent-selector", children: [
    /* @__PURE__ */ jsx("div", { className: "chat-agent-selector__title", children: "Start a conversation" }),
    /* @__PURE__ */ jsx("div", { className: "chat-agent-selector__subtitle", children: "Choose an agent to chat with" }),
    /* @__PURE__ */ jsxs("div", { className: "chat-agent-list", children: [
      agents.length === 0 && /* @__PURE__ */ jsx(
        "div",
        {
          style: { color: "var(--chat-text-tertiary)", textAlign: "center" },
          children: "No agents available"
        }
      ),
      agents.map((agent) => /* @__PURE__ */ jsxs(
        "button",
        {
          className: "chat-agent-item",
          onClick: () => onSelect(agent),
          type: "button",
          children: [
            /* @__PURE__ */ jsx("div", { className: "chat-agent-avatar", children: agentInitials(agent.name) }),
            /* @__PURE__ */ jsxs("div", { className: "chat-agent-info", children: [
              /* @__PURE__ */ jsx("span", { className: "chat-agent-name", children: agent.name }),
              agent.role && /* @__PURE__ */ jsx("span", { className: "chat-agent-role", children: agent.role })
            ] }),
            /* @__PURE__ */ jsx(
              "span",
              {
                style: {
                  color: "var(--chat-text-tertiary)",
                  fontSize: "18px"
                },
                children: "\u203A"
              }
            )
          ]
        },
        agent.id
      ))
    ] })
  ] });
}
function SessionList({ sessions, onSelectSession, onNewChat }) {
  return /* @__PURE__ */ jsxs("div", { className: "chat-session-list", children: [
    /* @__PURE__ */ jsxs("div", { className: "chat-session-list__header", children: [
      /* @__PURE__ */ jsx("span", { className: "chat-session-list__title", children: "Conversations" }),
      /* @__PURE__ */ jsx(
        "button",
        {
          className: "chat-session-list__new",
          onClick: onNewChat,
          type: "button",
          title: "New conversation",
          children: "+"
        }
      )
    ] }),
    sessions.length === 0 && /* @__PURE__ */ jsxs(
      "div",
      {
        style: {
          color: "var(--chat-text-tertiary)",
          fontSize: "13px",
          textAlign: "center",
          padding: "32px 20px"
        },
        children: [
          "No conversations yet.",
          /* @__PURE__ */ jsx("br", {}),
          "Start a new chat above."
        ]
      }
    ),
    sessions.map((session) => /* @__PURE__ */ jsxs(
      "button",
      {
        className: "chat-session-item",
        onClick: () => onSelectSession(session),
        type: "button",
        children: [
          /* @__PURE__ */ jsx("div", { className: "chat-session-item__avatar", children: agentInitials(session.agentName) }),
          /* @__PURE__ */ jsxs("div", { className: "chat-session-item__info", children: [
            /* @__PURE__ */ jsx("span", { className: "chat-session-item__title", children: session.agentName }),
            /* @__PURE__ */ jsx("span", { className: "chat-session-item__meta", children: formatDate(session.createdAt) })
          ] })
        ]
      },
      session.sessionId
    ))
  ] });
}
function MessageBubble({ message, initials, showAvatar, isStreaming }) {
  const isUser = message.role === "user";
  return /* @__PURE__ */ jsxs(
    "div",
    {
      className: `chat-message-row chat-message-row--${isUser ? "user" : "agent"}`,
      children: [
        !isUser && /* @__PURE__ */ jsx(
          "div",
          {
            className: `chat-message-avatar${showAvatar ? "" : " chat-message-avatar--hidden"}`,
            children: initials
          }
        ),
        /* @__PURE__ */ jsxs("div", { className: `chat-bubble chat-bubble--${isUser ? "user" : "agent"}${isStreaming ? " chat-bubble--streaming" : ""}`, children: [
          message.text,
          isStreaming && /* @__PURE__ */ jsx("span", { className: "chat-cursor" })
        ] })
      ]
    }
  );
}
function WaitingIndicator({ initials }) {
  return /* @__PURE__ */ jsxs("div", { className: "chat-typing-indicator", children: [
    /* @__PURE__ */ jsx("div", { className: "chat-message-avatar", children: initials }),
    /* @__PURE__ */ jsxs("div", { className: "chat-typing-dots", children: [
      /* @__PURE__ */ jsx("div", { className: "chat-typing-dot" }),
      /* @__PURE__ */ jsx("div", { className: "chat-typing-dot" }),
      /* @__PURE__ */ jsx("div", { className: "chat-typing-dot" })
    ] })
  ] });
}
function ChatWindow({ agent, initialSessionId, companyId, onSessionCreated, onBack }) {
  const [sessionId, setSessionId] = useState(initialSessionId);
  const [messages, setMessages] = useState([]);
  const [streamingText, setStreamingText] = useState(null);
  const streamingAccumRef = useRef("");
  const [sending, setSending] = useState(false);
  const [input, setInput] = useState("");
  const [error, setError] = useState(null);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);
  const createSession = usePluginAction("create-session");
  const sendMessage = usePluginAction("send-message");
  const channel = sessionId ? `agent:${agent.id}:${sessionId}` : null;
  const { events: streamEvents } = usePluginStream(
    channel ?? "__none__",
    { companyId: channel ? companyId : void 0 }
  );
  const { data: historyData } = usePluginData(
    "history",
    sessionId ? { sessionId, companyId } : void 0
  );
  useEffect(() => {
    if (historyData?.messages && !historyLoaded) {
      setMessages(historyData.messages);
      setHistoryLoaded(true);
    }
  }, [historyData, historyLoaded]);
  useEffect(() => {
    if (initialSessionId) return;
    let cancelled = false;
    createSession({ agentId: agent.id, companyId }).then((result) => {
      if (!cancelled) {
        const { sessionId: sid } = result;
        setSessionId(sid);
        onSessionCreated(sid);
      }
    }).catch((err) => {
      if (!cancelled) setError(`Failed to start session: ${err.message}`);
    });
    return () => {
      cancelled = true;
    };
  }, [agent.id, companyId]);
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
        const agentMsg = {
          id: `${Date.now()}-agent`,
          role: "agent",
          text: finalText,
          timestamp: (/* @__PURE__ */ new Date()).toISOString(),
          agentId: agent.id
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
  }, [streamEvents]);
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
    const userMsg = {
      id: `${Date.now()}-user`,
      role: "user",
      text,
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    };
    setMessages((prev) => [...prev, userMsg]);
    try {
      await sendMessage({
        agentId: agent.id,
        companyId,
        sessionId,
        prompt: text
      });
    } catch (err) {
      setError(err.message);
      setSending(false);
      streamingAccumRef.current = "";
      setStreamingText(null);
    }
  }, [input, sessionId, sending, sendMessage, agent.id, companyId]);
  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };
  const handleInputChange = (e) => {
    setInput(e.target.value);
    const el = e.target;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  };
  const initials = agentInitials(agent.name);
  const isStreaming = streamingText !== null;
  const showTyping = sending && !isStreaming;
  if (!sessionId) {
    return /* @__PURE__ */ jsx("div", { className: "chat-window", children: /* @__PURE__ */ jsxs("div", { className: "chat-loading", children: [
      /* @__PURE__ */ jsx("div", { className: "chat-spinner" }),
      "Starting session with ",
      agent.name,
      "\u2026"
    ] }) });
  }
  const streamingMsg = isStreaming ? { id: "streaming", role: "agent", text: streamingText ?? "", timestamp: (/* @__PURE__ */ new Date()).toISOString(), agentId: agent.id } : null;
  const displayMessages = streamingMsg ? [...messages, streamingMsg] : messages;
  return /* @__PURE__ */ jsxs("div", { className: "chat-window", children: [
    /* @__PURE__ */ jsxs("div", { className: "chat-header", children: [
      /* @__PURE__ */ jsx(
        "button",
        {
          className: "chat-header__back",
          onClick: onBack,
          type: "button",
          title: "Back",
          children: "\u2190"
        }
      ),
      /* @__PURE__ */ jsx("div", { className: "chat-header__avatar", children: initials }),
      /* @__PURE__ */ jsxs("div", { className: "chat-header__info", children: [
        /* @__PURE__ */ jsx("span", { className: "chat-header__name", children: agent.name }),
        /* @__PURE__ */ jsx(
          "span",
          {
            className: `chat-header__status${sending ? "" : " chat-header__status--active"}`,
            children: sending ? isStreaming ? "Responding\u2026" : "Waiting for agent\u2026" : "Active"
          }
        )
      ] })
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "chat-messages", children: [
      displayMessages.length === 0 && !showTyping && /* @__PURE__ */ jsxs("div", { className: "chat-empty", children: [
        /* @__PURE__ */ jsx("div", { className: "chat-empty__icon", children: "\u{1F4AC}" }),
        /* @__PURE__ */ jsxs("div", { className: "chat-empty__text", children: [
          "Send a message to start chatting with ",
          agent.name
        ] })
      ] }),
      displayMessages.map((msg, idx) => {
        const next = displayMessages[idx + 1];
        const showAvatar = msg.role === "agent" && (!next || next.role !== "agent");
        return /* @__PURE__ */ jsx(
          MessageBubble,
          {
            message: msg,
            initials,
            showAvatar,
            isStreaming: msg.id === "streaming"
          },
          msg.id
        );
      }),
      showTyping && /* @__PURE__ */ jsx(WaitingIndicator, { initials }),
      /* @__PURE__ */ jsx("div", { ref: messagesEndRef })
    ] }),
    error && /* @__PURE__ */ jsxs("div", { className: "chat-error", children: [
      /* @__PURE__ */ jsx("span", { children: "\u26A0" }),
      " ",
      error
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "chat-input-area", children: [
      /* @__PURE__ */ jsx("div", { className: "chat-input-wrapper", children: /* @__PURE__ */ jsx(
        "textarea",
        {
          ref: inputRef,
          className: "chat-input",
          placeholder: `Message ${agent.name}\u2026`,
          value: input,
          onChange: handleInputChange,
          onKeyDown: handleKeyDown,
          rows: 1,
          disabled: sending
        }
      ) }),
      /* @__PURE__ */ jsx(
        "button",
        {
          className: "chat-send-btn",
          onClick: () => void handleSend(),
          disabled: !input.trim() || sending,
          type: "button",
          title: "Send message",
          children: /* @__PURE__ */ jsx("svg", { width: "16", height: "16", viewBox: "0 0 16 16", fill: "none", children: /* @__PURE__ */ jsx(
            "path",
            {
              d: "M14 8L2 2l2 6-2 6 12-6z",
              fill: "currentColor",
              fillRule: "evenodd"
            }
          ) })
        }
      )
    ] })
  ] });
}
function ChatPage({ context }) {
  const hostContext = useHostContext();
  const companyId = context.companyId ?? hostContext.companyId ?? "";
  const [view, setView] = useState({ kind: "sessions" });
  const [sessions, setSessions] = useState([]);
  const [pendingAgent, setPendingAgent] = useState(null);
  const handleAgentSelect = useCallback((agent) => {
    setPendingAgent(agent);
    setView({ kind: "window", agent, sessionId: null });
  }, []);
  const handleSessionCreated = useCallback((sessionId) => {
    if (!pendingAgent) return;
    setSessions((prev) => [
      {
        sessionId,
        agentId: pendingAgent.id,
        agentName: pendingAgent.name,
        createdAt: (/* @__PURE__ */ new Date()).toISOString()
      },
      ...prev
    ]);
    setPendingAgent(null);
  }, [pendingAgent]);
  const handleSelectSession = useCallback((session) => {
    const agent = { id: session.agentId, name: session.agentName };
    setView({ kind: "window", agent, sessionId: session.sessionId });
  }, []);
  if (!companyId) {
    return /* @__PURE__ */ jsx("div", { className: "chat-root", children: /* @__PURE__ */ jsx("div", { className: "chat-loading", children: "No active company context." }) });
  }
  if (view.kind === "new-chat") {
    return /* @__PURE__ */ jsx("div", { className: "chat-root", children: /* @__PURE__ */ jsx(AgentSelector, { companyId, onSelect: handleAgentSelect }) });
  }
  if (view.kind === "window") {
    return /* @__PURE__ */ jsx("div", { className: "chat-root", children: /* @__PURE__ */ jsx(
      ChatWindow,
      {
        agent: view.agent,
        initialSessionId: view.sessionId,
        companyId,
        onSessionCreated: handleSessionCreated,
        onBack: () => setView({ kind: "sessions" })
      }
    ) });
  }
  return /* @__PURE__ */ jsx("div", { className: "chat-root", children: /* @__PURE__ */ jsxs("div", { className: "chat-window", children: [
    /* @__PURE__ */ jsx("div", { className: "chat-header", children: /* @__PURE__ */ jsx("div", { className: "chat-header__info", style: { marginLeft: 0 }, children: /* @__PURE__ */ jsx("span", { className: "chat-header__name", children: "Paperclip Chat" }) }) }),
    /* @__PURE__ */ jsx(
      SessionList,
      {
        sessions,
        onSelectSession: handleSelectSession,
        onNewChat: () => setView({ kind: "new-chat" })
      }
    )
  ] }) });
}

// src/ui/ChatToolbarButton.tsx
import { jsx as jsx2, jsxs as jsxs2 } from "react/jsx-runtime";
function ChatToolbarButton(_props) {
  return /* @__PURE__ */ jsxs2(
    "button",
    {
      type: "button",
      className: "chat-toolbar-btn",
      title: "Open Paperclip Chat",
      children: [
        /* @__PURE__ */ jsx2("svg", { width: "14", height: "14", viewBox: "0 0 16 16", fill: "none", children: /* @__PURE__ */ jsx2(
          "path",
          {
            d: "M14 1H2C1.45 1 1 1.45 1 2v9c0 .55.45 1 1 1h3v2.5l3-2.5h6c.55 0 1-.45 1-1V2c0-.55-.45-1-1-1z",
            fill: "currentColor"
          }
        ) }),
        "Chat"
      ]
    }
  );
}
export {
  ChatPage,
  ChatToolbarButton
};
//# sourceMappingURL=index.js.map
