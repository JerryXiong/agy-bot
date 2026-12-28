# Agy Bot

**English** | [简体中文](./README_ZH.md) | [API Protocol](./docs/API.md) | [Roadmap](./ROADMAP.md) | [Contributing](./CONTRIBUTING.md)

A **Grok-style native macOS, iPhone, Android & Web AI messenger** built for **Google AI & Antigravity subscribers** — powered by **100% ToS-compliant Official Antigravity ACP (`agy acp --stdio`)** and **local OpenAI-compatible LLMs** (`oMLX`, `LM Studio`, `Ollama`, or custom endpoints), delivering the **CEO-led multi-agent bot squad** that Gemini Agent lacks.

Zero external npm dependencies. Built with pure Node.js ESM (`node:sqlite` WAL persistence — 100% local data, zero cloud training), standalone native SwiftUI apps for macOS & iPhone, and optional Antigravity Aux Pane Sidecar integration (`sidecars/client/sidecar.json`).

![Agy Bot v0.4.0 Native macOS App Light Mode — Specialist Research, Tool Calls & Live Context Ring](./docs/images/macos-v04-light.png)

> *Native SwiftUI macOS App (`AgyBot.app`, `v0.4.0`, Light Mode): Remote Tailscale-connected specialist chat with collapsible **Reasoning & Tool Calls** (`3 tools · 49.3s`), live context window ring (`14%`), Apple Speech dictation, and custom bot avatars. Fresh installations start cleanly with only **Chief (CEO)** while specialists, avatars, and groups are created on demand.*

## Why Agy Bot

- **Official Antigravity Models + Quota Freedom**: Reuse your existing Antigravity subscription models (`Gemini 4 Neon`, `Gemini Helium`, `Carbon`, `Hydrogen`, `Claude Opus / Sonnet`, etc.) directly inside your own multi-bot workspace.
- **100% Antigravity ToS Compliant**: Runs strictly via unmodified official interfaces (`agy acp --stdio` + Antigravity Sidecar), binds strictly to `127.0.0.1`, performs zero OAuth token extraction, and never exposes an external model proxy.
- **Warm Resident ACP + Idle Watchdog**: Reuses persistent in-memory ACP agent instances (zero CLI cold start) with an activity-resetting idle watchdog for long multi-step tool runs.
- **Light & Dark Theme + Custom Bot Avatars**: Toggle Telegram Day/Night themes in the header and upload custom avatars (or accent colors) per bot and group.
- **File & Image Attachments**: Attach files or images via the paperclip button or paste screenshots directly from clipboard; ACP bots inspect local paths via `read_file`, while local models receive inlined text/code excerpts.
- **Privacy-First Local LLM Support**: Route specialist bots (such as casual chat or sensitive local tasks) to your local OpenAI-compatible server (`oMLX`, `LM Studio`, `Ollama`) so private prompts never leave your machine.
- **Clean CEO-First Onboarding, Delegation & Group Chats**: Starts with a single **Chief (CEO)** orchestrator. In **Chief Delegation Mode**, ask Chief directly to spin up specialists or delegate multi-step tasks with real-time execution tracking and synthesized reports, or create bots/groups via `+` and mention members (`@BotName`) inside group channels.
- **Native macOS, iPhone, Android & Web/PWA Clients**: Run as a standalone native macOS app (`AgyBot.app`), pair the native SwiftUI iPhone (`AgyBotIOS`, iOS 17+) or Jetpack Compose Android (`AgyBot-Android`, Android 8+, zero GMS) companion app in 2 seconds via QR code over Tailscale Serve HTTPS, or use the Web/PWA console inside Antigravity Aux Pane — with built-in `Auto / Direct / Custom` **ACP Upstream Proxy** controls.
- **Prompt-Guided Grok Bot Import & Local LLM Tools**: Migrate existing Grok Bot / OpenMausBot personas, instructions, memories, skills, and paused routines via the 2-step Settings import wizard (with automatic secret redaction), and empower local OpenAI-compatible models with built-in read-only/engineering tools and loop guardrails.
- **Scheduled Jobs & Autonomous Routines (`v0.5.0`)**: Event-driven zero-dependency SQLite scheduler (`cron`, daily, weekly, interval) with zero idle wakeups, isolated short-TTL ACP / local-LLM background execution, `silent_if_nothing_to_report` noise suppression, optional Chief digest escalation, durable `waiting_approval` gates, and automatic conversion of imported Grok Bot routines.
- **Interactive Tool Approval & Image Preview**: Approve or reject ACP tool calls inline in the chat pane, and preview generated local images full-screen via `/api/media` Lightbox.
- **Bilingual UI (EN / 中文) & Extensible i18n**: Switch live between English and Chinese in the header (`EN / 中文`), with modular locale dictionaries in [`sidecars/client/web/i18n.js`](./sidecars/client/web/i18n.js).

