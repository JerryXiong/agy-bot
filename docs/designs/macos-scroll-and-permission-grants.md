# Design & Implementation Spec: macOS Thread-Switch Scroll Convergence & Persistent Tool Permission Grants

**Status:** Goldfish-Reviewed & Resolved  
**Date:** 2026-12-08  
**Target Scope:** `clients/apple/` (macOS Native Client), `sidecars/client/` (Node.js Sidecar + Web Console)

---

## 1. Problem Statement

Two UX defects affect the macOS client (`AgyBot.app`) and Sidecar runtime, especially in multi-turn group chats:

1. **Thread-Switch Scroll Stranding (macOS)**: Switching from another bot/thread to a longer thread (e.g., a group chat with ~40 rich Markdown/table messages) frequently leaves the viewport stranded near the top (`y = 0`) instead of pinned to the latest messages at the bottom, forcing manual scrolling.
2. **Repeated Tool Permission Prompts (ACP + Sidecar)**: When a bot invokes external-effect plugin CLIs (`gcalendar`, `gmail`, etc.) via `agy acp --stdio`, ACP emits `session/request_permission` even when the session mode is `auto`. `orchestrator.mjs` unconditionally blocks every invocation behind an interactive approval card, and ACP's per-session approvals do not persist across group/DM restarts, bot switches, or sidecar restarts.

---

## 2. Goals & Non-Goals

### Goals
- **G1 (Deterministic Bottom Landing)**: Switching to any non-empty thread or group, activating an archived session, or loading a thread asynchronously lands reliably at the bottom of the latest message stream, even when `LazyVStack` contains dozens of multi-height Markdown/table bubbles.
- **G2 (User Scroll Sovereignty & No Blank Viewport)**: Never override manual user scrolling (live scroll wheel/trackpad drag) or "Load Older Messages" pagination, and preserve commit `739121d`'s `LazyVStack` overshoot clamping without using `.defaultScrollAnchor(.bottom)`.
- **G3 (Persistent Always-Allow Grants — Option B)**: Allow users to grant persistent "Always Allow" approval for a server-derived safe tool/command signature (e.g., `cmd:gcalendar`, `cmd:gmail`, `mcp:server/tool`, `tool:read_file`) stored in SQLite (`permission_grants`), surviving new sessions, thread switches, and sidecar restarts.
- **G4 (Sidecar-Authoritative Auto-Grant, Immediate Revocation & Sibling Flush)**: Automatically approve matching `session/request_permission` requests in `orchestrator.mjs` using `allow_once` (keeping Sidecar as the sole enforcement authority so revocation takes effect immediately even within a live ACP session), and auto-resolve any other queued `pendingPermissions` matching a newly saved grant.
- **G5 (Auditability, Sync & Revocation)**: Display matched grant previews on approval cards, synchronize grants across `/api/bootstrap`, `/api/sync`, and SSE (`permission_grants_changed`, `permission_auto_granted`), and provide grant listing + single/bulk revocation in both macOS Settings and the Web Console Inspector with 100% `en`/`zh` i18n parity.

### Non-Goals
- **NG1**: Global or per-bot blind `auto_all` bypass mode without explicit user grant (rejected by user in favor of Option B).
- **NG2**: Allowing raw shell interpreters (`bash`, `sh`, `zsh`, `python3`, `node`, `osascript`), destructive/network binaries (`rm`, `sudo`, `mv`, `chmod`, `find`, `cp`, `open`, `curl`, `git`, etc.), arbitrary mutating tools (`write_file`, `edit_file`), or compound shell chains (`&&`, `|`, `;`, `>`, `$...`, backticks) to be saved as persistent Always-Allow grants.
- **NG3**: Adding external npm packages to `sidecars/client/` (strict zero-dependency Node.js `>=22.13` ESM rule).

---

## 3. Target Scope & File Boundary

Exact repository-relative files to create or modify (preserving all existing uncommitted edits in `MarkdownBlockParser.swift`, `ChatPaneView.swift`, `ComposerView.swift`, and `AgyBotCoreTests.swift`):

| Action | Path | Purpose |
|---|---|---|
| Create | `docs/designs/macos-scroll-and-permission-grants.md` | This design & implementation specification |
| Create | `sidecars/client/server/permission-grants.mjs` | Fail-closed shell tokenizer, signature extractor, allow/reject option selectors |
| Modify | `sidecars/client/server/auth.mjs` | Add `'permission_grants'` to `SERVER_CAPABILITIES` |
| Modify | `sidecars/client/server/db.mjs` | `permission_grants` table schema, CRUD + hit-count helpers, and `deleteBot` thread-grant cleanup |
| Modify | `sidecars/client/server/orchestrator.mjs` | Pre-prompt auto-grant check in `invokeLiveEngine`, `grantPreview` serialization, server-side grant persistence, sibling pending permission flush |
| Modify | `sidecars/client/main.mjs` | Extend `POST /api/permissions/:id`; add `GET/DELETE /api/settings/permission-grants` routes + `/api/bootstrap` & `/api/sync` `permissionGrants` payload |
| Modify | `sidecars/client/web/i18n.js` | Add matching `en` / `zh` keys for Always Allow and Auto-Approved Tools |
| Modify | `sidecars/client/web/app.js` | Render Always Allow action on permission dock, Auto-Approved Tools section in Inspector, targeted DOM refresh, `eventNames` & SSE handlers |
| Modify | `sidecars/client/web/styles.css` | Compact styling for Always Allow hint and permission grants list in Inspector |
| Modify | `clients/apple/Sources/AgyBotCore/Models/RuntimeModels.swift` | `PermissionGrantPreview`, `PermissionGrant`, `PermissionGrantsResponse`, `SSEPermissionAutoGrantedPayload`, `BootstrapResponse.permissionGrants`, `SyncResponse.permissionGrants`, `PendingPermission.grantPreview`, `PermissionOption.isAlwaysAllow` |
| Modify | `clients/apple/Sources/AgyBotCore/Networking/SSEClient.swift` | Decode `permission_grants_changed` and `permission_auto_granted` SSE events |
| Modify | `clients/apple/Sources/AgyBotCore/Networking/AgyBotAPIClient.swift` | `resolvePermission(..., remember:scope:)`, `fetchPermissionGrants()`, `deletePermissionGrant(id:)`, `clearPermissionGrants()` |
| Modify | `clients/apple/Sources/AgyBotCore/State/AppStore.swift` | `permissionGrants` state, bootstrap/sync hydration, connect/remove reset, SSE updates, graceful 404 handling, and revocation actions |
| Modify | `clients/apple/Sources/AgyBotCore/Localization/L10n.swift` | Matching `en` / `zh` localization keys |
| Modify | `clients/apple/Sources/AgyBotMac/Views/ChatPaneView.swift` | `ThreadMessageStreamView` isolated by composite identity, top scroll introspector, Swift-6-safe `willStartLiveScrollNotification` abort, bounded convergence, Always Allow card UI |
| Modify | `clients/apple/Sources/AgyBotMac/Views/SettingsView.swift` | Auto-Approved Tools management section in `generalTab` |
| Modify | `sidecars/client/test/unit.server.test.mjs` | Unit tests for shell tokenizer, signature extraction, disallow list, `pickAllowOption`, DB grant CRUD/scoping |
| Modify | `sidecars/client/test/integration.test.mjs` | End-to-end ACP permission prompt -> Always Allow -> auto-grant -> sibling flush -> revoke -> `/api/sync` & `/api/bootstrap` cycle |
| Modify | `sidecars/client/test/unit.web.test.mjs` | Web Console i18n parity & grant UI/API/SSE wiring checks |
| Modify | `clients/apple/Tests/AgyBotCoreTests/AgyBotCoreTests.swift` | Codable, SSE, AppStore grant state, and `L10n` parity tests |

