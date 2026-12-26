# Agy Bot Client Protocol Specification (`v1`)

**English** | [简体中文](./API_ZH.md) | [README](../README.md) | [Roadmap](../ROADMAP.md)

This document defines the stable HTTP REST, Server-Sent Events (SSE), QR pairing, cursor pagination, and incremental sync contract exposed by the **Agy Bot Sidecar** (introduced in `v0.3.1`).

First-party native clients (`v0.3.2` macOS SwiftUI, `v0.4` iOS SwiftUI), community clients, and automation scripts should implement against this contract.

---

## 1. Transport, Versioning & Capability Discovery

- **Default Loopback Binding**: The sidecar strictly listens on `127.0.0.1` (default standalone port `8790`, plus Antigravity's dynamic Aux Pane port when hosted inside Antigravity).
- **Remote Exposure**: Remote access runs over Tailscale Serve HTTPS (`https://<node>.ts.net:8790`) or an authenticated reverse proxy allow-listed via `AGY_BOT_ALLOWED_HOSTS`.
- **Content Encoding**: JSON endpoints use UTF-8 `application/json`. `POST /api/uploads` accepts both JSON (`base64` / `dataUrl`) and raw binary bodies.

### `GET /api/health`

Always reachable (even when `remote_required` is enabled and the client is not yet authenticated).

**Authenticated / Host-Local Response (`200 OK`)**:

```json
{
  "ok": true,
  "version": "0.3.1",
  "protocolVersion": 1,
  "serverInstanceId": "9c6c8a4b-6f2d-4c5c-96f9-26a19be31a12",
  "capabilities": [
    "token_auth",
    "pairing_qr",
    "cursor_pagination",
    "incremental_sync",
    "sse_replay",
    "binary_uploads",
    "interrupt_send",
    "bot_sessions",
    "context_usage"
  ],
  "authMode": "remote_optional",
  "authRequired": false,
  "authenticated": true,
  "isLocalHost": true,
  "pid": 12345,
  "startedAt": "2026-12-06T00:00:00.000Z",
  "cloudEngine": "acp",
  "acpAvailable": true,
  "activeRunsCount": 0,
  "pendingPermissionsCount": 0
}
```

> **Redaction on unauthenticated remote requests**: When `authMode === "remote_required"` and an unauthenticated remote client calls `GET /api/health`, the server returns only the minimal discovery subset (`ok`, `version`, `protocolVersion`, `serverInstanceId`, `authMode`, `authRequired`, `authenticated`, `isLocalHost`, `capabilities`) without leaking host filesystem paths or local proxy settings.

---

## 2. Security, Authentication & QR Pairing

### 2.1 Host vs. Remote Classification

The sidecar classifies every request:
- **Direct Local Host (`isLocalHost: true`)**: Socket remote address is loopback (`127.0.0.1` / `::1`), `Host` header is loopback (`127.0.0.1`, `localhost`, `[::1]`), **and** no reverse-proxy forwarding headers (`X-Forwarded-For`, `X-Forwarded-Host`, `X-Real-IP`, `Tailscale-User-Login`, `Tailscale-User-Name`) are present.
- **Remote / Proxied (`isLocalHost: false`)**: Any request arriving via `*.ts.net`, an allow-listed reverse proxy domain, or carrying proxy forwarding headers.

### 2.2 Auth Modes

| Mode | Default | Behavior |
| --- | --- | --- |
| `remote_optional` | Yes | Compatible mode. Existing Tailscale PWA browsers continue working without a token; native clients can still pair and authenticate via Token headers. |
| `remote_required` | No | Strict mode. All remote `/api/*` requests (including `/api/bootstrap`, `/api/sync`, `/api/events`, `/api/media`, `/api/avatars/*`) must authenticate via a valid device Token header or `HttpOnly` session cookie. Direct host loopback remains seamless. |

### 2.3 Client Authentication Headers & Cookies

1. **Native Apps & Scripts (Recommended)**: Send one of:
   - `Authorization: Bearer agy_tok_...`
   - `X-Agy-Bot-Token: agy_tok_...`
   - Header-authenticated requests **do not require a browser `Origin` header** on mutating endpoints (`POST` / `PATCH` / `DELETE`). If a browser `Origin` header *is* present, it must still match the `Host` header.
   - Any explicit `Authorization` or `X-Agy-Bot-Token` header is **always validated**, even in `remote_optional` mode. Invalid or revoked tokens immediately return `401` (`code: "INVALID_TOKEN"`).
   - Never pass `agy_tok_...` in URL query strings; native SSE (`URLSession.bytes`) and image loaders must attach the header directly.
2. **Web / PWA Browsers**: Exchange a pairing code or token via `POST /api/auth/session` to receive a `SameSite=Strict; HttpOnly` (`Secure` over HTTPS) `agy_bot_session` cookie. Cookie-authenticated mutating requests remain protected by same-origin CSRF checks.

### 2.4 Host-Only Management Endpoints

The following management routes are strictly restricted to **Direct Local Host** (`403` with `code: "HOST_ONLY"` when called remotely, even with a valid device token):

- `GET /api/settings/auth` / `PATCH /api/settings/auth`
- `GET /api/pairing/info`
- `POST /api/pairing/codes`
- `GET /api/auth/tokens` / `POST /api/auth/tokens` / `DELETE /api/auth/tokens/:id`

### 2.5 QR Pairing URI & Exchange Lifecycle

1. Host calls `POST /api/pairing/codes` (default TTL: 300s, range 60–900s) and displays the returned SVG QR code and human-readable code (`XXXX-XXXX-XXXX`).
2. QR payload uses the compact custom URL scheme:
   ```text
   agybot://pair?v=1&url=https%3A%2F%2Fmy-mac.tail1234.ts.net%3A8790&code=AB3K-9PQ2-MN7X&host=Mac-Studio
   ```
   - `v`: Protocol version (`1`).
   - `url`: Normalized base URL (no trailing slash).
   - `code`: Single-use pairing code (12 chars, unambiguous Crockford Base32, 60-bit entropy).
   - `host`: Optional host display label.
3. Native client parses `url` and `code` and calls:

```bash
curl -X POST "https://my-mac.tail1234.ts.net:8790/api/pairing/exchange" \
  -H "Content-Type: application/json" \
  -d '{"code":"AB3K-9PQ2-MN7X","deviceName":"Jerry iPhone","platform":"ios"}'
```

**Response (`201 Created`)**:

```json
{
  "ok": true,
  "token": "agy_tok_...",
  "device": {
    "id": "tok_m4abc123",
    "name": "Jerry iPhone",
    "platform": "ios",
    "tokenPrefix": "agy_tok_4f8a9c",
    "createdAt": "2026-12-06T00:10:00.000Z",
    "lastSeenAt": "2026-12-06T00:10:00.000Z",
    "revokedAt": null,
    "active": true
  },
  "server": {
    "version": "0.3.1",
    "protocolVersion": 1,
    "serverInstanceId": "9c6c8a4b-6f2d-4c5c-96f9-26a19be31a12",
    "capabilities": ["token_auth", "pairing_qr", "cursor_pagination", "incremental_sync", "sse_replay", "binary_uploads", "interrupt_send", "bot_sessions", "context_usage"]
  }
}
```

The plaintext `token` is returned **once** and stored server-side strictly as a SHA-256 hash. Clients should store it in Keychain / secure storage.

### 2.6 Standard Auth Error Codes

| HTTP | `code` | Meaning |
| --- | --- | --- |
| `401` | `AUTH_REQUIRED` | Remote request requires authentication (`remote_required` mode). |
| `401` | `INVALID_TOKEN` | Bearer / `X-Agy-Bot-Token` header is malformed, unknown, or revoked. |
| `401` | `INVALID_CODE` | Pairing code does not match any active code. |
| `403` | `HOST_ONLY` | Host-local management route called remotely. |
| `403` | `FORBIDDEN_HOST` / `FORBIDDEN_ORIGIN` | Host header or browser Origin rejected. |
| `409` | `CODE_CONSUMED` | Pairing code was already redeemed. |
| `410` | `CODE_EXPIRED` | Pairing code exceeded its TTL. |
| `429` | `RATE_LIMITED` | Too many failed pairing/session attempts (inspect `Retry-After` header). |

---

## 3. Core Data Models

### `Entity` (Chief, Specialist Bot, or Group Chat)

```json
{
  "id": "chief",
  "kind": "chief",
  "name": "Chief (CEO)",
  "short": "CH",
  "role": "Chief Orchestrator",
  "subtitle": "Online · Task Orchestration",
  "color": "#5EB5F7",
  "bg1": "#1E3A5F",
  "bg2": "#0F223A",
  "avatarUrl": "/api/avatars/chief-1733440000000.png",
  "pinned": true,
  "unread": 0,
  "lastTime": "00:12",
  "lastPreview": "Ready.",
  "lastMessageAt": "2026-12-06T00:12:00.000Z",
  "engine": "acp",
  "model": "gemini-4-neon-high",
  "tone": "",
  "sandbox": true,
  "skills": [],
  "keywords": "",
  "members": [],
  "agyConversationId": "conv_abc123",
  "clearedSeq": 0,
  "custom": false,
  "createdAt": "2026-12-05T12:00:00.000Z"
}
```

### `Message`

```json
{
  "id": "msg_m4abc_9f12a34b",
  "seq": 108,
  "updatedSeq": 112,
  "threadId": "chief",
  "role": "bot",
  "senderId": "chief",
  "type": "text",
  "text": "Here is the summary...",
  "meta": {
    "streaming": false,
    "attachments": [],
    "reasoning": { "durationMs": 4200, "steps": [] }
  },
  "time": "00:12",
  "createdAt": "2026-12-06T00:12:00.000Z"
}
```

- `seq`: Explicit strictly monotonic insertion integer (immune to SQLite `VACUUM`). Defines chronological order and cursor pagination position.
- `updatedSeq`: Explicit strictly monotonic global mutation integer. Equals `seq` on insert and advances whenever `updateMessage` mutates streaming text, final output, or tool trace metadata.

### `ActiveRun`

```json
{
  "runId": "run_m4abc_1a2b3c",
  "threadId": "chief",
  "botId": "chief",
  "botName": "Chief (CEO)",
  "status": "tool_calling",
  "startedAt": 1764950400000,
  "toolCount": 3,
  "lastTool": "read_file",
  "partialText": ""
}
```

### `PendingPermission`

```json
{
  "id": "perm_m4abc_1a2b3c",
  "runId": "run_m4abc_1a2b3c",
  "threadId": "chief",
  "botId": "chief",
  "botName": "Chief (CEO)",
  "title": "Run shell command",
  "kind": "execute",
  "rawInput": { "command": "git status" },
  "options": [
    { "optionId": "allow_once", "name": "Allow once", "kind": "allow_once" },
    { "optionId": "reject_once", "name": "Reject", "kind": "reject_once" }
  ],
  "createdAt": 1764950401000
}
```

---

## 4. Cursor Pagination & Incremental Sync Playbook

Native clients with local SQLite / SwiftData caches should follow this zero-gap sync loop:

1. **Instant Cold Launch (`0ms` UI)**: Render cached `entities` and latest messages from local storage immediately.
2. **Initial Hydration (Empty Cache)**:
   - Call `GET /api/bootstrap?messagesLimit=30` (or `messagesLimit=0` to load metadata first and fetch threads lazily).
   - Store `syncCursor`, `serverInstanceId`, `entities`, `messagesByThread`, and `threadMeta`.
3. **Resume / Wake Catch-Up (Populated Cache)**:
   - Call `GET /api/sync?since=<localSyncCursor>&limit=200`.
   - Apply `clearedThreads` (delete cached messages for any thread where `clearedSeq > localLastClearedSeq`).
   - Upsert every item in `messages` by `id` (catches both newly created messages AND streaming edits that completed while offline!).
   - Replace roster metadata with `entities`, active progress with `activeRuns`, and pending dialogs with `pendingPermissions`.
   - If `hasMore === true`, repeat with `since=<nextCursor>` until `hasMore === false`, then persist `localSyncCursor = syncCursor`.
4. **Live Stream with Replay**:
   - Open `GET /api/events?clientId=<stableDeviceClientId>` with `Authorization: Bearer <token>` and `Last-Event-ID: <lastSseEventId>`.
   - Inspect `event: ready`: if `syncRequired === true` or `serverInstanceId` changed, run Step 3 (`GET /api/sync`) once.
5. **Upward Infinite Scroll**:
   - When the user scrolls to the top of a thread with `hasMoreBefore === true`, call `GET /api/threads/:id/messages?before=<oldestCursor>&limit=50` and prepend returned messages.

---

## 5. Complete REST Endpoint Reference

### Auth, Pairing & System

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public* | Server version, `protocolVersion`, `capabilities`, auth status, engine health (*redacted when remote & unauthenticated in `remote_required`). |
| `GET` | `/api/auth/status` | Public | Returns `{ authMode, authRequired, isLocalHost, authenticated, via, device }`. |
| `POST` | `/api/pairing/exchange` | Public (Rate-limited) | Exchanges `{ code, deviceName?, platform? }` for `201 { ok, token, device, server }`. |
| `POST` | `/api/auth/session` | Public (Rate-limited) | Web/PWA unlock: exchanges `{ code }` or `{ token }` for `HttpOnly` session cookie. |
| `POST` | `/api/auth/logout` | Public | Clears `agy_bot_session` cookie; optional `{ revoke: true }` revokes cookie's backing device token. |
| `GET` / `PATCH` | `/api/settings/auth` | Host-only | Read/update `{ mode: "remote_optional" \| "remote_required" }`. |
| `GET` | `/api/pairing/info` | Host-only | Auto-detects Tailscale Serve HTTPS URL, fallback URLs, and host display name. |
| `POST` | `/api/pairing/codes` | Host-only | Mints one-time pairing code (`{ url?, hostName?, label?, ttlSeconds? }`) -> `201 { id, code, uri, qrSvg, url, hostName, expiresAt, ttlSeconds }`. |
| `GET` / `POST` | `/api/auth/tokens` | Host-only | Lists paired devices or creates a manual long-lived token (`{ name, platform? }`). |
| `DELETE` | `/api/auth/tokens/:id` | Host-only | Revokes device token immediately and disconnects its live SSE streams (`auth_revoked`). |
| `POST` | `/api/system/restart` | Protected | Requests sidecar restart (`202 Accepted`). |

### Bootstrap, Sync & Threads

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/bootstrap?messagesLimit=50` | Initial workspace snapshot (`entities`, `messagesByThread`, `threadMeta`, `syncCursor`, `serverInstanceId`, `auth`, `activeRuns`, `pendingPermissions`, settings). `messagesLimit` accepts `0..500` (default `200`). |
| `GET` | `/api/sync?since=0&limit=200` | Global incremental delta since `updatedSeq > since`. Returns `{ serverInstanceId, latestEventId, syncCursor, nextCursor, hasMore, messages, clearedThreads, entities, activeRuns, pendingPermissions }`. |
| `GET` | `/api/threads/:id/messages` | Cursor-paginated history. Query params: `before` (`seq` or message `id`), `after` (`seq` or message `id`), `limit` (`1..500`, default `50` with cursor / `200` without). `before` and `after` are mutually exclusive. Returns `{ threadId, messages, hasMoreBefore, hasMoreAfter, oldestCursor, newestCursor, latestSeq }`. |
| `POST` | `/api/threads/:id/messages` | Sends a user message `{ text, attachments?, clientMsgId?, lang?, mode? }`. `mode` defaults to `"queue"`; pass `"interrupt"` to cancel the active turn in this thread and execute immediately ahead of queued items. `clientMsgId` provides 60s idempotency deduplication. Returns `202` (or `200` for `/reset` / `/clear` slash commands). |
| `POST` | `/api/threads/:id/read` | Clears `unread` counter to `0` and broadcasts `entity_updated`. |
| `POST` | `/api/threads/:id/clear` | Cancels active runs in thread, deletes thread messages, resets ACP session, advances `clearedSeq`, and broadcasts `thread_cleared`. |
| `POST` | `/api/threads/chief/ingest` | CC/forwards `{ fromBotId?, text }` into Chief's thread. |

### Bots, Groups & Avatars

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/bots` | Creates a specialist bot (or group when `kind: "group"`). |
| `POST` | `/api/groups` | Creates a manual group chat `{ name, subtitle?, members }`. |
| `PATCH` | `/api/bots/:id` | Updates bot/group fields (`name`, `role`, `tone`, `engine`, `model`, `keywords`, `sandbox`, `subtitle`, `skills`, `pinned`, `members`, `color`, `bg1`, `bg2`). Changing `model`/`engine`/`role`/`tone`/`sandbox` automatically resets bound ACP session (`sessionReset: true`). |
| `DELETE` | `/api/bots/:id` | Deletes a specialist or group (Chief cannot be deleted). |
| `POST` | `/api/bots/:id/reset` | Resets a bot's bound `agyConversationId`. |
| `GET` | `/api/bots/:id/sessions` | Lists active and archived sessions for a bot (title, messageCount, contextUsed, contextWindow, agyConversationId). |
| `POST` | `/api/bots/:id/sessions` | Archives the current active session and opens a fresh blank session (`agyConversationId = null`, context reset to `0`). |
| `POST` | `/api/bots/:id/sessions/:sessionId/activate` | Switches the bot's active view & `agyConversationId` back to an archived session and returns its messages. |
| `DELETE` | `/api/bots/:id/sessions/:sessionId` | Deletes an archived (non-active) session and its messages. |
| `POST` / `DELETE` | `/api/bots/:id/avatar` | Uploads (`{ dataUrl }` PNG/JPG/WebP/GIF <= 1MB) or clears custom avatar. |
| `GET` | `/api/avatars/:filename` | Serves stored avatar image with immutable caching. |

### Uploads, Media, Permissions & Runs

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/uploads` | Uploads attachment (max 8MB). Accepts **either** JSON `{ name, mimeType, dataBase64 \| dataUrl }` **or** raw binary body (`Content-Type: image/png`, `application/octet-stream`, etc.) with filename in `?name=` query param or `X-Filename` header. Returns `201 { ok: true, attachment }`. |
| `GET` | `/api/media?path=<absPath>` | Serves allowed image extensions (`.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.svg`, `.avif`) within safe host roots. |
| `POST` | `/api/permissions/:id` | Resolves an interactive ACP tool approval: `{ optionId }` or `{ cancelled: true }`. |
| `POST` | `/api/runs/:id/cancel` | Cancels an active or queued run. |
| `POST` | `/api/runs/:id/promote` | Interrupts the currently executing turn in the same thread and moves this queued run to the front of the queue to execute immediately. |

### Global Settings

| Method | Path | Description |
| --- | --- | --- |
| `GET` / `PATCH` | `/api/settings/local-llm` | Configure local OpenAI-compatible preset, `baseUrl`, and optional `apiKey`. |
| `GET` | `/api/local/models` | Probes configured local OpenAI-compatible server for available models. |
| `GET` / `PATCH` | `/api/settings/acp-proxy` | Configure ACP upstream proxy `{ mode: "auto" \| "direct" \| "custom", customUrl? }`. |
| `GET` / `PATCH` | `/api/settings/notifications` | Read/update `{ enabled, sound, desktop, scope, notifyOnPermission }`. |
| `POST` | `/api/settings/theme` | Persist UI theme `{ theme: "dark" \| "light" }`. |
| `POST` | `/api/settings/lang` | Persist UI language `{ lang: "en" \| "zh" }`. |

---

## 6. Server-Sent Events (`GET /api/events`)

### Connection & Replay

- **Query parameters**:
  - `clientId`: Stable per-window/per-device ID (reconnecting with the same `clientId` cleanly replaces any stale connection instead of consuming an extra slot).
  - `lastEventId`: Optional fallback if client cannot set the standard `Last-Event-ID` request header.
- **Wire format**: Every broadcast event includes a monotonically increasing `id: <int>` line (ring buffer retains the latest 250 events).

```text
event: ready
data: {"ok":true,"serverInstanceId":"9c6c8a4b-...","latestEventId":42,"replayed":2,"syncRequired":false}

id: 41
event: message_added
data: {"threadId":"chief","message":{"id":"msg_...","seq":108,"updatedSeq":108,"role":"bot","text":"..."}}
```

### Event Reference

| Event | Payload | Notes |
| --- | --- | --- |
| `ready` | `{ ok, serverInstanceId, latestEventId, replayed, syncRequired }` | Sent immediately on open. If `syncRequired: true`, call `GET /api/sync`. |
| `ping` | `{}` | Sent every 10s as keepalive. |
| `superseded` | `{ reason: "replaced" \| "max_clients" }` | Stream closed due to newer connection with same `clientId` or port cap. |
| `auth_revoked` | `{ reason: "token_revoked" }` | Token was revoked on host; client must discard token and prompt re-pairing. |
| `message_added` | `{ threadId, message }` | New message persisted (contains `seq` and `updatedSeq`). |
| `message_updated` | `{ threadId, message }` | Streaming update or completion edit (`updatedSeq` incremented). |
| `thread_cleared` | `{ threadId, entity }` | Thread history wiped (`entity.clearedSeq` updated). |
| `entity_updated` | `{ entity }` | Bot/group metadata, `unread`, `lastPreview`, or `lastMessageAt` changed. |
| `bot_created` | `{ bot, entity }` | New specialist or group created. |
| `bot_deleted` | `{ id, botId }` | Specialist or group removed. |
| `run_status` | `{ runId, threadId, botId, botName, status, ... }` | Live turn lifecycle (`queued`, `thinking`, `tool_calling`, `streaming`, `done`, `error`, `cancelled`). |
| `permission_request` | `PendingPermission` | Interactive ACP tool permission prompt waiting for user decision. |
| `permission_resolved` | `{ id, runId, threadId, optionId, cancelled }` | Permission prompt resolved (dismiss dialog on all clients). |
| `theme_updated` | `{ theme }` | Global theme changed. |
| `notification_settings_updated` | `NotificationSettings` | Global alert preferences changed. |
| `local_settings_updated` | `{ preset, baseUrl, ..., localLlm }` | Local LLM endpoint updated. |
| `acp_proxy_updated` | `AcpProxyStatus` | Global ACP upstream proxy updated. |
| `auth_settings_updated` | `{ mode }` | Remote auth enforcement mode switched. |
| `auth_tokens_updated` | `{ reason, deviceId }` | Device paired, created, or revoked. |

### Grok Bot Guided Import (`v0.4.1+`)

| Endpoint | Method | Purpose |
| --- | --- | --- |
| `/api/import/grok/prompt?lang=en\|zh` | `GET` | Fetch the bilingual guided export prompt users send to Grok Bot. |
| `/api/import/grok/preview` | `POST` | Parse raw JSON or Markdown Grok Bot output (`{ rawText, filename?, lang? }`), redact secrets, detect name conflicts, and return reviewable bot items (`sandbox: true` by default). |
| `/api/import/grok/commit` | `POST` | Commit selected preview items (`{ items: [...] }`), creating copies or overwriting existing specialists while persisting `instructions`, `memory`, `pausedRoutines`, and auto-creating paused `scheduled_jobs` (`source: "grok_import"`). |

Bot entities also support optional `instructions` (string), `memory` (string), and `pausedRoutines` (`Array<{ title, schedule, description, status: "paused" }>`) fields on `POST /api/bots` and `PATCH /api/bots/:id`.

### Scheduled Jobs & Autonomous Routines (`v0.5.0+`)

| Endpoint | Method | Purpose |
| --- | --- | --- |
| `/api/jobs` | `GET` / `POST` | List scheduled jobs (`?botId=...`) + pending approvals, or create a scheduled job (`daily` / `weekly` / `interval` / `cron`, `missedPolicy`, `notifyPolicy`, `escalateToChief`, `timeoutMs`). |
| `/api/jobs/:id` | `GET` / `PATCH` / `DELETE` | Inspect, update/toggle, or delete a scheduled job. |
| `/api/jobs/:id/run` | `POST` | Trigger immediate manual **Run Now** execution (returns `202` with run record). |
| `/api/jobs/:id/runs` / `/api/job-runs` | `GET` | Fetch idempotent run ledger history (`?limit=30`). |
| `/api/bots/:id/routines/convert` | `POST` | Idempotently convert a bot's Grok-imported `pausedRoutines` into paused `scheduled_jobs`. |
| `/api/jobs/approvals` / `/api/jobs/approvals/:id/resolve` | `GET` / `POST` | List durable SQLite job approvals (`waiting_approval`) and approve or reject (`{ decision: "approve" \| "reject" }`). |

SSE events: `jobs_updated`, `job_run_updated`, `job_approval_updated`.

---

## 7. Quick Example: Native Binary Upload & Send

```bash
# 1. Upload PNG directly as binary
ATT_JSON=$(curl -sS -X POST "https://my-mac.tail1234.ts.net:8790/api/uploads?name=screenshot.png" \
  -H "Authorization: Bearer $AGY_TOKEN" \
  -H "Content-Type: image/png" \
  --data-binary @screenshot.png)

# 2. Send message referencing uploaded attachment
curl -sS -X POST "https://my-mac.tail1234.ts.net:8790/api/threads/chief/messages" \
  -H "Authorization: Bearer $AGY_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"text\":\"Please inspect this screenshot\",\"clientMsgId\":\"ios_12345\",\"attachments\":[$(echo "$ATT_JSON" | jq '.attachment')]}"
```