### Official ACP Cloud Model Picker (`Gemini 4 Neon` & `Gemini Helium`)

![Native macOS Dark Mode — Official Antigravity ACP Live Model Switcher with Gemini 4 Neon, Gemini Helium & Hydrogen](./docs/images/macos-v04-dark-models.png)

> *Native SwiftUI macOS App (`v0.4.0`, Dark Mode) showing the live **Official Antigravity ACP** model switcher with first-class **Gemini 4 Neon**, **Gemini Helium**, **Gemini 4 Hydrogen**, **Orchestrator**, and **Claude** tiers — preserving warm ACP sessions across same-engine model switches.*

### Native iPhone Companion App (`v0.4.0`, SwiftUI iOS 17+)

| Chief Delegation & Group Routing (Light) | Grok-Style Specialist Chat (Dark) | Slide-Out Team Drawer (Dark) |
| :---: | :---: | :---: |
| <img src="./docs/images/ios-light-delegation.png" width="250" alt="Agy Bot iPhone Light Mode — Chief Group Delegation & Specialist Execution" /> | <img src="./docs/images/ios-dark-chat.png" width="250" alt="Agy Bot iPhone Dark Mode — Grok-Style Specialist Chat" /> | <img src="./docs/images/ios-drawer-dark.png" width="250" alt="Agy Bot iPhone Dark Mode — Slide-Out Roster Drawer" /> |

> *Real-device native SwiftUI iPhone app (`AgyBotIOS`, connected over Tailscale Serve HTTPS): **Chief -> Specialist** group dispatch cards with live tool tracking, crisp Light & Dark themes, Apple Speech dictation, and instant slide-out drawer for bots, groups, and sessions.*

<details>
<summary>More Screenshots: iPhone Light Drawer, Tailscale Pairing Settings & macOS Multi-Agent Group Delegation</summary>

| iPhone Light Drawer | iPhone Settings & Tailscale Host Pairing |
| :---: | :---: |
| <img src="./docs/images/ios-drawer-light.png" width="260" alt="Agy Bot iPhone Light Mode Drawer" /> | <img src="./docs/images/ios-settings-pair.png" width="260" alt="Agy Bot iPhone Settings & Tailscale Host Pairing" /> |

![Agy Bot Native macOS App Light Mode — Chief Group Delegation & Live Specialist Execution](./docs/images/macos-light-delegation.png)

![Agy Bot Native macOS App Dark Mode — Group Chat, 5-Tool Execution & Markdown Tables](./docs/images/macos-dark-group.png)

</details>

## Architecture

![Agy Bot Architecture](./docs/images/architecture.png)

## Requirements

- **Antigravity Desktop** & **`agy` CLI** installed and signed in (`agy acp --stdio` available in `PATH` or `~/.local/bin/agy`)
- **Node.js >= 22.13.0** (uses built-in `node:sqlite` with zero `npm install` needed)

## Installation

### Native macOS Desktop App (macOS 14+ Apple Silicon, Recommended)