---

## 4. Feature 1: macOS Thread-Switch Scroll Convergence

### 4.1 Root Cause Analysis
1. **Unisolated `ScrollPositionTracker` and `ScrollViewReader` (`ChatPaneView.swift:14, 493-567`)**: `.id(entity.id)` is attached to `ScrollView` *inside* `ScrollViewReader`, while `@State private var scrollTracker = ScrollPositionTracker()` is owned by `ChatPaneView` (which is reused across thread selections in `MainSplitView.swift:15`). Switching threads reuses stale `scrollView` / `anchorView` weak refs and fails to reset `ScrollViewProxy`.
2. **Tail-Only Introspection Fails on Long Threads (`ChatPaneView.swift:559-562`)**: `ScrollBottomTrackerView` sits at `"bottom_anchor"` at the bottom of `LazyVStack`. For threads with tall Markdown/table bubbles, SwiftUI initializes `ScrollView` at `y = 0`; `"bottom_anchor"` is off-screen and unmaterialized, so `scrollTracker.scrollView` stays `nil` or points to the previous thread's view.
3. **Single-Shot Initial Scroll vs. Asynchronous `LazyVStack` Height Settlement**: `.onAppear` calls `proxy.scrollTo("bottom_anchor", anchor: .bottom)` at `t = 0` and one `DispatchQueue.main.async` tick, while `+60ms` only runs `clampToAnchorIfOvershot(proxy:)` (which is a no-op when stranded at `y = 0`). As `LazyVStack` materializes real bubble heights asynchronously over the first 100-350ms, the bottom coordinate shifts downward and the viewport remains stranded near the top.
4. **Async Message Hydration & Intra-Thread Session Switches**: When `selectThread(_:)` triggers `loadLatestThreadMessages(_:)` asynchronously, `onAppear` sees `messages.isEmpty` and exits early. When messages arrive, `.onChange(of: messages.last?.id)` checks `isUserSent || scrollTracker.isNearBottom(threshold: 320)`; in groups the final message is typically from a bot (`isUser == false`), so `shouldStick` evaluates to `false`. Likewise, `activateSession(_:for:)` or `startNewSession(for:)` replaces `messagesByThread[entity.id]` without changing `entity.id`.

### 4.2 Architecture & Exact Behavior (`ChatPaneView.swift`)
1. **Per-Thread & Per-Session View Isolation**:
   - Remove `@State private var scrollTracker` from `ChatPaneView` (`ChatPaneView.swift:14`).
   - Extract `messageStream` into `private struct ThreadMessageStreamView: View` with stored properties `@Bindable var store: AppStore`, `let entity: Entity`, `@Environment(\.colorScheme) private var colorScheme`, `@State private var scrollTracker = ScrollPositionTracker()`, and `@State private var needsInitialBottomPin = true`.
   - Instantiate inside `ChatPaneView.body` with a composite identity covering thread switch and session switch:
     ```swift
     ThreadMessageStreamView(store: store, entity: entity)
         .id("\(entity.id)::\(entity.agyConversationId ?? "")")
     ```
   - Also, inside `ThreadMessageStreamView`, add `.onChange(of: messages.isEmpty) { wasEmpty, isEmpty in if wasEmpty && !isEmpty { needsInitialBottomPin = true } }` so if a thread was cleared to empty and later receives a reply, or loads async after starting empty, `needsInitialBottomPin` cleanly arms once.
2. **Top-of-Stream `NSScrollView` Binding**:
   - Place `ScrollViewTopIntrospectorView(tracker: scrollTracker)` (`frame(height: 0)`) as the first element inside `LazyVStack`. Define `ScrollViewTopIntrospectorView: NSViewRepresentable` with an `IntrospectorNSView: NSView` that calls `if let sv = enclosingScrollView { tracker?.attachScrollView(sv) }` in `viewDidMoveToSuperview()`, `viewDidMoveToWindow()`, and `updateNSView(_:context:)`.
   - Update `ScrollBottomTrackerView` (`ChatPaneView.swift:724-737`) to call `tracker.attachScrollView(sv)` instead of assigning `tracker.scrollView = sv` directly, ensuring `willStartLiveScrollNotification` is always registered regardless of which representable binds first.
3. **Swift-6-Safe `ScrollPositionTracker` & User Scroll Sovereignty**:
   - On `@MainActor private final class ScrollPositionTracker`:
     - `weak var scrollView: NSScrollView?`
     - `weak var anchorView: NSView?`
     - `private(set) var userHasScrolledManually: Bool = false`
     - `private var initialPinTask: Task<Void, Never>?`
     - `private var pendingScrollTask: Task<Void, Never>?`
     - `nonisolated(unsafe) private var liveScrollObserver: (any NSObjectProtocol)?`
   - `func attachScrollView(_ sv: NSScrollView)`:
     - If `scrollView === sv && liveScrollObserver != nil`, return.
     - Remove prior `liveScrollObserver` via `NotificationCenter.default.removeObserver(obs)`.
     - Set `scrollView = sv`.
     - Register `liveScrollObserver = NotificationCenter.default.addObserver(forName: NSScrollView.willStartLiveScrollNotification, object: sv, queue: .main) { [weak self] _ in MainActor.assumeIsolated { self?.markUserScrolledManually() } }`. (`queue: .main` guarantees synchronous main-thread delivery with zero `Task` hop.)
   - `func markUserScrolledManually()`:
     - `userHasScrolledManually = true`
     - `initialPinTask?.cancel(); initialPinTask = nil`
     - `pendingScrollTask?.cancel(); pendingScrollTask = nil`
   - `func detach()`:
     - `initialPinTask?.cancel(); initialPinTask = nil`
     - `pendingScrollTask?.cancel(); pendingScrollTask = nil`
     - Remove and clear `liveScrollObserver`.
   - `deinit` (nonisolated in Swift 6 on macOS 14):
     - Only remove `liveScrollObserver` if non-nil (`if let obs = liveScrollObserver { NotificationCenter.default.removeObserver(obs) }`). Never touch actor-isolated `Task` properties in `deinit`.
