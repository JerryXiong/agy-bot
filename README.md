# Agy Bot

**English** | [简体中文](./README_ZH.md) | [Roadmap](./ROADMAP.md) | [Contributing](./CONTRIBUTING.md)

A Telegram-style multi-agent IM workbench inside **Antigravity**, powered by **Official Antigravity ACP (`agy acp --stdio`)** and **local OpenAI-compatible LLMs** (`oMLX`, `LM Studio`, `Ollama`, or custom endpoints).

Zero external npm dependencies. Built with pure Node.js ESM (`node:sqlite` WAL persistence) and native Antigravity Aux Pane Sidecar integration (`sidecars/client/sidecar.json`).

![Agy Bot macOS PWA Light Mode — Chief (CEO) Delegation Mode & Live Specialist Tool Tracking](./docs/images/agy-bot-pwa-light.png)

> *Live macOS standalone PWA Light Mode showcase: **Chief (CEO) Delegation Mode** in action — Chief dispatches an investigation to a specialist, tracks live tool calls across 44 steps, and synthesizes the final report. Fresh installations start cleanly with only **Chief (CEO)** while specialists, avatars, and groups are created on demand.*

## Why Agy Bot

- **Official Antigravity Models + Quota Freedom**: Reuse your existing Antigravity subscription models (`Gemini 4 Neon`, `Carbon`, `Hydrogen`, `Claude Opus / Sonnet`, etc.) directly inside your own multi-bot workspace.
- **100% Antigravity ToS Compliant**: Runs strictly via unmodified official interfaces (`agy acp --stdio` + Antigravity Sidecar), binds strictly to `127.0.0.1`, performs zero OAuth token extraction, and never exposes an external model proxy.
- **Warm Resident ACP + Idle Watchdog**: Reuses persistent in-memory ACP agent instances (zero CLI cold start) with an activity-resetting idle watchdog for long multi-step tool runs.
- **Light & Dark Theme + Custom Bot Avatars**: Toggle Telegram Day/Night themes in the header and upload custom avatars (or accent colors) per bot and group.
- **File & Image Attachments**: Attach files or images via the paperclip button or paste screenshots directly from clipboard; ACP bots inspect local paths via `read_file`, while local models receive inlined text/code excerpts.
- **Privacy-First Local LLM Support**: Route specialist bots (such as casual chat or sensitive local tasks) to your local OpenAI-compatible server (`oMLX`, `LM Studio`, `Ollama`) so private prompts never leave your machine.
- **Clean CEO-First Onboarding, Delegation & Group Chats**: Starts with a single **Chief (CEO)** orchestrator. In **Chief Delegation Mode**, ask Chief directly to spin up specialists or delegate multi-step tasks with real-time execution tracking and synthesized reports, or create bots/groups via `+` and mention members (`@BotName`) inside group channels.
- **Mobile & Desktop PWA + Configurable ACP Proxy**: Install as a standalone PWA on macOS and iPhone over Tailscale Serve HTTPS, and switch built-in `Auto / Direct / Custom` **ACP Upstream Proxy** settings right inside Chief's drawer when running behind local proxies.
- **Interactive Tool Approval & Image Preview**: Approve or reject ACP tool calls inline in the chat pane, and preview generated local images full-screen via `/api/media` Lightbox.
- **Bilingual UI (EN / 中文) & Extensible i18n**: Switch live between English and Chinese in the header (`EN / 中文`), with modular locale dictionaries in [`sidecars/client/web/i18n.js`](./sidecars/client/web/i18n.js).

### Official ACP Cloud Model & Session Binding

![Bot Profile & Routing — Official Antigravity ACP (Gemini 4 Neon XHigh) & Persistent ACP Session ID](./docs/images/ui-acp-config.png)

> *Per-bot profile drawer showing Official Antigravity ACP (`Gemini 4 Neon (XHigh)`), custom avatar & persona controls, and persistent **ACP Session Binding** (warm resident context reuse with one-click session reset).*

### Dark Mode & Chief Delegation (macOS PWA)

![Agy Bot macOS PWA Dark Mode — Chief Delegation Mode & Live Specialist Execution](./docs/images/agy-bot-pwa-dark.png)

> *macOS standalone PWA Dark Mode displaying **Chief (CEO) Delegation Mode** with live multi-tool specialist execution tracking.*

<details>
<summary>Multi-Bot Group Chat & Local Image Generation Showcase</summary>