Download `AgyBot-v*.dmg` from [GitHub Releases](https://github.com/JerryXiong/agy-bot/releases/latest) (or build from source via `bash scripts/build-macos-app.sh`) and drag **`AgyBot.app`** into **`/Applications`**.

- **Standalone or Shared Engine**: `AgyBot.app` bundles the full Sidecar engine out of the box (no Antigravity IDE plugin required). If the `v0.3.2+` Antigravity plugin is already running on `:8790`, the app automatically shares it without spawning a duplicate process.
- **First Launch / Overwrite Install (macOS Gatekeeper)**: Because the open-source DMG is ad-hoc signed (`codesign --sign -`, not Apple-notarized), macOS may display *"Apple could not verify 'AgyBot' is free of malware"* after downloading via a browser. Click **Done** (do **not** click Move to Trash), then run once in Terminal:
  ```bash
  xattr -cr /Applications/AgyBot.app && open /Applications/AgyBot.app
  ```
  *(Alternatively: **System Settings → Privacy & Security → Open Anyway**.)*
- **Remote Pairing & Engine Settings**: Open **Settings (`⌘,`) → Pairing** on your host Mac to generate a QR code / 12-character code (`agybot://pair?...`) for another Mac over Tailscale HTTPS, and use **Settings → Models** to check Gemini ACP status or configure local/custom OpenAI-compatible endpoints.

### Native iPhone Companion App (iOS 17+)

Connect your iPhone to your host Mac's Agy Bot over Tailscale Serve HTTPS with full native SwiftUI ergonomics (slide-out drawer, 120Hz streaming Markdown, remote tool permission approvals, Apple Speech dictation, photo/camera/file attachments, and Keychain credentials):

- **Option A — Sideload Release IPA (Recommended)**: Download `AgyBot-iOS-v*.ipa` (`-unsigned.ipa`) from [GitHub Releases](https://github.com/JerryXiong/agy-bot/releases/latest) and install via **SideStore**, **AltStore**, or **Sideloadly** — or add the AltStore/SideStore source directly:
  ```text
  https://raw.githubusercontent.com/JerryXiong/agy-bot/main/docs/altstore-source.json
  ```
- **Option B — Build Directly with Xcode**: Open `clients/apple/AgyBotIOS/AgyBotIOS.xcodeproj` in Xcode, select your personal Apple Development Team under **Signing & Capabilities**, and press **Run (`⌘R`)** on your iPhone (or run `bash scripts/build-ios-ipa.sh` to package an unsigned `.ipa`).
- **2-Second QR Pairing**: On your host Mac, ensure Tailscale Serve is active (`tailscale serve --bg --https=8790 http://127.0.0.1:8790`), open **Settings (`⌘,`) → Pairing**, and scan the QR code from the iPhone app.

### Native Android Companion App (Android 8.0+ / API 26+, Pure OSS)

Connect your Android phone to your host Mac's Agy Bot over Tailscale Serve HTTPS with a pure open-source, zero-GMS Jetpack Compose client (CameraX + ZXing QR pairing, Room local cache, Android Keystore AES-256-GCM credentials, live thinking/tool streaming cards, Group Members sheet, and on-demand background run guard):

- **Option A — Install Signed Release APK (Recommended)**: Download `AgyBot-Android-v*.apk` from [GitHub Releases](https://github.com/JerryXiong/agy-bot/releases/latest) (signed with dedicated open-source certificate `CN=JerryXiong OSS`, SHA-256 `ccb5ec3b78b0a2fbd7f2cdb1ca0ce4866ceeec8a37f3eb3e5a187750497d43aa`).
- **Option B — Build from Source**: Run `bash scripts/build-android-apk.sh` (requires JDK 17 + Android SDK).
- **2-Second QR Pairing**: Open **Settings → Scan QR / Pair Remote Host** and scan your host Mac's pairing QR code (`Settings → Pairing`).

### Option 1: Git Clone Directly into Antigravity Plugins (IDE Aux Pane)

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

## Updating & Migrating from `v0.2.x` (Preserving Your Data)

Starting in **`v0.3.2`**, persistent user data (`agy-bot.db`, `avatars/`, `uploads/`, and `prompts/`) lives in an independent user-owned directory: **`~/.agy-bot/data/`** — uninstalling or reinstalling the Antigravity plugin will no longer delete your bots or chat history.

- **Migrating from `v0.2.x` Plugin (Zero Data Loss)**:
  > **Important**: Always install and launch `v0.3.2+` (either `AgyBot.app` or an in-place plugin update) **before** uninstalling your old `v0.2.x` plugin. On first boot, `v0.3.2` automatically copies `~/.gemini/antigravity/sidecar_data/agy-bot/client/data/` into `~/.agy-bot/data/`. Uninstalling the legacy plugin first causes Antigravity to delete the old sandbox data directory.
  - **Switching to Standalone macOS App**: Open `AgyBot.app` first → confirm your bots/chats appear (auto-migrated to `~/.agy-bot/data/`) → uninstall the legacy `v0.2.x` plugin → click **Re-check :8790** (or restart `AgyBot.app`).
  - **Keeping IDE Plugin + macOS App**: Upgrade the plugin in-place (`git pull` or extract `.zip` over `~/.gemini/config/plugins/agy-bot`), click **Restart**, then open `AgyBot.app` to share `:8790`.
- **Installed via `git clone`**:
  ```bash
  cd ~/.gemini/config/plugins/agy-bot && git pull
  ```
  Then click **Restart** in the Agy Bot header. Your bots, chat history, avatars, and local LLM settings stay intact.
- **Installed via Release `.zip`**: Extract the new release archive directly over `~/.gemini/config/plugins/agy-bot/` (`unzip -o agy-bot-v*.zip -d ~/.gemini/config/plugins/agy-bot`), then click **Restart**.

## Local OpenAI-Compatible Models

![Local OpenAI-Compatible Model Running Live in Native macOS Specialist Chat](./docs/images/macos-local-omlx.png)

<details>
<summary>Endpoint Settings Drawer</summary>

![Local OpenAI Endpoint Config](./docs/images/ui-local-llm.png)

</details>

1. In the **macOS App**, open **Settings (`⌘,`) → Models** (or in the Web UI, select a specialist bot and open **Settings / Routing** in the top-right header; Chief stays on Official ACP).
2. Choose a preset (**oMLX :8000**, **LM Studio :1234**, **Ollama :11434**, or **Custom OpenAI API** for any local or remote `https://.../v1` OpenAI-compatible provider), adjust the Base URL if needed, and optionally enter an API key.
3. Click **Save & Test** to discover available chat models live.
4. Switch any specialist bot's engine between **Official Antigravity ACP (Cloud)** and **OpenAI-Compatible API**.

You can also override defaults via environment variables (`LOCAL_LLM_URL`, `LOCAL_LLM_API_KEY`, `AGY_BOT_ACP_BIN`, `AGY_BOT_STANDALONE_PORT`, `AGY_BOT_ALLOWED_HOSTS`, `AGY_BOT_MEDIA_ROOTS`, `AGY_BOT_UPSTREAM_PROXY`). Use `AGY_BOT_MEDIA_ROOTS` (separated by `;` on Windows or `:` on macOS/Linux) to allow `/api/media` image previews from additional project drives or directories beyond your home folder, temp directory, and `dataDir`.

## Remote & LAN Access (Native iPhone App & PWA via Tailscale)

Antigravity's built-in Remote Control does not load third-party Aux Pane plugins. To use the host Mac's Agy Bot cleanly from your **iPhone** or another **Mac / laptop** over **one private HTTPS URL** with zero `0.0.0.0` exposure:

1. **Enable Tailscale Serve on port `8790`** on the host Mac running Agy Bot (using `--https=8790` avoids overwriting anything already served on port `443`):
   ```bash
   tailscale serve --bg --https=8790 http://127.0.0.1:8790
   ```
   Check the active HTTPS URL with `tailscale serve status`:
   `https://<your-mac>.<tailnet>.ts.net:8790/`
2. **Connect with Native Apps (Recommended) or Standalone PWA**:
   - **Native iPhone / Mac App**: Open **Settings (`⌘,`) → Pairing** on your host Mac and scan the QR code (or enter the 12-character code) inside `AgyBotIOS` / `AgyBot.app`.
   - **iPhone / Laptop Zero-Install PWA**: Open `https://<your-mac>.<tailnet>.ts.net:8790/` in Safari / Chrome and choose **Share → Add to Home Screen** (or **Install Agy Bot**). On the same Wi-Fi, Tailscale automatically uses direct LAN peer-to-peer traffic over valid HTTPS.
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

- **Official Roadmap**: [ROADMAP.md](./ROADMAP.md) — milestone progress across Web/PWA (`v0.2.x`), native macOS (`v0.3.x`), native iPhone (`v0.4.0`), native Android & Grok Import (`v0.4.1`), Scheduled Jobs (`v0.5.0`), and `v0.6+`
- **Contributing Guide**: [CONTRIBUTING.md](./CONTRIBUTING.md)
- **GitHub Discussions**: [Questions, Ideas & Showcases](https://github.com/JerryXiong/agy-bot/discussions)
- **Telegram Group**: [Join Agy-Bot Community](https://t.me/+OhK8Gws9NpgwNzU1)

## License

[MIT](./LICENSE) — Built by [Jerry Xiong (@Jerry_Galaxy)](https://x.com/Jerry_Galaxy).