4. **One-Shot Initial Pin Trigger & Bounded Convergence Loop**:
   - Define `private func triggerInitialPin(proxy: ScrollViewProxy)` on `ThreadMessageStreamView`:
     ```swift
     private func triggerInitialPin(proxy: ScrollViewProxy) {
         guard needsInitialBottomPin, !scrollTracker.userHasScrolledManually else { return }
         needsInitialBottomPin = false
         scrollTracker.startInitialBottomPin(proxy: proxy)
     }
     ```
   - Call `triggerInitialPin(proxy: proxy)` from:
     - `.onAppear`: `if !messages.isEmpty || hasActiveRun { triggerInitialPin(proxy: proxy) }`
     - `.onChange(of: messages.last?.id)`: if `needsInitialBottomPin && !messages.isEmpty`, call `triggerInitialPin(proxy: proxy)` and return. Otherwise (post-initial steady state): `let isUserSent = messages.last?.isUser == true`; `let shouldStick = isUserSent || (!scrollTracker.userHasScrolledManually && scrollTracker.isNearBottom(threshold: 320))`; if `isUserSent`, reset `scrollTracker.clearManualScrollForUserSend()`; if `shouldStick`, call `scrollTracker.scrollToBottom(proxy: proxy)`; else if `!scrollTracker.userHasScrolledManually`, schedule `clampToAnchorIfOvershot(proxy: proxy)` via cancellable `pendingScrollTask`.
     - `.onChange(of: activeRunId)`: if `needsInitialBottomPin && newId != nil`, call `triggerInitialPin(proxy: proxy)` and return. Otherwise preserve existing `oldId == nil, newId != nil` (only if `!scrollTracker.userHasScrolledManually && scrollTracker.isNearBottom(threshold: 240)`) and `oldId != nil, newId == nil` (`clampToAnchorIfOvershot` / `scrollToBottom` when `wasNear`).
     - `LiveRunStreamSection.onStreamingGrew`: only call `scrollTracker.scrollToBottom(proxy: proxy)` if `!scrollTracker.isInitialPinActive && !scrollTracker.userHasScrolledManually && scrollTracker.isNearBottom(threshold: 320)`.
     - `.onDisappear`: call `scrollTracker.detach()`.
   - Inside `ScrollPositionTracker.startInitialBottomPin(proxy:)`:
     - Cancel any prior `initialPinTask` and `pendingScrollTask`.
     - Set `isInitialPinActive = true` (`defer { isInitialPinActive = false }` inside the task).
     - Execute up to 6 passes with cumulative sleep delays `[0ms, 16ms, 40ms, 80ms, 120ms, 160ms]` (total ~416ms):
       1. Guard `!Task.isCancelled && !userHasScrolledManually`.
       2. Check if `anchorView` is mounted and descendant of `docView` (`docView.isFlipped == true`).
       3. **If `anchorView` is NOT yet mounted**: call `proxy.scrollTo("bottom_anchor", anchor: .bottom)` to materialize the tail of `LazyVStack` and `continue` to next pass. (Never call `proxy.scrollTo` once `anchorView` IS mounted, avoiding SwiftUI deferred phantom overshoot!)
       4. **Once `anchorView` IS mounted**: run `docView.layoutSubtreeIfNeeded()`, compute `anchorRect = av.convert(av.bounds, to: docView)`, `realMaxY = min(docView.bounds.maxY, anchorRect.maxY + bottomPadding)`, `visHeight = scrollView.contentView.bounds.height`, `targetY = max(docView.bounds.minY, realMaxY - visHeight)`.
       5. If `abs(scrollView.documentVisibleRect.minY - targetY) > 2`, call `scrollView.contentView.scroll(to: NSPoint(x: 0, y: targetY))` + `scrollView.reflectScrolledClipView(scrollView.contentView)`.
       6. Track `prevRealMaxY`: only increment `settledCount` when `passIndex >= 2` AND `let prev = prevRealMaxY`, `abs(realMaxY - prev) < 1`, AND `abs(scrollView.documentVisibleRect.minY - targetY) <= 2` (ensuring at least 3 passes / >=56ms elapsed so async SwiftUI Markdown layout settles before early exit). Break when `settledCount >= 2`. Update `prevRealMaxY = realMaxY`.
   - Also update `scrollToBottom(proxy:)` to use cancellable `pendingScrollTask` (replacing uncancelled `DispatchQueue.main.asyncAfter` timers) and abort immediately if `userHasScrolledManually` becomes true.
5. **Pagination ("Load Older Messages") Safety**:
   - Clicking "Load Older Messages" sets `needsInitialBottomPin = false` and calls `scrollTracker.markUserScrolledManually()`, then awaits `store.loadOlderMessages(for: entity.id)` and calls `proxy.scrollTo(anchorId, anchor: .top)`.

---

## 5. Feature 2: Persistent Always-Allow Tool/Command Permission Grants (Option B)

### 5.1 Signature Extraction & Security Model (`sidecars/client/server/permission-grants.mjs`)
All signature computation happens strictly on the Sidecar server from `toolCall` metadata; client requests NEVER supply or override the signature string.

#### `extractPermissionSignature(toolCall)`
Returns:
```js
{
  grantable: boolean,
  signature: string,       // e.g. "cmd:gcalendar", "cmd:gh:pr", "cmd_path:/opt/homebrew/bin/gcalendar", "mcp:gcal/create", "tool:read_file"
  matchKind: 'cmd' | 'mcp' | 'tool' | 'none',
  toolName: string,
  displayLabel: string,
  sampleDetail: string,    // Truncated <= 220 chars
  reason?: string
}
```

**Fail-Closed Deterministic Resolution Rules**:
1. Normalize inputs:
   - `rawName = String(toolCall?.name || '').trim()`
   - `lowerName = rawName.toLowerCase()`
   - `rawKind = String(toolCall?.kind || '').trim().toLowerCase()`
   - `rawInput = (toolCall?.rawInput && typeof toolCall.rawInput === 'object') ? toolCall.rawInput : (toolCall?.args && typeof toolCall.args === 'object' ? toolCall.args : null)`
