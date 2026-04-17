# Paperclip Chat Plugin

A conversational chat interface plugin for [Paperclip](https://paperclip.ing) that lets users send messages to agents and receive streaming responses in real time.

## Features

- Conversational chat UI accessible from the Paperclip global toolbar
- Real-time streaming agent responses
- Per-user session history (persisted, isolated per user)
- Multi-agent support — start sessions with any agent in your company
- Secured: rate-limited (20 msg/min), 10 000-char prompt cap, full session ownership enforcement

## Prerequisites

- A running Paperclip instance
- Node.js 18+
- A GitHub account (to authenticate with GitHub Packages)

## Installation

### 1. Configure npm to use GitHub Packages for this scope

```bash
npm config set @aimonk2025:registry https://npm.pkg.github.com
```

### 2. Authenticate with GitHub Packages

You need a GitHub [Personal Access Token](https://github.com/settings/tokens/new?scopes=read:packages&description=paperclip-plugin-chat) with the `read:packages` scope.

```bash
npm config set //npm.pkg.github.com/:_authToken YOUR_GITHUB_TOKEN
```

### 3. Install the plugin

```bash
npx @aimonk2025/paperclip-plugin-chat
```

This downloads the package and registers the plugin with your local Paperclip instance automatically.

### Manual installation (alternative)

If you prefer to install directly without npx:

```bash
npx paperclipai plugin install @aimonk2025/paperclip-plugin-chat
```

## Usage

Once installed, the plugin is available in two ways:

1. **Toolbar button** — a **Chat** button appears in the Paperclip global toolbar. Click it to open the chat panel.
2. **Direct URL** — navigate to `/plugins/paperclip-chat` in the Paperclip web UI.

### Starting a conversation

1. Open the chat panel.
2. Select an agent from the list.
3. Type a message and press **Send** — the agent's response streams in real time.
4. Your session history persists across reloads and is private to your account.

## Security

This plugin enforces the following protections:

| Protection | Detail |
|---|---|
| Session ownership | Users can only read/write/clear their own sessions |
| Company isolation | All operations use the authenticated user's company — no cross-company access |
| Rate limiting | Max 20 messages per minute per user |
| Prompt length | Messages over 10 000 characters are rejected |

## Development

Clone the repo and install dependencies:

```bash
git clone https://github.com/aimonk2025/paperclipai-plugin-chat.git
cd paperclipai-plugin-chat
npm install
```

Build:

```bash
npm run build
```

Type-check:

```bash
npm run typecheck
```

Install locally for development:

```bash
npx paperclipai plugin install --local .
```

## Publishing a new version

```bash
# Bump version in package.json, then:
npm publish
```

Requires `//npm.pkg.github.com/:_authToken` to be set with a token that has `write:packages` scope.

## License

MIT
