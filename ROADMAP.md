# Agy Bot Roadmap

**English** | [简体中文](./ROADMAP_ZH.md) | [README](./README.md) | [Contributing](./CONTRIBUTING.md)

This roadmap outlines the milestone plan and architectural principles for **Agy Bot**. Each milestone is scoped around concrete, user-facing deliverables so contributors and users know where the project is heading before opening PRs.

## Architectural Principles & Guardrails

These core constraints apply across all milestones:

- **100% Antigravity ToS Compliant**: Strictly uses unmodified official `agy acp --stdio` and Antigravity Sidecar interfaces. Zero OAuth token extraction and zero external model proxy exposure.
- **Zero External npm Dependencies (Core Sidecar)**: Built with pure Node.js ESM (`>= 22.13.0`) and built-in `node:sqlite` (WAL mode) so installation and upgrades remain instant and self-contained.
- **Loopback-First Security**: The sidecar binds strictly to `127.0.0.1`. Remote and mobile access runs exclusively over private HTTPS tunnels such as Tailscale Serve or authenticated reverse proxies.
- **Safety Guardrails & Observability**: Long-running workflows rely on liveness watchdogs plus configurable upper safety bounds (never silently replaying tool calls that already caused side effects).
- **Decoupled Native Clients**: Native desktop and mobile clients talk to the sidecar exclusively over documented REST + SSE APIs and are packaged separately from the lightweight Antigravity plugin `.zip`.

---

## Milestones

### v0.2.x — Core Workbench & Remote PWA Stability *(Shipped)*