2. **Command / Shell Execution Detection** (strictly catches ALL shell-like tools):
   - Applies if `lowerName === 'run_command'` OR `lowerName.includes('command')` OR `lowerName.includes('shell')` OR `lowerName.includes('exec')` OR `lowerName === 'bash'` OR `lowerName === 'terminal'` OR `rawKind === 'execute'` OR `rawInput?.CommandLine !== undefined` OR `rawInput?.commandLine !== undefined` OR `rawInput?.command !== undefined` OR `rawInput?.cmd !== undefined` OR `rawInput?.script !== undefined` OR `Array.isArray(rawInput?.argv)`.
   - Read `cmdLine = String(rawInput?.CommandLine ?? rawInput?.commandLine ?? rawInput?.command ?? rawInput?.cmd ?? '').trim()`.
   - If `rawInput?.script !== undefined` or `Array.isArray(rawInput?.argv)` without `cmdLine`, or if `!cmdLine`: return non-grantable (`empty_or_unsupported_command`).
   - Reject any ASCII control character (`[\x00-\x1f\x7f]`) anywhere in `cmdLine` (`control_chars_in_command`).
   - Run **Fail-Closed Quote-Aware Tokenizer (`tokenizeSimpleCommand(cmdLine)`)** returning `Array<{ value: string, wasQuoted: boolean }>` or `{ error }`:
     - Outside quotes:
       - Immediately reject (`compound_or_unsafe_shell`) on `;`, `&`, `|`, `>`, `<`, `` ` ``, `(`, `)`, `$`, `{`, `}`, `*`, `?`, `[`, `]`, `~`, `!` — **even if preceded by `\`** (fail-closed!).
       - Allow `\` only to escape whitespace or `'`/`"`/`\`.
     - Inside double quotes (`"..."`):
       - Reject unescaped `` ` `` or `$` (covers `$VAR`, `$(...)`, `${...}` — `command_or_var_expansion`).
       - Allow `\\`, `\"` as escapes.
     - Inside single quotes (`'...'`):
       - Literal until closing `'`.
     - At EOF: if `inSingleQuote`, `inDoubleQuote`, or trailing `\`, reject (`unclosed_quote`).
   - Strip leading env-assignment tokens ONLY when `!token.wasQuoted && /^[A-Za-z_][A-Za-z0-9_]*=.*$/.test(token.value)`:
     - Check `key = token.value.slice(0, token.value.indexOf('='))`.
     - Allow ONLY `SAFE_ENV_ASSIGNMENT_KEY_RE = /^(AGY_[A-Z0-9_]+|LANG|LC_[A-Z0-9_]+|TZ|NO_COLOR|CLICOLOR|TERM)$/`. Any other env assignment (e.g. `PATH=`, `IFS=`, `ENV=`, `BASH_ENV=`, `LD_*=`, `DYLD_*=`, `NODE_OPTIONS=`, `PYTHONPATH=`, `PYTHONSTARTUP=`, `PERL5OPT=`, `RUBYOPT=`, `HOME=`, `XDG_CONFIG_HOME=`, `HTTP_PROXY=`, `HTTPS_PROXY=`) rejects immediately (`unsafe_env_override`).
   - Let `execTokenObj = tokens[idx]`. Require `!execTokenObj` missing AND `!execTokenObj.wasQuoted` (`quoted_executable_rejected`) and `execToken = execTokenObj.value`.
   - Reject if `execToken` contains `\` (`invalid_path_separator`), trailing `/` (`invalid_executable_path`), or does not match `/^[A-Za-z0-9._/@:+-]+$/` (`unsafe_executable_token`).
   - Compute `baseName = path.posix.basename(execToken).toLowerCase()`.
   - **Disallowed Generic/Dangerous Executable Set (`DISALLOWED_CMD_BASENAMES`)**:
     `sh`, `bash`, `zsh`, `fish`, `dash`, `ksh`, `csh`, `tcsh`, `ash`, `env`, `sudo`, `su`, `doas`, `eval`, `exec`, `xargs`, `nohup`, `timeout`, `command`, `builtin`, `python`, `python2`, `python3`, `node`, `nodejs`, `deno`, `bun`, `ruby`, `perl`, `php`, `osascript`, `swift`, `awk`, `gawk`, `sed`, `rm`, `rmdir`, `unlink`, `mv`, `cp`, `ln`, `install`, `dd`, `mkfs`, `chmod`, `chown`, `chgrp`, `kill`, `killall`, `pkill`, `find`, `open`, `security`, `curl`, `wget`, `nc`, `ncat`, `socat`, `ssh`, `scp`, `sftp`, `rsync`, `git`, `docker`, `podman`, `kubectl`, `helm`, `terraform`, `pulumi`, `npx`, `uv`, `pip`, `pip3`, `make`, `tsx`, `expect`, `tclsh`, `lua`, `tmux`, `nice`, `time`, `caffeinate`, `tar`, `unzip`, `launchctl`, `defaults`, `diskutil`, `sqlite3`, `agy`.
     If `DISALLOWED_CMD_BASENAMES.has(baseName)` -> return non-grantable (`disallowed_generic_or_dangerous_cmd`).
   - **Path & Multi-Purpose Subcommand Scoping**:
     - If `execToken.includes('/')`:
       - Reject unless `execToken.startsWith('/')` (`relative_path_command`).
       - Normalize via `const normPath = path.posix.normalize(execToken)`. Reject if `normPath === '/'` or `normPath.endsWith('/')`.
       - Base signature prefix: `cmd_path:${normPath}`, base displayLabel: `normPath`.
     - Else (bare CLI name):
       - Base signature prefix: `cmd:${execToken}`, base displayLabel: `execToken`.
     - **Multi-Purpose CLI Subcommand Scoping**: For `SUBCOMMAND_SCOPED_CLIS = new Set(['gh', 'gcloud', 'firebase'])`:
       - Extract first non-flag argument token after `execToken` (skipping leading flags? Better: require `tokens[idx + 1]` to be a bare alphanumeric subcommand matching `/^[a-z0-9][a-z0-9_-]*$/i` and not starting with `-`; if absent or starts with `-`, reject as `missing_subcommand`).
       - Signature becomes `${baseSig}:${subcmd.toLowerCase()}`, `displayLabel = "${baseLabel} ${subcmd.toLowerCase()}"` (so `gh pr` never authorizes `gh repo delete`).
       - Dedicated single-purpose plugin CLIs (`gcalendar`, `gmail`, `gdocs`, `gsheets`, `gslides`, `gdrive`, `apple-schedule`, etc.) use `cmd:<cli>` directly so calendar/gmail reads and writes don't require repetitive per-subcommand prompts.
   - Return `{ grantable: true, signature, matchKind: 'cmd', toolName: rawName || 'run_command', displayLabel, sampleDetail: cmdLine.slice(0, 220) }`.
3. **MCP Tool Detection**:
   - If `lowerName === 'call_mcp_tool'` and `rawInput?.ServerName` and `rawInput?.ToolName`:
     - `server = String(rawInput.ServerName).trim()`, `tool = String(rawInput.ToolName).trim()`.
     - Reject if either is empty, contains whitespace, or contains control chars.
     - `signature = "mcp:" + server + "/" + tool`, `displayLabel = server + "/" + tool`, `matchKind = 'mcp'`.
4. **Read-Only Safe Tool Allowlist (Fail-Closed — NO arbitrary `tool:<rawName>` fallback)**:
   - Only grant direct named tools when `lowerName` is in `SAFE_READONLY_TOOL_NAMES = new Set(['read_file', 'view_file', 'list_dir', 'find_by_name', 'grep_search', 'search_web', 'web_search'])` AND `rawKind` is not `'edit'`, `'write'`, `'delete'`, or `'execute'`.
   - Mutating tools (`write_file`, `edit_file`, `write_to_file`, `replace_file_content`, `delete_file`, etc.) and unrecognized tool names NEVER match Step 4 and return `grantable: false`.
   - `signature = "tool:" + lowerName`, `displayLabel = rawName`, `matchKind = 'tool'`.

#### Option Selection Helpers
- `isRejectOption(options, optionId)`:
  - Finds option matching `optionId` in `options`. Checks `String(opt?.kind || '') + ' ' + String(opt?.optionId || optionId || '')` against `/reject|deny|cancel/i`.
- `isAlwaysAllowOption(options, optionId)`:
  - Finds option matching `optionId` in `options`. Returns `true` if `!isRejectOption(options, optionId)` and `/allow_always/i.test(String(opt?.kind || '') + ' ' + String(opt?.optionId || optionId || ''))`.
- `pickAllowOption(options)` (**Single Deterministic Contract — Sidecar Authoritative**):
  - If `!Array.isArray(options) || options.length === 0`: return `{ optionId: 'allow_once', kind: 'allow_once' }`.
  - Filter `valid = options.filter((o) => o && o.optionId && !isRejectOption([o], o.optionId))`.
  - Precedence (preferring `allow_once` over `allow_always` so ACP never caches an unrevocable internal session grant!):
    1. `kind === 'allow_once'` or `/allow_once/i.test(optionId)`
    2. Any other valid option whose `kind` or `optionId` matches `/allow/i` AND is NOT `allow_always`
    3. `kind === 'allow_always'` or `/allow_always/i.test(optionId)` (fallback only if ACP sent no `allow_once`)
  - If `valid` has no match, return `null` (fail-closed).
- `pickOnceEquivalentOption(options, selectedOptionId)`:
  - When the user clicks an `allow_always` button on the UI while persisting a Sidecar grant, returns `pickAllowOption(options)?.optionId || selectedOptionId` so `agy acp` receives `allow_once` if available, keeping immediate revocation working even within the active ACP session.

### 5.2 SQLite Schema & API (`sidecars/client/server/db.mjs`)
Inside `createDatabase(dataDir = resolveDataDir())`:
```sql
CREATE TABLE IF NOT EXISTS permission_grants (
  id TEXT PRIMARY KEY,
  signature TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'global',
  scope_id TEXT NOT NULL DEFAULT '',
  tool_name TEXT NOT NULL DEFAULT '',
  display_label TEXT NOT NULL DEFAULT '',
  match_kind TEXT NOT NULL DEFAULT 'cmd',
  sample_detail TEXT NOT NULL DEFAULT '',
  hit_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  UNIQUE(signature, scope, scope_id)
);
```
*(No redundant `idx_permission_grants_sig` needed because `UNIQUE(signature, scope, scope_id)` already creates an implicit unique index.)*

DB methods exported on `createDatabase`'s return object:
- `listPermissionGrants()`: ordered by `COALESCE(last_used_at, created_at) DESC, created_at DESC`.
- `getPermissionGrant(id)`: fetches single grant row by `id` (returns `null` if missing).
- `findMatchingPermissionGrant(signature, threadId = '')`:
  - `const tid = String(threadId || '').trim();`
  - If `tid` is non-empty: query `WHERE signature = ? AND ((scope = 'thread' AND scope_id = ?) OR (scope = 'global' AND scope_id = '')) ORDER BY CASE WHEN scope = 'thread' THEN 0 ELSE 1 END LIMIT 1`.
  - If `tid` is empty: query `WHERE signature = ? AND scope = 'global' AND scope_id = '' LIMIT 1`.
- `upsertPermissionGrant({ signature, scope = 'global', scopeId = '', toolName = '', displayLabel = '', matchKind = 'cmd', sampleDetail = '' })`:
  - `id = "grant_" + crypto.randomUUID()`, `now = new Date().toISOString()`, `hit_count = 0`.
  - `INSERT ... ON CONFLICT(signature, scope, scope_id) DO UPDATE SET tool_name = excluded.tool_name, display_label = excluded.display_label, match_kind = excluded.match_kind, sample_detail = excluded.sample_detail`.
  - Re-select by `(signature, scope, scope_id)` (never by newly generated `id`, because SQLite `ON CONFLICT DO UPDATE` preserves the existing row's `id`).
- `touchPermissionGrantHit(id)`: `UPDATE permission_grants SET hit_count = hit_count + 1, last_used_at = ? WHERE id = ?`.
- `deletePermissionGrant(id)`: returns `Number(info?.changes || 0) > 0`.
- `clearPermissionGrants()`: deletes all rows, returns `Number(info?.changes || 0)`.
- `deleteBot(id)`: also executes `DELETE FROM permission_grants WHERE scope = 'thread' AND scope_id = ?`.

### 5.3 Orchestrator Integration (`sidecars/client/server/orchestrator.mjs`)
1. **Pre-Prompt Auto-Grant Check inside `invokeLiveEngine` (`orchestrator.mjs:870`)**:
   - `const threadId = String(run?.threadId || '').trim() || (String(bot.id).includes('::') ? String(bot.id).split('::')[0] : bot.id);`
   - Call `sig = extractPermissionSignature(toolCall)`.
   - If `sig.grantable`:
     - `grant = db.findMatchingPermissionGrant(sig.signature, threadId)`.
     - If `grant` exists and `picked = pickAllowOption(options)` returns `{ optionId }`:
       - `db.touchPermissionGrantHit(grant.id)`.
       - `const updatedGrant = db.getPermissionGrant(grant.id) || grant`.
       - `sseHub.broadcast('permission_auto_granted', { runId: run?.runId || null, threadId, botId: bot.id, botName: bot.name, grantId: grant.id, signature: grant.signature, displayLabel: grant.displayLabel, optionId: picked.optionId, hitCount: updatedGrant.hitCount, lastUsedAt: updatedGrant.lastUsedAt })`.
       - Return `{ optionId: picked.optionId }`.
   - Otherwise fall through to `requestInteractivePermission({ run, bot, toolCall, options, signal: permSignal || signal })`.
2. **Grant Preview on Pending Permission Entries**:
   - In `requestInteractivePermission`, compute `sig = extractPermissionSignature(toolCall)` and store `grantPreview: sig.grantable ? { signature: sig.signature, displayLabel: sig.displayLabel, matchKind: sig.matchKind } : null` on `entry` and in `serializePermission(entry)`.
3. **Validation, Persistence & Sibling Flush in `resolvePermission(permId, { optionId = null, cancelled = false, remember = false, scope = 'global' } = {})`**:
   - Look up `entry = pendingPermissions.get(permId)`; return `{ ok: false, id: permId }` if missing.
   - If `!cancelled && Array.isArray(entry.options) && entry.options.length > 0 && optionId`: verify `entry.options.some((o) => o.optionId === String(optionId))` (if invalid `optionId`, return `{ ok: false, invalidOption: true, id: permId }` so HTTP returns `400`).
   - Compute `shouldPersist = !cancelled && Boolean(optionId) && !isRejectOption(entry.options, optionId) && (Boolean(remember) || isAlwaysAllowOption(entry.options, optionId))`.
   - Compute `acpOptionId = shouldPersist ? pickOnceEquivalentOption(entry.options, optionId) : optionId`.
   - Call `entry.finish(cancelled || !acpOptionId ? { cancelled: true } : { optionId: String(acpOptionId) })`.
   - If `shouldPersist`:
     - Recompute `sig = extractPermissionSignature(entry.toolCall)` on server.
     - If `sig.grantable`:
       - `cleanScope = scope === 'thread' && entry.threadId ? 'thread' : 'global'`.
       - `cleanScopeId = cleanScope === 'thread' ? entry.threadId : ''`.
       - `savedGrant = db.upsertPermissionGrant(...)`.
       - **Sibling Pending Permission Flush**: iterate over `Array.from(pendingPermissions.values())`: if `other.grantPreview?.signature === savedGrant.signature` and `(cleanScope === 'global' || other.threadId === cleanScopeId)`:
         - `picked = pickAllowOption(other.options)`.
         - If `picked?.optionId`:
           - `db.touchPermissionGrantHit(savedGrant.id)`.
           - `const latest = db.getPermissionGrant(savedGrant.id) || savedGrant`.
           - `sseHub.broadcast('permission_auto_granted', { runId: other.runId || null, threadId: other.threadId, botId: other.botId, botName: other.botName, grantId: latest.id, signature: latest.signature, displayLabel: latest.displayLabel, optionId: picked.optionId, hitCount: latest.hitCount, lastUsedAt: latest.lastUsedAt })`.
           - `other.finish({ optionId: picked.optionId })`.
       - Re-read `savedGrant = db.getPermissionGrant(savedGrant.id) || savedGrant` so returned `grant` reflects sibling flush `hitCount`.
       - Broadcast `sseHub.broadcast('permission_grants_changed', { grants: db.listPermissionGrants() })`.
   - Return `{ ok: true, id: permId, ...(savedGrant ? { grant: savedGrant } : {}) }`.

### 5.4 HTTP Endpoints & Sync (`sidecars/client/main.mjs` & `auth.mjs`)
- Add `'permission_grants'` to `SERVER_CAPABILITIES` in `sidecars/client/server/auth.mjs`.
- `GET /api/bootstrap`: include `permissionGrants: db.listPermissionGrants()`.
- `GET /api/sync`: include `permissionGrants: db.listPermissionGrants()`.
- `POST /api/permissions/:id`: pass `{ optionId: body.optionId, cancelled: Boolean(body.cancelled), remember: Boolean(body.remember), scope: body.scope === 'thread' ? 'thread' : 'global' }` to `orchestrator.resolvePermission`. If `result.invalidOption`, return `400 { error: 'Invalid permission optionId' }`; if `!result.ok`, return `404`; else return `200 result`.
- `GET /api/settings/permission-grants`: returns `200 { grants: db.listPermissionGrants() }`.
- `DELETE /api/settings/permission-grants/:id`: returns `404 { error: 'Permission grant not found' }` if missing; otherwise broadcasts `permission_grants_changed` (`{ grants: db.listPermissionGrants() }`) and returns `200 { ok: true, id }`.
- `DELETE /api/settings/permission-grants`: clears all grants, broadcasts `permission_grants_changed` (`{ grants: [] }`), returns `200 { ok: true, deleted }`.

### 5.5 macOS Native Client (`clients/apple/`)
- **`RuntimeModels.swift`**:
  - `PermissionGrantPreview: Codable, Sendable, Equatable, Hashable`: `{ signature: String, displayLabel: String, matchKind: String }`.
  - Add `public var grantPreview: PermissionGrantPreview?` to `PendingPermission` AND update `PendingPermission.init(..., grantPreview: PermissionGrantPreview? = nil)`.
  - Add `isAlwaysAllow: Bool` computed property on `PermissionOption` checking `((kind ?? "") + " " + optionId).lowercased().contains("allow_always") && !isDestructiveOrReject`, and update `PermissionOption.isDestructiveOrReject` to inspect `(kind ?? "") + " " + optionId` consistently.
  - `PermissionGrant: Codable, Sendable, Equatable, Identifiable, Hashable`: `{ id: String, signature: String, scope: String, scopeId: String, toolName: String, displayLabel: String, matchKind: String, sampleDetail: String, hitCount: Int, createdAt: String, lastUsedAt: String? }`.
  - `PermissionGrantsResponse: Codable, Sendable, Equatable`: `{ grants: [PermissionGrant] }`.
  - `SSEPermissionAutoGrantedPayload: Codable, Sendable, Equatable`: `{ runId: String?, threadId: String?, botId: String?, botName: String?, grantId: String?, signature: String?, displayLabel: String?, optionId: String?, hitCount: Int?, lastUsedAt: String? }`.
  - Update `BootstrapResponse` (`RuntimeModels.swift:765`) AND `SyncResponse` (`RuntimeModels.swift:854`): add `public var permissionGrants: [PermissionGrant]?` to properties, `init(...)`, `CodingKeys`, and `init(from decoder:)`.
- **`SSEClient.swift`**:
  - Add `case permissionGrantsChanged([PermissionGrant])` and `case permissionAutoGranted(SSEPermissionAutoGrantedPayload)`.
  - Decode `"permission_grants_changed"` (`PermissionGrantsResponse`) and `"permission_auto_granted"` (`SSEPermissionAutoGrantedPayload`).
- **`AgyBotAPIClient.swift`**:
  - Update `resolvePermission(id: String, optionId: String?, cancelled: Bool, remember: Bool = false, scope: String = "global")`.
  - Add `fetchPermissionGrants() async throws -> [PermissionGrant]`, `deletePermissionGrant(id: String) async throws`, `clearPermissionGrants() async throws`.
- **`AppStore.swift`**:
  - Add `public var permissionGrants: [PermissionGrant] = []` and `public var permissionGrantsSupported: Bool = true`.
  - Reset `permissionGrants = []` and `permissionGrantsSupported = true` in `connect(to:)` and `removeProfile(_:)`.
  - In `applyBootstrap(_:)`: `permissionGrants = boot.permissionGrants ?? []`.
  - In `applySyncDelta(_:)`: if `let grants = delta.permissionGrants { permissionGrants = grants }`.
  - In `handleSSEEvent`:
    - `.permissionGrantsChanged(let grants)`: `permissionGrants = grants`.
    - `.permissionAutoGranted(let payload)`: quietly update matching `permissionGrants[idx].hitCount` & `lastUsedAt` in memory (no toast spam!).
  - Update `resolvePermission(id:optionId:cancelled:remember:scope:)` keeping `remember: Bool = false, scope: String = "global"` defaults.
  - Add `refreshPermissionGrants()`: if 404 (`APIError` status 404), set `permissionGrantsSupported = false; permissionGrants = []` silently instead of showing an error toast; otherwise update `permissionGrants` (`permissionGrantsSupported = true`).
  - Add `deletePermissionGrant(id:)` (optimistic remove + `showToast(t(.permGrantRevokedToast))` on success, `refreshPermissionGrants()` + error toast on failure) and `clearPermissionGrants()` (`showToast(t(.permGrantsClearedToast))` on success, error toast on failure).
- **`L10n.swift`** (exact `L10nKey` enum additions, 100% `en` / `zh` parity):
  - `.permissionAlwaysAllow`: `en`: `"Always Allow {tool}"`, `zh`: `"始终允许 {tool}"`
  - `.permissionWillRemember`: `en`: `"Will remember: {tool}"`, `zh`: `"将记住授权：{tool}"`
  - `.settingsAutoGrants`: `en`: `"Auto-Approved Tools"`, `zh`: `"自动授权工具"`
  - `.permGrantsEmpty`: `en`: `"No tools have been set to Always Allow yet."`, `zh`: `"暂未设置始终允许的工具。"`
  - `.permGrantsUnsupported`: `en`: `"Connected Sidecar version does not support persistent tool grants."`, `zh`: `"当前连接的 Sidecar 版本暂不支持持久化工具授权。"`
  - `.permGrantsClearAll`: `en`: `"Clear All Grants"`, `zh`: `"清空全部授权"`
  - `.permGrantRevoke`: `en`: `"Revoke"`, `zh`: `"撤销"`
  - `.permGrantHits`: `en`: `"{n} auto-approved"`, `zh`: `"已自动放行 {n} 次"`
  - `.permGrantScopeGlobal`: `en`: `"Global"`, `zh`: `"全局"`
  - `.permGrantScopeThread`: `en`: `"Thread"`, `zh`: `"当前会话"`
  - `.permGrantRevokedToast`: `en`: `"Tool auto-grant revoked"`, `zh`: `"已撤销工具自动授权"`
  - `.permGrantsClearedToast`: `en`: `"All tool auto-grants cleared"`, `zh`: `"已清空所有工具自动授权"`
- **`ChatPaneView.swift` (`PermissionCardView`)**:
  - When `perm.grantPreview` is non-nil:
    - `hasExplicitAlwaysOpt = perm.options.contains { $0.isAlwaysAllow }`.
    - `bestAllowOptionId = perm.options.first(where: { ($0.kind ?? $0.optionId).lowercased().contains("allow_once") && !$0.isDestructiveOrReject })?.optionId ?? perm.options.first(where: { !$0.isDestructiveOrReject })?.optionId ?? "allow_once"`.
    - For standard option buttons: pass `remember: opt.isAlwaysAllow`.
    - If `hasExplicitAlwaysOpt`: render caption `store.t(.permissionWillRemember, vars: ["tool": preview.displayLabel])`.
    - If `!hasExplicitAlwaysOpt`: render extra `.borderedProminent` (or tinted `.bordered`) button `store.t(.permissionAlwaysAllow, vars: ["tool": preview.displayLabel])` calling `store.resolvePermission(id: perm.id, optionId: bestAllowOptionId, cancelled: false, remember: true, scope: "global")`.
- **`SettingsView.swift` (`generalTab`)**:
  - Add `Section(store.t(.settingsAutoGrants))` rendered cleanly in `generalTab`:
    - If `store.currentAPIClient() == nil`: show `store.t(.modelsOfflineHint)`.
    - Else if `!store.permissionGrantsSupported`: show `store.t(.permGrantsUnsupported)`.
    - Else if `store.permissionGrants.isEmpty`: show `store.t(.permGrantsEmpty)`.
    - Else list each grant with `displayLabel`, scope pill (`Global` / `Thread`), `signature` (monospaced), `sampleDetail` (if non-empty, 1 line), hit count (`store.t(.permGrantHits, vars: ["n": "\(grant.hitCount)"])`), and a Revoke button; plus a destructive Clear All button at bottom of section.
    - Trigger `.task(id: store.activeProfileId) { await store.refreshPermissionGrants() }` on `generalTab`.

### 5.6 Web Console (`sidecars/client/web/`)
- **`i18n.js`** (exact keys & placeholders in both `en` and `zh`):
  - `permAlwaysAllow`: `'Always Allow {tool}'` / `'始终允许 {tool}'`
  - `permWillRemember`: `'Will remember: {tool}'` / `'将记住授权：{tool}'`
  - `permGrantsSection`: `'Auto-Approved Tools'` / `'自动授权工具'`
  - `permGrantsEmpty`: `'No tools have been set to Always Allow yet.'` / `'暂未设置始终允许的工具。'`
  - `permGrantsClearAll`: `'Clear All'` / `'清空全部'`
  - `permGrantRevoke`: `'Revoke'` / `'撤销'`
  - `permGrantHits`: `'{n} hits'` / `'已放行 {n} 次'`
  - `permGrantScopeGlobal`: `'Global'` / `'全局'`
  - `permGrantScopeThread`: `'Thread'` / `'会话'`
  - `permGrantRevokedToast`: `'Tool auto-grant revoked'` / `'已撤销工具自动授权'`
  - `permGrantsClearedToast`: `'All tool auto-grants cleared'` / `'已清空所有工具自动授权'`
- **`app.js`**:
  - `state.permissionGrants = []`. Hydrate in `bootstrap()` (`boot.permissionGrants || []`) and `syncSince()` if present (`delta.permissionGrants`).
  - Add `'permission_grants_changed'` and `'permission_auto_granted'` to `eventNames` in `connectSse()`.
  - Handle `'permission_grants_changed'` (`state.permissionGrants = payload.grants || []`, calling targeted `refreshPermissionGrantsSectionDom()` so unsaved `state.inspectorDirty` forms are NEVER wiped!) and `'permission_auto_granted'` (increment `hitCount`/`lastUsedAt` in `state.permissionGrants` + call `refreshPermissionGrantsSectionDom()` quietly without toast spam).
  - In `renderPermissionDock()`:
    - Helper `isAlwaysOpt(opt)` checks `/allow_always/i.test((opt.kind || '') + ' ' + (opt.optionId || '')) && !/reject|deny|cancel/i.test((opt.kind || '') + ' ' + (opt.optionId || ''))`.
    - Helper `pickAllowOptionId(opts)` selects `allow_once` -> non-reject non-always allow -> first non-reject -> `'allow_once'`.
    - If `perm.grantPreview` is present and no option satisfies `isAlwaysOpt(opt)`, render extra button with `data-perm-remember="1"` and `data-opt-id="${pickAllowOptionId(opts)}"`. If an `isAlwaysOpt` option exists, mark it `data-perm-remember="1"` and render `.perm-grant-hint`.
    - Submit `{ optionId, remember: true, scope: 'global' }` when `data-perm-remember="1"` is set.
  - In `renderInspector()` (below ACP Proxy / Local Endpoint section): render `#inspector-permission-grants-section` via `buildPermissionGrantsSectionHtml()` with `#perm-grants-list`, `#perm-grants-clear-btn`, and `.perm-grant-revoke-btn` buttons, bound via `bindPermissionGrantsEvents()`.

