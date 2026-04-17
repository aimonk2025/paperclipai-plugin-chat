import type { PaperclipPluginManifestV1 } from "@paperclipai/plugin-sdk";

const manifest: PaperclipPluginManifestV1 = {
  id: "paperclip-chat",
  apiVersion: 1,
  version: "0.1.0",
  displayName: "Paperclip Chat",
  description: "Conversational chat interface for Paperclip agents",
  author: "Paperclip",
  categories: ["ui"],
  entrypoints: {
    worker: "dist/worker.js",
    ui: "dist/ui",
  },
  capabilities: [
    "agents.read",
    "agent.sessions.create",
    "agent.sessions.list",
    "agent.sessions.send",
    "agent.sessions.close",
    "plugin.state.read",
    "plugin.state.write",
    "ui.page.register",
    "ui.action.register",
  ],
  ui: {
    slots: [
      {
        type: "page",
        id: "chat-page",
        displayName: "Chat",
        exportName: "ChatPage",
      },
      {
        type: "globalToolbarButton",
        id: "chat-toolbar-button",
        displayName: "Chat",
        exportName: "ChatToolbarButton",
      },
    ],
    launchers: [
      {
        id: "open-chat",
        displayName: "Open Chat",
        placementZone: "globalToolbarButton",
        action: {
          type: "navigate",
          target: "/plugins/paperclip-chat",
        },
        render: {
          environment: "hostRoute",
          bounds: "full",
        },
      },
    ],
  },
};

export default manifest;