- [x] **v0.2.0 / v0.2.1** — Telegram-style multi-agent IM workbench inside Antigravity Aux Pane & standalone `:8790` window; warm resident Official ACP reuse, Chief dynamic specialist creation & parallel delegation, manual group chats (`@mention`), local OpenAI-compatible models (`oMLX` / `LM Studio` / `Ollama`), file/clipboard image attachments, Light/Dark themes, custom avatars, and bilingual UI (`EN / 中文`).
- [x] **v0.2.2** — Tailscale Serve HTTPS (`--https=8790`), iOS/macOS standalone PWA support, SSE `clientId` deduplication & mobile anti-stall watchdog, Safari `Load failed` idempotent retry, Chief `Tone & Guidelines` injection, and global **ACP Upstream Proxy** settings (`Auto / Direct / Custom`).
- [x] **v0.2.3** — Stability consolidation & live UX polish:
  - [x] ACP `session/cancel` drain barrier & stable `bot.id` queue serialization (#3)
  - [x] Separate model-stream vs. active-tool idle watchdog (`toolIdleTimeoutMs`) (#4)
  - [x] Stabilized test timing & Windows mock ACP E2E support (#5)
  - [x] Per-thread message serialization, long-turn resilience with `partialProgress` resume, pre-side-effect ACP auto-respawn, dead-session Evict-then-Rehydrate, and restart recovery notices (#6 / #7)
  - [x] Live roster activity indicators, newest-message ordering (`last_message_at`), zero-flicker unread badges, Web Audio chimes, and dual Web/Plugin alerts (#9)

---

### v0.3.1 — Native Client Protocol Layer & Pairing Foundation *(Shipped in v0.3.2)*

**Deliverable**: Stable, documented client protocol + pairing UX ready for first-party and third-party native clients or CLI tooling.

- [x] **Optional Token Auth for Native Clients**: Support `X-Agy-Bot-Token` / `Authorization: Bearer <token>` alongside existing same-origin browser CSRF checks so native apps (which do not send browser `Origin` headers) connect securely without compromising loopback/Tailnet safety.
- [x] **Pairing Panel & QR Code**: Generate a one-click pairing payload / QR code (Tailscale HTTPS URL + token) inside the host Web UI / Aux Pane so mobile and laptop clients pair in seconds.
- [x] **Cursor Pagination & Incremental Sync**: Add `?before=` / `?after=` message history endpoints and lightweight sync metadata so native apps can open instantly from local cache and catch up incrementally.
- [x] **Public Client Contract (`docs/API.md`)**: Document stable REST endpoints, SSE event schemas, attachment upload/media preview flows, and interactive permission resolution.

---

### v0.3.2 – v0.3.4 — Native macOS Client (SwiftUI), Warm ACP Pool & Security Hardening *(Shipped)*

**Deliverable**: `v0.3.2` shipped the Web Plugin + Sidecar (`~/.agy-bot/data/` storage, multi-session archive, group ACP isolation, and persistent tool grants); `v0.3.3` shipped the standalone native macOS desktop app (`AgyBot-v0.3.3-arm64.dmg`, `macOS 14+ Apple Silicon`) sharing a reusable Apple Core module for iOS, together with `Host`/proxy security hardening (#18), cross-platform media paths & SVG sandbox CSP (#21), per-thread composer draft isolation (#22), and standalone reload port retry (#17); `v0.3.4` added bounded warm-session LRU/idle-TTL pooling & incremental `seq` group deltas (#24–#26), streamlined hidden-titlebar macOS layout with isolated Dev preview runner, and local date/day-divider formatting.

- [x] **Native Typography & Visual Polish**: CoreText SF Pro + PingFang SC rendering, native `.ultraThinMaterial` translucent `NavigationSplitView` sidebar, Grok/Telegram-inspired dark & light palettes, and hairline borders.
- [x] **120Hz Incremental Streaming & Native SSE**: Native `URLSession.bytes` SSE stream parser (free from browser connection pool limits), block-cached streaming Markdown + syntax-highlighted code blocks, collapsible reasoning/tool cards, and full-screen image viewer.
- [x] **Local Cache & Keychain Credentials**: Instant launch via local message caching and system Keychain storage for host URL / pairing token (seamless switching between local `127.0.0.1:8790` and Tailscale HTTPS).
- [x] **macOS Desktop Ergonomics**: Menu bar presence + global shortcut to summon Chief, native macOS notifications & Dock unread badge, inline tool permission sheets, and native `Cmd+V` screenshot/file paste.

---

### v0.4.0 — Native iPhone Client (SwiftUI iOS) *(Shipped)*

**Deliverable**: Standalone native iPhone companion app (`AgyBot-iOS-v0.4.0-unsigned.ipa`, `iOS 17+`), completing the **macOS + iPhone + Web/PWA** tri-platform suite while reusing `AgyBotCore` (API client, SSE engine, local cache, localization, and timestamp formatting).

- [x] **2-Second QR Pairing & Keychain Auth**: Scan the host Mac's pairing QR code (`agybot://pair?...`) or enter the 12-character code to connect securely over Tailscale Serve HTTPS with credentials stored in iOS Keychain.
- [x] **Native Mobile IM Experience**: Grok-inspired full-screen chat with slide-out left drawer for bots, groups, and sessions; 120Hz elastic scrolling, streaming Markdown + code copy, image lightbox, day dividers, inline remote tool permission approvals, quick model switcher, Apple Speech tap-to-dictate, and Photos / Camera / Files attachments.
- [x] **Unsigned IPA & AltStore/SideStore Distribution**: Reproducible unsigned `.ipa` build script (`scripts/build-ios-ipa.sh`) and `docs/altstore-source.json` feed for SideStore / AltStore / Sideloadly or direct Xcode builds.
- [x] **Gemini Helium & macOS Custom Avatar Editor**: First-class **Gemini Helium** (`Medium / Low / High / XHigh`) model group across macOS, iPhone, and Web/PWA, plus native macOS Inspector bot/group avatar upload & reset synced live over SSE.

---

### v0.4.1 — Native Android Client (Jetpack Compose), Grok Bot Import & Local LLM Tools *(Shipped)*

**Deliverable**: Standalone pure-OSS Android companion app (`AgyBot-Android-v0.4.1.apk`, Android 8+ / zero GMS), prompt-guided Grok Bot / OpenMausBot migration wizard across macOS & Web, and built-in local OpenAI-compatible tool execution with loop guardrails.

- [x] **Native Android Companion App (Jetpack Compose)**: Zero-GMS CameraX + ZXing QR pairing, Room local cache, Android Keystore AES-256-GCM credentials, Mac-parity 7-group ACP + local provider model switcher, live thinking & tool execution streaming cards, Group Members sheet, compact bottom-host drawer, and on-demand background run guard.
- [x] **Prompt-Guided Grok Bot Data Import**: 2-step Settings import wizard on macOS & Web supporting JSON, Markdown, and OpenMausBot `grok-bot-export` v1 files with secret redaction, conflict handling, and SQLite `instructions` / `memory` / `pausedRoutines` editing in Bot Inspector.
- [x] **Local OpenAI-Compatible Core Tools & Guardrails**: Built-in read-only & engineering tools for local/OpenAI-compatible bots, repetition-loop fuse, and Active Tools visibility across macOS, iPhone, Android, and Web.

---

### v0.5.0 — Scheduled Jobs & Autonomous Routines *(Shipped)*

**Deliverable**: Zero-dependency per-specialist scheduled background workflows with event-driven next-fire scheduling (zero idle wakeups), SQLite idempotent run ledger, Chief escalation, durable approval gates, and one-click activation of routines imported from Grok Bot / OpenMausBot (grounded in community RFC [#15](https://github.com/JerryXiong/agy-bot/issues/15)).

- [x] **Event-Driven SQLite Scheduler & Idempotent Run Ledger**: Zero-npm-dependency single-timer scheduler (zero wakeups when no jobs are enabled, 15-minute max sleep cap for sleep/clock-jump resilience) supporting cron expressions, daily/weekly times, and fixed intervals; `(job_id, slot_key)` uniqueness prevents duplicate runs across restarts, with `skip` / `coalesce_one` missed-run policies and frozen `config_snapshot_json` per run.
- [x] **Isolated Background Execution & Multi-Engine Support**: Run scheduled jobs on both Official ACP (isolated short-TTL background session that never evicts interactive warm chats) and local OpenAI-compatible models (`oMLX` / `LM Studio` / `Ollama` for zero-quota overnight monitoring) with per-job `timeout_ms`.
- [x] **Noise Suppression, Chief Escalation & Durable Approval Gate**: Support `silent_if_nothing_to_report` (ledger-only recording with zero chat spam), automatic actionable digest escalation to specialist/group/Chief, and SQLite-persisted `waiting_approval` gates before external side effects.
- [x] **Grok Bot Import Compatibility**: Automatic paused-job creation & one-click activation of imported `pausedRoutines` (including natural-language / cron schedules from Grok Bot & OpenMausBot exports) directly into live scheduled jobs.
- [x] **Cross-Platform REST + SSE Control Plane**: Full job CRUD, enable/pause toggle, **Run Now**, and run-history ledger in macOS & Web, plus mobile status/history/Run Now/approval support on Android (and `AgyBotCore` protocol parity for iPhone).

---

### v0.6+ — Ecosystem & Community Contributions *(Exploring / Help Wanted)*

- [ ] **iOS Live Activity & Push Enhancements**: Display active Chief delegation and scheduled job progress (specialist name, tool step count, elapsed time) on the Lock Screen and Dynamic Island.
- [ ] **Structured Context & Layered Memory (#14)**: Structured session handoffs and layered persistent memory across long-running projects.
- [ ] **Additional UI Locales (`i18n.js`)**: Japanese, Korean, Spanish, Portuguese, French, German, etc. — PRs very welcome!
- [ ] **Local TTS Playback**: On-device voice playback for assistant replies and scheduled Chief briefings.

---

## How to Get Involved

- Have feedback or want to claim a milestone item? Comment on the pinned **Roadmap** issue or start a thread in [GitHub Discussions](https://github.com/JerryXiong/agy-bot/discussions).
- Before working on large architectural changes, please open an issue first and review [`CONTRIBUTING.md`](./CONTRIBUTING.md) so we stay aligned on scope and design.