---

## 6. Alternatives Considered

### Feature 1 Alternatives
1. **SwiftUI `.defaultScrollAnchor(.bottom)` (Rejected)**: Causes `LazyVStack` on macOS to strand `visibleRect` in blank phantom space when tall streaming bubbles collapse (see commit `739121d`).
2. **macOS 15 `ScrollPosition` / `.scrollPosition(id:)` (Rejected)**: Project targets `.macOS(.v14)` in `clients/apple/Package.swift`; macOS 15-only APIs cannot be relied upon as primary behavior.
3. **Replacing `LazyVStack` with eager `VStack` (Rejected)**: Measuring 50+ multi-KB Markdown/table/image views eagerly on thread switch blocks the main thread for hundreds of milliseconds to seconds and degrades memory footprint.
4. **Unbounded Event-Driven `docView.frameDidChangeNotification` Auto-Pinning (Rejected)**: Continuously snapping to bottom on every `docView` frame mutation risks fighting async image expansion while the user has already started reading or scrolling up; a bounded ~416ms convergence task coupled with synchronous `willStartLiveScrollNotification` cancellation gives deterministic landing with guaranteed termination.

### Feature 2 Alternatives
1. **Per-Bot / Global Blind `auto_all` Policy Switch (Rejected)**: User rejected Option A/C because blanket approval removes guardrails for destructive/arbitrary commands (`rm`, `curl`, raw `bash`/`python3`) and relies on fragile blacklists.
2. **Exact Full-Command-String Grants (`gcalendar events create --title "Dinner" ...`) (Rejected)**: Too narrow—changing an event title, date, or email query misses the grant and causes the exact repeated-prompt annoyance the user reported.
3. **Subcommand-Granular Grants Everywhere vs. Multi-Purpose CLI Scoping (Chosen Compromise)**: Single-purpose plugin CLIs (`gcalendar`, `gmail`, `gdocs`, etc.) grant at `cmd:<cli>`, while multi-purpose CLIs (`gh`, `gcloud`, `firebase`) require `cmd:<cli>:<subcommand>`, balancing convenience with safety against `gh repo delete`.
4. **Per-Thread Default Scope vs. Global Default Scope (Chosen: Global Default, Thread Scope Supported)**: The user specifically asked to stop repeated prompts when using `gcalendar` and `gmail` in group chats (where threads/sessions rotate); defaulting UI "Always Allow" to `global` eliminates cross-group/DM repetition while keeping `scope: 'thread'` supported in DB/API and clearly labeled in Settings/Inspector.

