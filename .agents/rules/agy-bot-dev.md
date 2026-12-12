---
trigger: always_on
description: Standalone Agy Bot workspace engineering context, invariants, and build/test commands
---

# Agy Bot — Project Engineering Context

This repository is the standalone **Agy Bot** project (Antigravity plugin + zero-dependency Node Sidecar + native SwiftUI macOS client). Always open this repository as its own workspace so rules stay cleanly isolated from unrelated projects.

## Architecture Overview
- **Sidecar Runtime (`sidecars/client/`)**: Pure Node.js ESM (`>=22.13` for built-in `node:sqlite`), **zero external npm dependencies**. Serves HTTP + SSE APIs strictly bound to `127.0.0.1` (default port `8790`), plus the Web/PWA console (`sidecars/client/web/`).
- **Persistent Data**: Stored in `~/.agy-bot/data/agy-bot.db` (plus `avatars/`, `uploads/`, `prompts/`) so uninstalling/reinstalling the IDE plugin or overwriting `AgyBot.app` never wipes user bots, history, or sessions.
- **Native macOS Client (`clients/apple/`)**: Swift Package (`AgyBotCore` + `AgyBotMac`) targeting macOS 14+, bundling the Sidecar runtime inside `AgyBot.app/Contents/Resources/sidecar` for standalone launch and supporting remote Tailscale HTTPS pairing (`agybot://pair`).
- **Engines**:
  - Official Antigravity ACP (`sidecars/client/server/engine-acp.mjs`): stdio JSON-RPC 2.0 via `agy acp --stdio`, with auto proxy detection (`env` -> macOS `scutil --proxy` fallback, stripping unreachable proxies and nonexistent CA cert paths).
  - Multi-Provider OpenAI-Compatible API (`sidecars/client/server/engine-local.mjs`): supports oMLX, LM Studio, Ollama, DeepSeek, OpenRouter, OpenAI, and custom OpenAI-compatible groups routed via `providerId::modelId`.
- **Group Chat Architecture**:
  - Group ACP sessions are strictly isolated from 1-on-1 DM sessions via `group_bot_sessions (group_id, session_id, bot_id)`.
  - Unmentioned messages in groups containing `Chief` + specialists are routed first by `Chief` (`<<<ACTION:GROUP_DELEGATE>>>`), emitting a compact `routing_trace` dispatch card instead of duplicating specialist replies.

## Engineering Guardrails
1. **Single Source of Truth Versioning**: `plugin.json` is the sole version source read by the Sidecar, ACP handshake, `scripts/build-macos-app.sh`, and `scripts/package-release.mjs`. `build-macos-app.sh` automatically injects `git rev-parse --short HEAD` into `Info.plist` (`CFBundleVersion`, `AgyGitCommit`, `AgyBuildTime`) and `build-meta.json` (exposed via `/api/health`).
2. **Zero External Dependencies in Sidecar**: Never add `node_modules` / npm packages under `sidecars/client/`.
3. **Security & Public-Repo Hygiene**:
   - Never bind the HTTP server to `0.0.0.0` (keep `127.0.0.1`; remote access goes through Tailscale Serve HTTPS + paired token auth).
   - Never commit personal paths, LAN IPs, Tailscale hostnames, API keys, or secrets into tracked files. Keep local publish overrides (e.g., `AGY_MAC_PUBLISH_DIR`, `AGY_MAC_PUBLISH_URL`) exclusively inside gitignored `scripts/build-macos.local.env`.
4. **Hardware & UI Invariants**:
   - Preserve the zero-microphone hardware guard in `SpeechCaptureBridge` (headless Macs such as Mac Studio may have 0 built-in audio input devices).
   - Avoid `.defaultScrollAnchor(.bottom)` on dynamic `LazyVStack` chat streams (causes blank-viewport overshoot on macOS when tall streaming bubbles collapse); use clamped `NSClipView` bottom scrolling.
   - Keep `L10n.swift` (`en` / `zh`) and `sidecars/client/web/i18n.js` (`en` / `zh`) at 100% key parity.
5. **Release Discipline**:
   - Do **not** merge feature branches to `main`, update `marketplace.json` release hashes, or publish a GitHub Release tag unless explicitly requested by the user.

## Standard Commands
```bash
# Backend & Web tests (Node >= 22.13)
node --test sidecars/client/test/*.test.mjs

# Swift Core & E2E tests
swift test --package-path clients/apple

# Strict plugin manifest validation
agy plugin validate . --strict

# Build ad-hoc signed macOS App + DMG (commit first so git commit hash is clean without -dirty)
bash scripts/build-macos-app.sh
codesign --verify --deep --strict dist/AgyBot.app

# Clean-env local relaunch (avoids inheriting ephemeral IDE proxy/CA env vars)
env -i HOME="$HOME" USER="$USER" LOGNAME="$LOGNAME" SHELL="/bin/zsh" \
  PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin" \
  open -a dist/AgyBot.app
```
