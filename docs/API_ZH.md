# Agy Bot 客户端通信协议规范（`v1`）

[English](./API.md) | **简体中文** | [README](../README_ZH.md) | [路线图](../ROADMAP_ZH.md)

本文档为 **Agy Bot Sidecar**（自 `v0.3.1` 起）面向 `v0.3.2` macOS 原生客户端、`v0.4` iPhone 原生客户端、第三方客户端及自动化脚本公开的通信协议导读。完整字段细节与英文基准定义请同时参阅 [`docs/API.md`](./API.md)。

---

## 1. 传输基线与能力协商

- **回环优先**：Sidecar 默认仅绑定 `127.0.0.1`（独立大窗默认端口 `8790`），远程访问统一经由 Tailscale Serve HTTPS（`https://<node>.ts.net:8790`）或通过 `AGY_BOT_ALLOWED_HOSTS` 放行的私有反代接入。
- **能力探测（`GET /api/health`）**：返回 `version`、`protocolVersion`（当前为 `1`）、`serverInstanceId`、`authMode`、`authRequired`、`authenticated` 以及 `capabilities`（`token_auth`, `pairing_qr`, `cursor_pagination`, `incremental_sync`, `sse_replay`, `binary_uploads`, `interrupt_send`, `bot_sessions`, `context_usage`）。
  - 在 `remote_required` 模式下，未认证的远程请求调用 `/api/health` 仅返回脱敏后的协议与认证元数据，不暴露宿主机本机路径或代理配置。

---

## 2. 安全边界、Token 鉴权与扫码配对

### 2.1 本机直连 vs 远程访问

- **宿主机本机直连（`isLocalHost: true`）**：同时满足回环 Socket（`127.0.0.1` / `::1`）、回环 `Host` 头，且不携带反代转发头（`X-Forwarded-For` / `X-Forwarded-Host` / `X-Real-IP` / `Tailscale-User-Login`）。
- **远程/反代访问（`isLocalHost: false`）**：经由 `*.ts.net`、自定义反代域名或带转发头的请求。
- 宿主机管理接口（修改鉴权策略、生成配对码、创建/查看/吊销设备 Token）**严格仅允许宿主机本机调用**，远程请求一律返回 `403 HOST_ONLY`。

### 2.2 鉴权模式与凭据传递

- **`remote_optional`（默认兼容）**：不打断已有 Tailscale PWA 访问；原生客户端仍可扫码换取 Token 并走请求头认证。
- **`remote_required`（远程严格）**：所有远程 `/api/*`（含 `/api/bootstrap`、`/api/sync`、`/api/events`、`/api/media`、`/api/avatars/*`）必须认证；宿主机本机 Aux Pane 与 `127.0.0.1` 始终免密。
- **原生端与脚本认证方式**：通过请求头传递 `Authorization: Bearer agy_tok_...` 或 `X-Agy-Bot-Token: agy_tok_...`。携带有效 Token 请求头时，无浏览器 `Origin` 头的写操作可安全放行；无论处于哪种模式，只要显式携带无效/已吊销 Token 头都会直接返回 `401 INVALID_TOKEN`。
- **Web / PWA 浏览器解锁**：通过 `POST /api/auth/session` 提交一次性配对码或长期 Token，换取 `HttpOnly; SameSite=Strict`（HTTPS 下附带 `Secure`）的 `agy_bot_session` Cookie，避免 Token 出现在 URL 查询串中，同时保留同源 CSRF 校验。

### 2.3 扫码配对流程（`agybot://pair`）

1. 在宿主机右侧 **档案/路由（Settings / Routing）** 抽屉底部打开 **客户端配对与设备管理**，点击生成二维码（调用 `POST /api/pairing/codes`）。
2. 二维码载荷格式为短小紧凑的自定义 URI（5 分钟有效、单次使用）：
   ```text
   agybot://pair?v=1&url=https%3A%2F%2Fmy-mac.tail1234.ts.net%3A8790&code=AB3K-9PQ2-MN7X&host=Mac-Studio
   ```