---

## 7. Risks, Limits & Mitigations

| Risk / Limit | Impact | Mitigation |
|---|---|---|
| **Shell injection / wrapper bypass** (`gcalendar && rm -rf /`, `bash -c`, `$SHELL`, `${...}`, `NODE_OPTIONS=`) | Arbitrary destructive command auto-approved | Fail-closed quote-aware tokenizer rejects ALL compound operators, unquoted `$`/globs/newlines, double-quoted `` ` ``/`$`, non-allowlisted env assignments, quoted executables, relative paths, and expanded dangerous/interpreter denylist (`sh`, `bash`, `python3`, `node`, `find`, `cp`, `open`, `security`, `curl`, `git`, `agy`, etc.). |
| **ACP session `allow_always` breaks revocation** | Revoking grant in Settings fails in active ACP session | `pickAllowOption` & `resolvePermission` send `allow_once` to `agy acp` whenever available, keeping Sidecar as sole persistent authority. |
| **Main-thread hitching from `layoutSubtreeIfNeeded()` & >416ms async images** | Brief frame drop on huge threads; very slow remote images loading after 416ms may shift height slightly | Bounded 6-pass cap + early break after `settledCount >= 2` (`>=56ms`), plus `willStartLiveScrollNotification` immediate abort; trailing message appends still stick via `isNearBottom(threshold: 320)`. |
| **Older plugin Sidecar lacking `/api/settings/permission-grants`** | HTTP 404 error toast in `AgyBot.app` Settings | `'permission_grants'` added to `SERVER_CAPABILITIES`; `AppStore.refreshPermissionGrants()` treats 404 as `permissionGrantsSupported = false` without error toast. |
| **Unexpiring global grants over long periods** | Forgotten broad tool grants | Every grant records `hitCount`, `createdAt`, `lastUsedAt`, `sampleDetail`, and `scope`, and can be revoked individually or cleared in 1 click in Settings / Web Inspector. |

---

## 8. Verification & Test Plan

1. **Node Unit Tests (`sidecars/client/test/unit.server.test.mjs`)**:
   - `extractPermissionSignature`:
     - Safe plugin commands: `gcalendar events list`, `AGY_ACCOUNT=work gmail search "is:unread"`, `/opt/homebrew/bin/gcalendar list`, safe quoted args `gcalendar create --title "Dinner && Movie"` -> `cmd:gcalendar`, `cmd:gmail`, `cmd_path:/opt/homebrew/bin/gcalendar`.
     - Multi-purpose CLI subcommand scoping: `gh pr view 12` -> `cmd:gh:pr`; bare `gh --version` -> non-grantable (`missing_subcommand`).
     - Rejections: compound operators (`&&`, `||`, `;`, `|`, `>`, `<`, `\n`), unquoted `$SHELL`, `$'...'`, double-quoted `` `id` `` / `$(id)` / `${IFS}`, escaped `gcalendar\;rm`, quoted `"PATH=/tmp"` env spoof, `NODE_OPTIONS=--require=...`, dangerous/generic binaries (`bash`, `/bin/bash`, `python3`, `find`, `cp`, `open`, `rm`, `sudo`, `agy`), relative `./gcalendar`, trailing `/`, control chars.
     - Safe read-only tool allowlist (`read_file` -> `tool:read_file`) vs mutating/unknown tool rejection (`write_file`, `execute_command` with `rawInput.cmd` -> rejected/routed to command check).
     - MCP tool (`call_mcp_tool` `ServerName` + `ToolName`) -> `mcp:Server/Tool`.
   - `pickAllowOption` & `isRejectOption`: verifies `allow_once` preferred over `allow_always`, empty array fallback `{ optionId: 'allow_once', kind: 'allow_once' }`, and `null` when non-empty array contains only reject/unknown options.
   - DB `permission_grants`: upsert preserving `id` & `hitCount` on conflict, `thread` vs `global` precedence, empty `threadId` guard, `touchPermissionGrantHit`, `deletePermissionGrant`, `clearPermissionGrants`, and `deleteBot` cleaning thread-scoped grants.
2. **Node Integration Test (`sidecars/client/test/integration.test.mjs`)**:
   - Fake ACP child emits `session/request_permission` for `run_command` with `rawInput: { CommandLine: 'gcalendar events list' }` and `[allow_once, allow_always, reject_once]`.
   - Verify `permission_request` SSE includes `grantPreview: { signature: 'cmd:gcalendar', ... }`.
   - Verify fail-closed rejection: `{ optionId: 'reject_once', remember: true }` and `{ cancelled: true, remember: true }` do NOT persist any grant.
   - Verify `POST /api/permissions/:id` with `{ optionId: 'allow_once', remember: true }` persists `cmd:gcalendar`, flushes a concurrent sibling pending `gcalendar` permission (emitting `permission_auto_granted`), returns updated `hitCount`, and emits `permission_grants_changed`.
   - Verify second `gcalendar` ACP turn (and after `/new` session) auto-grants via `allow_once` without emitting `permission_request`, appears in `GET /api/bootstrap` and `GET /api/sync`, respects `scope: 'thread'` isolation, returns `404` on unknown grant delete, and restores prompting immediately after `DELETE /api/settings/permission-grants/:id` and `DELETE /api/settings/permission-grants`.
3. **Web Unit Test (`sidecars/client/test/unit.web.test.mjs`)**:
   - Verify `i18n.js` `en`/`zh` exact key + placeholder parity, `'permission_grants_changed'`/`'permission_auto_granted'` in `connectSse()` `eventNames`, and `/api/settings/permission-grants` DOM & API wiring in `app.js`.
4. **Swift Core Tests (`clients/apple/Tests/AgyBotCoreTests/AgyBotCoreTests.swift`)**:
   - Decode `PendingPermission` with `grantPreview`, `PermissionGrant`, `PermissionOption.isAlwaysAllow` / `isDestructiveOrReject`, `BootstrapResponse` & `SyncResponse` with and without `permissionGrants`.
   - `SSEFrameParser.decodeEvent` for `permission_grants_changed` and `permission_auto_granted`.
   - `AppStore` handling `.permissionGrantsChanged` and `.permissionAutoGranted` (`hitCount` live increment).
   - `L10n` `en`/`zh` non-empty key & placeholder parity across `L10nKey.allCases`.
5. **macOS Scroll Verification Checklist (Manual / Build Gate)**:
   - `swift build --package-path clients/apple` & `swift test --package-path clients/apple` pass.
   - Switching from Chief / specialist to a 39-message rich Markdown/table group (`香港之行`) lands cleanly at the bottom without blank viewport.
   - Manually scrolling up immediately cancels convergence (no snap-back even if a new bot message arrives).
   - Switching archived sessions in `sessionHistoryPopover` also lands at the bottom.
6. **CLI & Build Gates**:
   - `node --test sidecars/client/test/*.test.mjs`
   - `swift test --package-path clients/apple`
   - `swift build --package-path clients/apple`
   - `agy plugin validate . --strict`
