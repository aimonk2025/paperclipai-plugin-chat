import type { PluginWidgetProps } from "@paperclipai/plugin-sdk/ui";

export function ChatToolbarButton(_props: PluginWidgetProps) {
  return (
    <button
      type="button"
      className="chat-toolbar-btn"
      title="Open Paperclip Chat"
    >
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
        <path
          d="M14 1H2C1.45 1 1 1.45 1 2v9c0 .55.45 1 1 1h3v2.5l3-2.5h6c.55 0 1-.45 1-1V2c0-.55-.45-1-1-1z"
          fill="currentColor"
        />
      </svg>
      Chat
    </button>
  );
}
