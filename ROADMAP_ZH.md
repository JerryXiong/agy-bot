# Agy Bot 官方路线图（Roadmap）

[English](./ROADMAP.md) | **简体中文** | [README](./README_ZH.md) | [贡献指南](./CONTRIBUTING.md)

本文档用于同步 **Agy Bot** 的分阶段交付计划与核心工程原则。每个里程碑都以**独立可交付物**为目标，方便社区用户了解后续演进方向，也方便贡献者在提 PR 前对齐设计口径。

## 核心架构原则与护栏（Guardrails）

所有版本的演进与社区 PR 均遵循以下底线：

- **100% 遵守 Antigravity 官方 ToS**：严格调用未修改的 `agy acp --stdio` 与 Antigravity Sidecar 接口，绝不提取 OAuth Token，绝不充当对外模型中转代理。
- **核心 Sidecar 零外部 npm 依赖**：纯原生 Node.js ESM（`>= 22.13.0`）+ 内置 `node:sqlite`（WAL 持久化），保证插件安装与无损升级极速可靠。
- **回环优先的安全模型**：Sidecar 严格仅监听 `127.0.0.1`，局域网与外网访问统一经由 Tailscale Serve HTTPS 或带鉴权的私有反代完成。
- **健壮性安全阀与可观测性**：长耗时任务依赖活跃度看门狗 + 可配置的高兜底安全上限，绝不静默重放已有副作用的工具调用。
- **原生客户端与插件解耦**：桌面/移动原生端仅通过公开的 REST + SSE 协议对接 Sidecar，与轻量插件 `.zip` 独立打包分发。

---

## 分阶段里程碑

### v0.2.x — 核心工作台与远程 PWA 稳定性（已发布）

- [x] **v0.2.0 / v0.2.1** — Antigravity Aux Pane 与独立 `:8790` 大窗 Telegram 风格多智能体工作台；官方 ACP 热复用、Chief 动态建专员与并行派活、手动群聊（`@mention`）、本机 OpenAI 兼容端点（`oMLX` / `LM Studio` / `Ollama`）、文件与剪贴板贴图、明暗双主题、自定义头像与中英双语。
- [x] **v0.2.2** — Tailscale Serve HTTPS（`--https=8790`）、iOS/macOS 独立 PWA、SSE `clientId` 去重与移动端防断连看门狗、Safari `Load failed` 幂等重试、Chief `Tone & Guidelines` 提示词注入，以及全局 **ACP 上游代理**设置（`自动检测 / 直连 / 自定义`）。
- [x] **v0.2.3** — 稳定性收口与实时交互增强：
  - [x] ACP `session/cancel` 排空屏障与稳定的 `bot.id` 队列键（#3）
  - [x] 区分模型流式卡死与慢工具执行的双阶段看门狗 `toolIdleTimeoutMs`（#4）
  - [x] 测试日志轮询防抖与 Windows 端模拟 ACP 集成测试兼容（#5）
  - [x] 同线程消息串行队列、长任务进度驱动与 `partialProgress` 断点恢复、无副作用断管自动重连、死会话无损恢复与重启恢复提示（#6 / #7）
  - [x] 列表实时活动状态灯、最新消息倒序置顶（`last_message_at`）、零闪烁未读角标、Web Audio 提示音与双端通知提醒（#9）

---

### v0.3.1 — 原生客户端协议层与扫码配对底座（已随 v0.3.2 发布）

**交付目标**：稳定公开的客户端通信协议与无感配对机制，使第一方原生客户端、第三方客户端及自动化脚本均可即刻接入。

- [x] **可选 Token 鉴权**：在保留浏览器同源 CSRF 校验的基础上，新增 `X-Agy-Bot-Token` / `Authorization: Bearer <token>` 鉴权，安全放行不带浏览器 `Origin` 头的原生 App 请求。
- [x] **主机端配对面板与二维码**：在宿主 Mac 的 Web / Aux Pane 一键生成配对凭证与二维码（内含 Tailscale HTTPS 地址 + Token），客户端扫码 2 秒完成接入。
- [x] **消息游标分页与增量同步**：提供 `?before=` / `?after=` 历史消息增量拉取与轻量同步元信息，支撑原生端本地缓存 0ms 秒开与后台补齐。
- [x] **公开客户端协议文档（`docs/API.md`）**：固化 REST 接口、SSE 事件结构、附件上传/图片预览与交互式工具权限审批契约。