![Agy Bot Light Mode Showcase — Multi-Agent Group Chat, Custom Avatars & Local Tool Workflow](./docs/images/ui-showcase-en.png)

</details>

## Architecture

![Agy Bot Architecture](./docs/images/architecture.png)

## Requirements

- **Antigravity Desktop** & **`agy` CLI** installed and signed in (`agy acp --stdio` available in `PATH` or `~/.local/bin/agy`)
- **Node.js >= 22.13.0** (uses built-in `node:sqlite` with zero `npm install` needed)

## Installation

### Option 1: Git Clone Directly into Antigravity Plugins (Recommended)

Clone the repository directly into your Antigravity global plugins directory (supports one-command `git pull` upgrades later):

```bash
mkdir -p ~/.gemini/config/plugins
git clone https://github.com/JerryXiong/agy-bot ~/.gemini/config/plugins/agy-bot
```

### Option 2: Install from a Release `.zip` (No Git Required)

Download the latest `agy-bot-v*.zip` from [GitHub Releases](https://github.com/JerryXiong/agy-bot/releases/latest) (`plugin.json` is at the archive root) and extract it directly into `~/.gemini/config/plugins/agy-bot`:

```bash
mkdir -p ~/.gemini/config/plugins/agy-bot
unzip -o agy-bot-v*.zip -d ~/.gemini/config/plugins/agy-bot
```

*(Alternatively, unzip into any temporary folder such as `./agy-bot-release` and run `agy plugin install ./agy-bot-release`.)*

### Option 3: Install via `agy plugin install` from a Local Source Directory

If you cloned or extracted the plugin source into a separate working directory (for example `~/workspace/agy-bot` for local development or modifications), pass **that source directory** to `agy plugin install`, which copies and registers it into `~/.gemini/config/plugins/agy-bot`:

```bash
git clone https://github.com/JerryXiong/agy-bot ~/workspace/agy-bot
agy plugin install ~/workspace/agy-bot
```

### Verify & Enable

```bash
agy plugin validate ~/.gemini/config/plugins/agy-bot --strict
```

Enable **Agy Bot** in Antigravity Customizations (or ask the Antigravity agent `"Open Agy Bot"`). The panel docks in the Aux Pane and also runs as a full standalone window at `http://127.0.0.1:8790`.

## Updating (Preserving Your Data)

Plugin code (`~/.gemini/config/plugins/agy-bot/`) and user data (`~/.gemini/antigravity/sidecar_data/agy-bot/client/data/` — containing `agy-bot.db`, `avatars/`, `uploads/`, and `prompts/`) are stored in separate directories. SQLite schema migrations run automatically on startup.

- **Installed via `git clone` (recommended)**:
  ```bash
  cd ~/.gemini/config/plugins/agy-bot && git pull
  ```
  Then click **Restart** in the Agy Bot header. Your bots, chat history, avatars, and local LLM settings stay intact.
- **Installed via Release `.zip`**: Extract the new release archive directly over `~/.gemini/config/plugins/agy-bot/` (`unzip -o agy-bot-v*.zip -d ~/.gemini/config/plugins/agy-bot`), then click **Restart**.
- **Reinstalling via `agy plugin uninstall` + `install`**: Back up your data folder before uninstalling (stop the sidecar first so SQLite WAL flushes cleanly):
  ```bash
  cp -a ~/.gemini/antigravity/sidecar_data/agy-bot/client/data /tmp/agy-bot-data-backup
  agy plugin uninstall agy-bot
  agy plugin install /path/to/agy-bot
  # Restore if uninstall cleared sidecar data:
  mkdir -p ~/.gemini/antigravity/sidecar_data/agy-bot/client
  cp -a /tmp/agy-bot-data-backup ~/.gemini/antigravity/sidecar_data/agy-bot/client/data
  rm -rf /tmp/agy-bot-data-backup
  ```

## Local OpenAI-Compatible Models

![Local oMLX Model Running Live in Specialist Chat](./docs/images/ui-local-omlx-en.png)

<details>
<summary>Endpoint Settings Drawer</summary>

![Local OpenAI Endpoint Config](./docs/images/ui-local-llm.png)

</details>

1. Create or select any specialist bot, then open **Settings / Routing** in the top-right header (Chief stays on Official ACP).
2. Under **Local OpenAI Endpoint Config**, click a preset (**oMLX :8000**, **LM Studio :1234**, **Ollama :11434**, or **Custom OpenAI API**), adjust the port/URL if needed, and optionally enter an API key.
3. Click **Save & Test Connection** to discover loaded chat models live.
4. Switch any specialist bot's engine between **Official Antigravity ACP (Cloud)** and **Local OpenAI-Compatible API**.

You can also override defaults via environment variables (`LOCAL_LLM_URL`, `LOCAL_LLM_API_KEY`, `AGY_BOT_ACP_BIN`, `AGY_BOT_STANDALONE_PORT`, `AGY_BOT_ALLOWED_HOSTS`, `AGY_BOT_MEDIA_ROOTS`, `AGY_BOT_UPSTREAM_PROXY`). Use `AGY_BOT_MEDIA_ROOTS` (separated by `;` on Windows or `:` on macOS/Linux) to allow `/api/media` image previews from additional project drives or directories beyond your home folder, temp directory, and `dataDir`.

## Remote & LAN PWA Access (iPhone & Laptop via Tailscale)

Antigravity's built-in Remote Control does not load third-party Aux Pane plugins. To use the host machine's Agy Bot cleanly from another laptop on your LAN or from your iPhone/laptop while away — using **one private HTTPS URL**, full PWA support, and zero `0.0.0.0` exposure:

| iPhone PWA — Team Roster & Mobile Drawer | iPhone PWA — Chief Delegation & Synthesis |
| :---: | :---: |
| <img src="./docs/images/agy-bot-iphone1.png" width="300" alt="Agy Bot iPhone PWA — Mobile Sidebar & Team Roster" /> | <img src="./docs/images/agy-bot-iphone2.png" width="300" alt="Agy Bot iPhone PWA — Chief Delegation & Synthesized Report" /> |

> *Real-world iPhone standalone PWA usage over Tailscale Serve HTTPS: edge-to-edge full screen with safe-area inset support, mobile sidebar drawer, and a completed `Chief -> Specialist -> Synthesis` report.*

1. **Enable Tailscale Serve on port `8790`** on the host machine running Antigravity (using `--https=8790` avoids overwriting anything already served on port `443`):
   ```bash
   tailscale serve --bg --https=8790 http://127.0.0.1:8790
   ```
   Check the active HTTPS URL with `tailscale serve status`:
   `https://<your-mac>.<tailnet>.ts.net:8790/`
2. **Install as a standalone PWA**:
   - **iPhone (Safari)**: Open `https://<your-mac>.<tailnet>.ts.net:8790/` while connected to your Tailnet, tap **Share -> Add to Home Screen**.
   - **Laptop (Chrome / Edge / Safari)**: Open the same URL and click **Install Agy Bot** (or **Add to Dock**). On the same Wi-Fi, Tailscale automatically uses direct LAN peer-to-peer traffic over valid HTTPS.
3. **Custom Reverse Proxies (Optional)**: Agy Bot automatically allows loopback-proxied `*.ts.net` `Host` headers with strict same-origin CSRF checks. If you use Cloudflare Tunnel (with Cloudflare Access) or a custom domain, pass comma-separated hosts via `AGY_BOT_ALLOWED_HOSTS` (e.g. `agy-bot.example.com`).

## Contributing Translations (`i18n.js`)

We welcome PRs for additional UI languages (e.g., Japanese, Portuguese, Spanish). See [`sidecars/client/web/i18n.js`](./sidecars/client/web/i18n.js) — adding a new language requires only adding one locale object inside `LOCALES`.

## Packaging a Release Zip

Run tests and strict validation:

```bash
node --test sidecars/client/test/*.test.mjs
agy plugin validate . --strict
```

Build a release archive and update `marketplace.json` SHA-256:

```bash
node scripts/package-release.mjs --repo JerryXiong/agy-bot
```

## Community & Roadmap

- **Official Roadmap**: [ROADMAP.md](./ROADMAP.md) — milestone plan from `v0.2.x` to native macOS (`v0.3.2`) & iPhone (`v0.4`) SwiftUI clients
- **Contributing Guide**: [CONTRIBUTING.md](./CONTRIBUTING.md)
- **GitHub Discussions**: [Questions, Ideas & Showcases](https://github.com/JerryXiong/agy-bot/discussions)
- **Telegram Group**: [Join Agy-Bot Community](https://t.me/+OhK8Gws9NpgwNzU1)

## License

[MIT](./LICENSE) — Built by [Jerry Xiong (@Jerry_Galaxy)](https://x.com/Jerry_Galaxy).