3. 客户端扫码解析 `url` 与 `code`，调用 `POST /api/pairing/exchange` 换取设备专属 Token：

```bash
curl -X POST "https://my-mac.tail1234.ts.net:8790/api/pairing/exchange" \
  -H "Content-Type: application/json" \
  -d '{"code":"AB3K-9PQ2-MN7X","deviceName":"我的 iPhone","platform":"ios"}'
```

4. 服务端原子消费配对码并签发 `agy_tok_...`（服务端仅落盘 SHA-256 哈希，明文仅此返回一次）。客户端将其安全存入系统 Keychain；后续如在宿主机点击「吊销」，服务端会立即使该 Token 失效并主动断开该设备的在线 SSE 连接（推送 `event: auth_revoked`）。

---

## 3. 消息游标分页与零遗漏增量同步

每条消息均携带两个由 SQLite 持久化单调计数器生成的整数序号（不受 `VACUUM` 影响）：
- `seq`：消息插入顺序号，用于时间线排序与单会话游标分页（`?before=` / `?after=`）。
- `updatedSeq`：全局变更顺序号；新建消息时等于 `seq`，当流式输出更新或工具轨迹回写（`updateMessage`）时递增。
- 每个会话实体附带 `clearedSeq`，用于在清空历史时通知离线客户端清理本地缓存。

### 原生端推荐同步闭环

1. **0ms 冷启动**：优先渲染本地缓存的会话列表与最新消息。
2. **首次建库**：调用 `GET /api/bootstrap?messagesLimit=30`（或 `messagesLimit=0` 仅拉元数据，按会话按需分页拉消息），记录返回的 `syncCursor` 与 `serverInstanceId`。
3. **休眠/重连追平**：调用 `GET /api/sync?since=<localSyncCursor>&limit=200`：
   - 根据 `clearedThreads` 清空对应会话的本地旧消息；
   - 按 `id` 合并（upsert）`messages`（一次性补齐离线期间的新消息与流式编辑终稿）；
   - 用 `entities`、`activeRuns`、`pendingPermissions` 刷新列表未读、活跃态与待审批权限；
   - 若 `hasMore === true`，使用 `since=<nextCursor>` 继续循环拉取直至 `hasMore === false`，最后保存 `syncCursor`。
4. **实时推送与断线补帧**：连接 `GET /api/events?clientId=<deviceClientId>` 并附带 `Last-Event-ID` 请求头（或 `?lastEventId=` 参数）。短时闪断将由服务端内存环形缓冲（最近 250 条事件）自动补发；若 `event: ready` 返回 `syncRequired: true` 或 `serverInstanceId` 变化，则执行第 3 步做一次 `/api/sync` 兜底对齐。
5. **向上翻页**：会话顶部触发加载更早历史时，调用 `GET /api/threads/:id/messages?before=<oldestCursor>&limit=50`（`before` / `after` 既支持数字 `seq` 也兼容消息 `id`）。

---

## 4. 核心接口速查