---

### v0.3.2 – v0.3.4 — macOS 原生客户端（SwiftUI）、常驻 ACP 会话池与安全增强（已发布）

**交付目标**：`v0.3.2` 发布 Web 插件与 Sidecar 服务端升级（`~/.agy-bot/data/` 持久化、多会话归档、群聊 ACP 隔离与持久化工具授权）；`v0.3.3` 正式发布独立原生 macOS 桌面客户端（`AgyBot-v0.3.3-arm64.dmg`，`macOS 14+ Apple Silicon`，沉淀可供 iOS 复用的 Apple Core 模块），并同步合入 `Host`/反代安全加固（#18）、跨平台媒体路径与 SVG 沙盒 CSP（#21）、按会话隔离输入草稿与附件（#22）以及重载端口瞬时重试（#17）；`v0.3.4` 补齐有界 LRU/空闲 TTL 热会话池与增量 `seq` 群聊同步（#24–#26）、无标题栏极简 macOS 布局、Dev 隔离预览脚本以及本地日期/日期分隔线格式化。

- [x] **原生排版与视觉质感**：CoreText 原生 SF Pro + 苹方（PingFang SC）混排、`.ultraThinMaterial` 原生毛玻璃双栏 `NavigationSplitView`、对标 Grok / Telegram 的极简深浅配色与发丝边框。
- [x] **120Hz 增量渲染与原生 SSE**：基于 `URLSession.bytes` 的原生 SSE 长连接（摆脱浏览器连接池与 Safari 网络栈限制）、块级缓存流式 Markdown 与代码高亮、可折叠思考/工具芯片卡与原生图片大图预览。
- [x] **本地缓存与 Keychain 凭据**：本地消息缓存秒开历史记录，系统 Keychain 保存地址与配对 Token，支持本机 `127.0.0.1:8790` 与外出 Tailscale HTTPS 无缝切换。
- [x] **macOS 桌面效率增强**：菜单栏常驻 + 全局快捷键随时呼出 Chief、原生系统通知与 Dock 未读角标、交互式权限弹窗、原生 `Cmd+V` 贴图与文件拖拽上传。

---

### v0.4.0 — iPhone 原生客户端（SwiftUI iOS）（已发布）

**交付目标**：独立发行的原生 iPhone 伴侣应用（`AgyBot-iOS-v0.4.0-unsigned.ipa`，`iOS 17+`），完整集齐 **macOS + iPhone + Web/PWA** 三端体验，复用 `AgyBotCore`（API 客户端、SSE 引擎、本地缓存、双语本地化与日期格式化）。

- [x] **扫码 2 秒配对与 Keychain 凭据**：扫描宿主机配对二维码（`agybot://pair?...`）或输入 12 位配对码即可接入 Tailscale Serve HTTPS，凭证安全存入 iOS Keychain。
- [x] **原生移动端 IM 体验**：Grok 风格全屏对话 + 左侧滑出抽屉（Bot、群聊与历史会话）、120Hz 弹性滚动、流式 Markdown 与代码复制、全屏图片灯箱、本地日期分隔线、远程工具权限审批、模型快速切换、Apple Speech 语音听写，以及系统相册 / 相机 / 文件附件上传。
- [x] **未签名 IPA 与 SideStore / AltStore 源**：提供一键构建脚本（`scripts/build-ios-ipa.sh`）与 `docs/altstore-source.json` 订阅源，支持 SideStore / AltStore / Sideloadly 自签安装或直接用 Xcode 真机编译。
- [x] **Gemini Helium 与 macOS 自定义头像**：三端模型选择器一等支持最新 **Gemini Helium**（`Medium / Low / High / XHigh`），并为 macOS 原生端检查器补齐 Bot / 群聊自定义头像上传与一键恢复默认（经 SSE 实时同步三端）。

---

### v0.4.1 — Android 原生客户端（Jetpack Compose）、Grok Bot 数据导入与本地模型工具链（已发布）

**交付目标**：独立发行的纯开源零 GMS Android 伴侣应用（`AgyBot-Android-v0.4.1.apk`，Android 8+）、macOS 与 Web 双端 Grok Bot / OpenMausBot 数据迁移向导，以及本地 OpenAI 兼容模型工具调用与循环熔断保护。

- [x] **Android 原生客户端（Jetpack Compose）**：纯开源零 GMS 架构（CameraX + ZXing 扫码配对、Room 本地缓存、Android Keystore AES-256-GCM 凭据加密），对齐 Mac 端 7 分组 ACP + 本地 Provider 模型列表、实时思考与工具执行流式卡片、群成员列表弹窗、紧凑抽屉底部主机状态与按需前台服务保活。
- [x] **Grok Bot 数据迁移向导**：macOS 与 Web 设置页新增 2 步导入向导，原生兼容 JSON、Markdown 与 OpenMausBot `grok-bot-export` v1 格式，内置敏感凭据自动脱敏、冲突处理，以及检查器内的 `instructions` / `memory` / `pausedRoutines` 持久化编辑。
- [x] **本地 OpenAI 兼容模型工具链与护栏**：为本地 / 第三方 OpenAI 兼容模型补齐内置只读与工程工具、重复循环熔断保护，并在 macOS / iPhone / Android / Web 四端展示当前启用工具。

---

### v0.5.0 — 定时任务（Scheduled Jobs）与自主巡检例程（已发布）

**交付目标**：零外部依赖的专员级后台定时任务引擎，采用事件驱动单定时器调度（无启用任务零唤醒），提供 SQLite 幂等执行台账、Chief 升级汇报、外部副作用持久化审批门禁，以及与 Grok Bot / OpenMausBot 导入例程（`pausedRoutines`）的自动转换与一键激活兼容（核心设计参考社区 RFC [#15](https://github.com/JerryXiong/agy-bot/issues/15)）。

- [x] **事件驱动 SQLite 调度器与幂等执行台账**：纯原生零依赖单定时器调度器（无启用任务零唤醒、15 分钟上限休眠防系统睡眠时钟漂移），支持 Cron 表达式、每日/每周定时与固定间隔；通过 `(job_id, slot_key)` 唯一约束防止重启重复触发，支持休眠补跑策略（`skip` / `coalesce_one`）与执行期配置快照冻结。
- [x] **隔离后台执行池与多引擎支持**：同时支持官方 ACP（短 TTL 隔离后台会话，绝不挤占日常热对话或常驻占内存）与本地 OpenAI 兼容模型（`oMLX` / `LM Studio` / `Ollama` 夜间零额度巡检），并支持按任务独立配置 `timeout_ms`。
- [x] **静默降噪、Chief 升级汇报与持久化审批门禁**：支持 `silent_if_nothing_to_report`（无变化仅记入台账不刷屏）、有增量自动汇总汇报至专员/群聊或 Chief，以及外部写操作前跨重启保留的 `waiting_approval` 审批门禁。
- [x] **兼容 Grok Bot 导入例程**：原生解析并自动转换从 Grok Bot / OpenMausBot 导入的 `pausedRoutines`（自动识别 Cron 与常见自然语言周期描述）为暂停态定时任务，一键开启即可运行。
- [x] **四端统一 REST + SSE 控制面**：macOS 与 Web 提供完整的定时任务增删改、启停开关、**立即运行（Run Now）** 与执行历史台账；Android 支持查看状态、执行记录、远程审批与手动试跑（`AgyBotCore` 已同步补齐 iOS 协议层）。

---

### v0.6+ — 社区共建与远期扩展（探索 / 欢迎参与）

- [ ] **iOS 灵动岛 Live Activity 与推送增强**：Chief 派活或定时任务执行期间，在锁屏与灵动岛实时展示执行专员、工具步数与已耗时。
- [ ] **结构化上下文与分层记忆（#14）**：跨长周期项目的结构化会话交接（Session Handoffs）与分层持久化记忆。
- [ ] **更多界面语言包（`i18n.js`）**：欢迎社区补充日语、韩语、西语、葡语、法语、德语等词条。
- [ ] **本地 TTS 语音播报**：支持将专员回复与 Chief 定时简报在本地转为语音播报。

---

## 如何参与

- 对路线图有建议，或想认领某个子项？欢迎直接在置顶 **Roadmap Issue** 下留言，或前往 [GitHub Discussions](https://github.com/JerryXiong/agy-bot/discussions) 发起讨论。
- 准备提交较大的架构/特性改动前，建议先开 Issue 对齐方向并阅读 [`CONTRIBUTING.md`](./CONTRIBUTING.md)。