| 类别 | 方法与路径 | 说明 |
| --- | --- | --- |
| 探测 | `GET /api/health` | 版本、协议号、`capabilities` 与引擎/鉴权状态 |
| 认证状态 | `GET /api/auth/status` | 查询当前请求认证态、设备信息与是否宿主机直连 |
| 换取 Token | `POST /api/pairing/exchange` | 用一次性配对码换取设备专属 `agy_tok_...`（限流防爆破） |
| PWA 解锁 | `POST /api/auth/session` / `POST /api/auth/logout` | 浏览器 Cookie 会话登录与登出 |
| 宿主机配对 | `GET /api/pairing/info` / `POST /api/pairing/codes` | 宿主机专用：自动探测 Tailscale Serve 地址、生成配对码与 SVG 二维码 |
| 设备管理 | `GET/POST /api/auth/tokens`、`DELETE /api/auth/tokens/:id` | 宿主机专用：列出设备、签发脚本长期 Token、即时吊销并踢断 SSE |
| 鉴权策略 | `GET/PATCH /api/settings/auth` | 宿主机专用：切换 `remote_optional` / `remote_required` |
| 启动快照 | `GET /api/bootstrap?messagesLimit=50` | 获取会话列表、`threadMeta`、`syncCursor`、进行中任务与权限弹窗 |
| 全局增量 | `GET /api/sync?since=<int>&limit=200` | 获取 `updatedSeq > since` 的新增/更新消息、`clearedThreads` 与最新实体 |
| 游标分页 | `GET /api/threads/:id/messages?before=&after=&limit=` | 按游标向前或向后分页读取单会话历史消息 |
| 发消息 | `POST /api/threads/:id/messages` | 发送文本/附件，支持 `clientMsgId`（60 秒幂等去重）与 `mode`（`"queue"` 默认排队 / `"interrupt"` 打断当前轮并插队立刻执行） |
| 附件上传 | `POST /api/uploads` | 支持 JSON base64 与**原生二进制直传**（最大 8MB，`?name=` 或 `X-Filename`） |
| 图片预览 | `GET /api/media?path=<absPath>` / `GET /api/avatars/:file` | 读取图片附件与自定义头像（原生端直接携带认证头） |
| 权限与中断 | `POST /api/permissions/:id` / `POST /api/runs/:id/cancel` / `POST /api/runs/:id/promote` | 审批/拒绝 ACP 工具权限、停止运行/排队任务，或将排队中消息提权并打断当前轮立即执行 |
| 多会话归档 | `GET/POST /api/bots/:id/sessions` / `POST .../activate` / `DELETE .../:sessionId` | 归档当前会话并开启空白新 Session、查看历史会话、切回旧会话（支持 ACP `session/resume` 恢复）与删除归档 |
| 上下文占用 | `entity.contextUsage` | 自动汇总 ACP `usage_update` 与宿主机 `transcript.jsonl` 末步真实上下文窗口占比（`used` / `windowSize` / `percent` / `cacheReadTokens`） |
| Grok Bot 导入 | `GET /api/import/grok/prompt`、`POST /api/import/grok/preview`、`POST /api/import/grok/commit` | 获取中英引导迁移 Prompt、宽松解析 JSON/Markdown 并自动脱敏与冲突检测、事务化创建或覆盖专员（持久化 `instructions`、`memory`、`pausedRoutines` 并自动生成默认暂停的定时任务） |
| 定时任务 | `GET/POST /api/jobs`、`PATCH/DELETE /api/jobs/:id`、`POST /api/jobs/:id/run`、`GET /api/job-runs`、`POST /api/bots/:id/routines/convert`、`POST /api/jobs/approvals/:id/resolve` | 专员级定时任务 CRUD、立即运行（Run Now）、幂等执行台账、Grok 导入例程一键转换及持久化外部操作审批门禁（SSE：`jobs_updated` / `job_run_updated` / `job_approval_updated`） |
| 实时流 | `GET /api/events` | SSE 事件流，支持 `id:` 编号、`Last-Event-ID` 补发与 `auth_revoked` 通知 |

---

## 5. 原生二进制上传与发送示例

```bash
# 1. 二进制直传 PNG 图片（无需 base64 膨胀）
ATT=$(curl -sS -X POST "https://my-mac.tail1234.ts.net:8790/api/uploads?name=capture.png" \
  -H "Authorization: Bearer $AGY_TOKEN" \
  -H "Content-Type: image/png" \
  --data-binary @capture.png | jq '.attachment')

# 2. 发送携带附件与幂等 ID 的消息
curl -sS -X POST "https://my-mac.tail1234.ts.net:8790/api/threads/chief/messages" \
  -H "Authorization: Bearer $AGY_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"text\":\"帮我看看这张图\",\"clientMsgId\":\"ios_msg_001\",\"attachments\":[$ATT]}"
```
