# Agy Bot

[English](./README.md) | **简体中文** | [客户端协议](./docs/API_ZH.md) | [官方路线图](./ROADMAP_ZH.md) | [贡献指南](./CONTRIBUTING.md)

专为 **Google AI / Antigravity 订阅用户** 打造的 **macOS + iPhone + Android + Web 四端原生 AI 聊天客户端**——兼具 Grok 风格极简交互与 Gemini 旗舰模型，**100% 合规调用官方 ACP 协议（`agy acp --stdio`）**，支持按专员混搭本机 **OpenAI 兼容本地模型**（`oMLX`、`LM Studio`、`Ollama`），并提供 Gemini Agent 缺失的 **CEO 领衔多 Bot 管家团**。

纯原生 Node.js ESM（内置 `node:sqlite` WAL 本地持久化，零云端训练、**零第三方 npm 依赖**），提供独立原生 SwiftUI macOS / iPhone 客户端，同时也支持 Antigravity Aux Pane Sidecar（`sidecars/client/sidecar.json`）。

![Agy Bot v0.4.0 原生 macOS 客户端浅色模式：专员深度研究、工具调用与实时上下文环](./docs/images/macos-v04-light.png)

> *原生 SwiftUI macOS 客户端（`AgyBot.app`，`v0.4.0` 浅色模式）：经 Tailscale 远程连接的专员对话，展示可折叠 **推理与工具调用**（`3 tools · 49.3s`）、实时上下文窗口环（`14%`）、Apple Speech 语音听写与自定义头像。默认初次安装仅包含 **首席执行官（CEO）** 一个角色，专员、头像与群聊均按需创建。*

## 核心特性

- **顶级官方模型 + 额度自由**：直接复用本机已登录的 Antigravity 订阅模型（`Gemini 4 Neon` / `Gemini Helium` / `Carbon` / `Hydrogen`、`Claude Opus / Sonnet` 等），无需额外 API Key。
- **严格遵守官方 ToS**：仅调用未修改的官方 `agy acp --stdio` 与 Sidecar 接口，仅监听 `127.0.0.1` 回环地址，不提取 OAuth Token，不对外充当模型中转代理。
- **常驻 ACP 实例热复用 + 空闲看门狗**：后台常驻复用已创建的 ACP Agent 会话（免除 CLI 冷启动），并采用随工具与流式进展自动续期的空闲看门狗，长耗时生图/代码批处理不误杀。
- **Light / Dark 亮暗切换 + 自定义 Bot 头像**：顶部栏支持日/月切换 Telegram 浅色与深色模式，可在任意 Bot 与群组的「档案/路由」上传自定义头像或配色。
- **真文件与剪贴板截图附件**：支持点击回形针上传文件/图片或在输入框直接 `Cmd/Ctrl+V` 粘贴截图；ACP 专员直接用 `read_file` 看图读文件，本地模型自动内联文本/代码片段。
- **隐私对话纯本地跑**：任意专员均可一键切换至本机 OpenAI 兼容服务端点（`oMLX`、`LM Studio`、`Ollama`），闲聊与敏感信息数据不出本机。
- **极简开箱、CEO 派活协同 & 自由拉群**：初次安装默认只有 **首席执行官（CEO）** 一个角色。支持 **首席（CEO）派活模式**——直接向首席提需求即可自动分派给对应专员执行并汇总结论，也可随时让首席新建专员或通过 `+` 手动建群（支持 `@专员名称` 精准接力发言）。
- **macOS + iPhone + Android + Web/PWA 四端全齐**：支持独立原生 macOS 桌面端（`AgyBot.app`）、原生 SwiftUI iPhone 伴侣端（`AgyBotIOS`，iOS 17+）、纯开源零 GMS 原生 Android 伴侣端（`AgyBot-Android`，Android 8+，Jetpack Compose）以及 Antigravity Aux Pane / Web PWA；同时内置 `自动检测 / 直连 / 自定义` **ACP 上游代理**开关。
- **Grok Bot 数据迁移向导 & 本地模型工具链**：支持在 Mac / Web 设置页通过 2 步向导一键迁移 Grok Bot / OpenMausBot 人设、指令、记忆、技能与例程（内置敏感凭据自动脱敏）；本地 OpenAI 兼容模型支持内置只读/工程工具调用与循环熔断保护。
- **定时任务与自主巡检例程（`v0.5.0`）**：零依赖事件驱动单定时器 SQLite 调度引擎（支持 `cron` / 每日 / 每周 / 固定间隔，无任务零唤醒），支持官方 ACP 隔离后台执行与本地模型零额度巡检、无变化静默降噪、可选抄送 Chief 汇报、跨重启持久化审批门禁，以及 Grok Bot 导入例程一键转定时任务。
- **交互式权限审批 & 图片大图预览**：直接在对话流内确认或拒绝 ACP 工具调用权限；生成的本地图片支持点击缩略图并全屏 Lightbox 放大查看。
- **中英双语即时切换**：顶部栏支持 `EN / 中文` 一键切换，词条结构模块化存放在 [`sidecars/client/web/i18n.js`](./sidecars/client/web/i18n.js)，欢迎社区补充日语、葡语等更多语言。

### 官方 ACP 云端模型热切换（`Gemini 4 Neon` & `Gemini Helium`）

![原生 macOS 深色模式：官方 Antigravity ACP 顶部模型选择器，一等支持 Gemini 4 Neon / Gemini Helium / Hydrogen](./docs/images/macos-v04-dark-models.png)

> *原生 SwiftUI macOS 客户端（`v0.4.0` 深色模式）顶部快捷模型选择器：一等分组支持最新 **Gemini 4 Neon**、**Gemini Helium**、**Gemini 4 Hydrogen**、**Orchestrator** 与 **Claude**，同引擎切换模型自动复用热 ACP 会话。*

### 原生 iPhone 伴侣客户端实拍（`v0.4.0`，SwiftUI iOS 17+）

| 群聊首席派单与专员执行（浅色） | Grok 风格专员深度对话（深色） | 左侧滑出管家团抽屉（深色） |
| :---: | :---: | :---: |
| <img src="./docs/images/ios-light-delegation.png" width="250" alt="Agy Bot iPhone 浅色模式：群聊首席派单与技术官工具调用" /> | <img src="./docs/images/ios-dark-chat.png" width="250" alt="Agy Bot iPhone 深色模式：专员深度分析与语音输入" /> | <img src="./docs/images/ios-drawer-dark.png" width="250" alt="Agy Bot iPhone 深色模式：左侧抽屉与专员群组列表" /> |

> *真机原生 SwiftUI iPhone 端实拍（`AgyBotIOS`，经 Tailscale Serve HTTPS 直连宿主机 Mac）：支持 `Chief -> 专员` 派单追踪卡、原生明暗主题、Apple Speech 语音听写、以及左侧滑出抽屉秒切 Bot / 群聊 / 历史会话。*

<details>
<summary>更多实拍：iPhone 浅色抽屉、Tailscale 配对设置 & macOS 多专员群聊派活</summary>

| iPhone 浅色抽屉 | iPhone 设置与 Tailscale 宿主机配对 |
| :---: | :---: |
| <img src="./docs/images/ios-drawer-light.png" width="260" alt="Agy Bot iPhone 浅色抽屉" /> | <img src="./docs/images/ios-settings-pair.png" width="260" alt="Agy Bot iPhone 设置与 Tailscale 宿主机配对" /> |

![Agy Bot 原生 macOS 客户端浅色模式：群聊派活调度卡片与专员实时推理](./docs/images/macos-light-delegation.png)

![Agy Bot 原生 macOS 客户端深色模式：群聊多工具执行与 Markdown 表格](./docs/images/macos-dark-group.png)

</details>

## 架构总览

![Agy Bot 架构总览](./docs/images/architecture.png)

## 环境要求

- 已安装并登录 **Antigravity 桌面端** 与 **`agy` CLI**（确保 `agy` 位于 `PATH` 或 `~/.local/bin/agy`）
- **Node.js >= 22.13.0**（使用内置 `node:sqlite`，无需执行 `npm install`）

## 安装方法

### 原生 macOS 桌面客户端（macOS 14+ Apple Silicon，推荐）

前往 [GitHub Releases](https://github.com/JerryXiong/agy-bot/releases/latest) 下载 `AgyBot-v*.dmg`（或本地源码执行 `bash scripts/build-macos-app.sh` 自行构建），将 **`AgyBot.app`** 拖入 **`/Applications`**。

- **独立运行 / 插件共用**：客户端内置完整 Sidecar 引擎（`:8790`），**不再强制依赖 Antigravity IDE 插件**；如果本机已安装 `v0.3.2+` 插件，会自动探测并复用 `:8790`，零重复进程。
- **首次打开或浏览器覆盖安装放行（macOS Gatekeeper）**：由于开源版 DMG 采用本地 ad-hoc 签名（未做 Apple 公证），通过浏览器下载后首次启动或覆盖安装时，macOS 可能提示 *“Apple 无法验证 AgyBot 是否包含恶意软件”*。请点击 **完成（Done）**（切勿点移到废纸篓），然后在终端执行一次：
  ```bash
  xattr -cr /Applications/AgyBot.app && open /Applications/AgyBot.app
  ```
  *（也可前往 **系统设置 → 隐私与安全性** 底部点击 **仍要打开**。）*
- **远程配对与引擎配置**：在宿主机客户端打开 **设置（`⌘,`）→ 远程配对** 一键生成二维码/12 位配对码供其他 Mac 通过 Tailscale HTTPS 接入；在 **设置 → 模型与引擎** 可查看本机 Gemini ACP 连接状态，并配置 oMLX / LM Studio / Ollama 或任意自定义 OpenAI 兼容 API。

### 原生 iPhone 伴侣客户端（iOS 17+）

通过 Tailscale Serve HTTPS 在 iPhone 上直连宿主机 Mac 的 Agy Bot，提供完整的原生 SwiftUI 移动体验（左侧抽屉切换 Bot/群聊/会话、120Hz 流式 Markdown、远程工具权限审批、Apple Speech 语音听写、相册/相机/文件附件与 iOS Keychain 凭据存储）：

- **方式 A — 自签安装 Release IPA（推荐）**：前往 [GitHub Releases](https://github.com/JerryXiong/agy-bot/releases/latest) 下载 `AgyBot-iOS-v*.ipa`（`-unsigned.ipa`），使用 **SideStore**、**AltStore** 或 **Sideloadly** 自签安装；也可以直接添加 AltStore / SideStore 订阅源自动获取更新：
  ```text
  https://raw.githubusercontent.com/JerryXiong/agy-bot/main/docs/altstore-source.json
  ```
- **方式 B — Xcode 真机编译**：用 Xcode 打开 `clients/apple/AgyBotIOS/AgyBotIOS.xcodeproj`，在 **Signing & Capabilities** 选择自己的个人 Apple Development Team 后按 **`⌘R`** 安装到真机（也可运行 `bash scripts/build-ios-ipa.sh` 打包未签名 `.ipa`）。
- **扫码 2 秒配对**：先在宿主机开启 `tailscale serve --bg --https=8790 http://127.0.0.1:8790`，再打开 Mac 客户端 **设置（`⌘,`）→ 远程配对**，用 iPhone 客户端扫码即可连上。

### 原生 Android 伴侣客户端（Android 8.0+ / API 26+，纯开源零 GMS）

基于 Kotlin + Jetpack Compose 打造的纯开源零 GMS 原生 Android 伴侣端（CameraX + ZXing 扫码配对、Room 本地缓存、Android Keystore AES-256-GCM 凭据加密、思考与工具调用实时流式卡片、群成员列表弹窗、后台任务按需保活前台服务）：

- **方式 A — 直接安装开源签名 APK（推荐）**：前往 [GitHub Releases](https://github.com/JerryXiong/agy-bot/releases/latest) 下载 `AgyBot-Android-v*.apk`（使用开源专属证书 `CN=JerryXiong OSS` 签名，SHA-256 `ccb5ec3b78b0a2fbd7f2cdb1ca0ce4866ceeec8a37f3eb3e5a187750497d43aa`）。
- **方式 B — 本地源码编译**：运行 `bash scripts/build-android-apk.sh`（需 JDK 17 与 Android SDK）。
- **扫码 2 秒配对**：在 Android 端打开 **设置 → 扫码配对 / 添加远程主机**，扫描宿主机 Mac 客户端 **设置（`⌘,`）→ 远程配对** 中的二维码即可接入。

### 方式一：直接克隆到 Antigravity 插件目录（IDE 侧边栏）

将仓库直接克隆到 Antigravity 全局插件目录（后续升级可直接一行 `git pull`）：

```bash
mkdir -p ~/.gemini/config/plugins
git clone https://github.com/JerryXiong/agy-bot ~/.gemini/config/plugins/agy-bot
```

### 方式二：通过 Release `.zip` 解压安装（无需 Git）

前往 [GitHub Releases](https://github.com/JerryXiong/agy-bot/releases/latest) 下载最新的 `agy-bot-v*.zip`（压缩包根目录即包含 `plugin.json`），直接解压覆盖到 `~/.gemini/config/plugins/agy-bot`：

```bash
mkdir -p ~/.gemini/config/plugins/agy-bot
unzip -o agy-bot-v*.zip -d ~/.gemini/config/plugins/agy-bot
```

*（也可以先解压到任意本地目录如 `./agy-bot-release`，再执行 `agy plugin install ./agy-bot-release`。）*

### 方式三：通过 `agy plugin install` 安装本地源码目录

如果你把仓库克隆或解压到了单独的工作目录（例如自己在 `~/workspace/agy-bot` 本地开发、改代码），把**该源码目录**传给 `agy plugin install`，CLI 会自动将其复制并注册到 `~/.gemini/config/plugins/agy-bot`：

```bash
git clone https://github.com/JerryXiong/agy-bot ~/workspace/agy-bot
agy plugin install ~/workspace/agy-bot
```

### 校验并启用

```bash
agy plugin validate ~/.gemini/config/plugins/agy-bot --strict
```

之后在 Antigravity 插件设置中启用 **Agy Bot**（或在对话中让 Agent 打开 Agy Bot）即可停靠右侧边栏使用，同时在 `http://127.0.0.1:8790` 提供完整双栏大窗体验。

## 无损升级与 `v0.2.x` 老用户迁移（保留数据库与头像）

从 **`v0.3.2`** 起，所有用户数据（`agy-bot.db`、`avatars/`、`uploads/`、`prompts/`）永久迁出插件沙盒，统一存放在独立的 **`~/.agy-bot/data/`** 目录，今后卸载或重装 Antigravity 插件都不会再丢失数据。

- **从 `v0.2.x` 旧插件迁移（零数据丢失）**：
  > **重要红线**：请务必**先安装并打开一次 `v0.3.2+`（Mac 客户端或原地升级插件）**，确认历史专员与聊天记录已出现后，再卸载旧版插件！首次启动时 `v0.3.2` 会自动把旧沙盒数据（`~/.gemini/antigravity/sidecar_data/agy-bot/client/data/`）无损拷贝到 `~/.agy-bot/data/`；若先卸载旧插件，Antigravity 会清空旧沙盒目录。
  - **纯切换至 Mac 客户端**：先装并打开 `AgyBot.app` → 确认专员与历史记录完整（已自动迁至 `~/.agy-bot/data/`）→ 卸载旧版 `v0.2.x` 插件 → 点击顶部提示条的「重新检测 :8790」（或重启客户端）。
  - **继续保留 IDE 插件 + 搭配 Mac 客户端**：先原地升级插件（`git pull` 或解压新版 `.zip` 覆盖 `~/.gemini/config/plugins/agy-bot`）并点击 **重启**，再打开 `AgyBot.app` 自动共享 `:8790`。
- **通过 `git clone` 安装**：
  ```bash
  cd ~/.gemini/config/plugins/agy-bot && git pull
  ```
  拉取完成后在面板右上角点一下 **重启**，所有 Bot、聊天记录、自定义头像与本地模型配置均自动保留。
- **通过 Release `.zip` 安装**：直接将新版压缩包解压覆盖到 `~/.gemini/config/plugins/agy-bot/`（`unzip -o agy-bot-v*.zip -d ~/.gemini/config/plugins/agy-bot`），随后点击 **重启** 即可。

## 本机 OpenAI 兼容模型配置

![原生 macOS 客户端专员接入本机 OpenAI 兼容模型实拍](./docs/images/macos-local-omlx.png)

<details>
<summary>本机端点配置抽屉</summary>

![本机 OpenAI 兼容端点配置](./docs/images/ui-local-llm.png)

</details>

1. 在 **macOS 客户端**打开 **设置（`⌘,`）→ 模型与引擎**（或在 Web 端选中任意专员 Bot 后点右上角 **档案/路由**；首席执行官默认锁定使用官方 ACP）。
2. 在 **OpenAI 兼容模型**区域点击快捷预设（**oMLX :8000**、**LM Studio :1234**、**Ollama :11434** 或 **Custom OpenAI API**，支持本机推理服务与任意远程 `https://.../v1` OpenAI 兼容接口），按需修改地址并填写 API Key。
3. 点击 **保存并测试连接** 自动探测可用模型列表。
4. 随后可为任意专员单独切换引擎（官方 ACP 云端 vs OpenAI 兼容接口）。

也支持环境变量覆盖：`LOCAL_LLM_URL`、`LOCAL_LLM_API_KEY`、`AGY_BOT_ACP_BIN`、`AGY_BOT_STANDALONE_PORT`、`AGY_BOT_ALLOWED_HOSTS`、`AGY_BOT_MEDIA_ROOTS`、`AGY_BOT_UPSTREAM_PROXY`。其中 `AGY_BOT_MEDIA_ROOTS`（Windows 用 `;`、macOS/Linux 用 `:` 分隔）可用于为 `/api/media` 额外放行主目录、系统临时目录与 `dataDir` 之外的跨盘项目截图目录。

## 进阶：局域网 & 外出从 iPhone / 笔记本访问（Tailscale 原生客户端 & PWA）

实测 Antigravity 自带 Remote Control 暂不支持加载第三方 Aux Pane 插件。若你在家里台式机/Mac Studio 长开 Agy Bot，想在**同局域网的笔记本**或**外出时的 iPhone / 笔记本**上用**同一个私有 HTTPS 地址**流畅操作（且绝不监听 `0.0.0.0`）：

1. **在宿主 Mac 上开启独立 `8790` HTTPS 反代**（显式指定 `--https=8790` 可避免覆盖 443 端口上已有的其他服务）：
   ```bash
   tailscale serve --bg --https=8790 http://127.0.0.1:8790
   ```
   执行 `tailscale serve status` 查看你的私有地址：`https://<your-mac>.<tailnet>.ts.net:8790/`。
2. **原生客户端（推荐）或免安装 PWA 接入**：
   - **原生 iPhone / Mac 客户端**：在宿主机 Mac 打开 **设置（`⌘,`）→ 远程配对**，用 `AgyBotIOS` 或另一台 Mac 的 `AgyBot.app` 扫码 / 输入 12 位配对码即可 2 秒连上。
   - **免安装 PWA（Safari / Chrome）**：连接 Tailnet 后直接访问 `https://<your-mac>.<tailnet>.ts.net:8790/`，点**分享 -> 添加到主屏幕**（或**安装 Agy Bot**）。同局域网下 Tailscale 会自动走 P2P 内网直连，出门自动无缝切回远程穿透。
3. **自定义反代域名（可选）**：后端默认对本机回环转发过来的 `*.ts.net` 自动放行并启用同源 CSRF 校验；若改用 Cloudflare Tunnel（务必套一层 Access 鉴权）或自建域名，可通过环境变量 `AGY_BOT_ALLOWED_HOSTS=bot.example.com` 放行。

## 参与多语言贡献（`i18n.js`）

目前内置 **English** 与 **简体中文**，词条字典位于 [`sidecars/client/web/i18n.js`](./sidecars/client/web/i18n.js)。欢迎复制 `en` 对象提交 PR 扩充日语、葡萄牙语等更多语言包。

## 测试与打包发布

运行测试与官方严格校验：

```bash
node --test sidecars/client/test/*.test.mjs
agy plugin validate . --strict
```

打包 Release `.zip` 并自动写入 `marketplace.json` 的 SHA-256 校验值：

```bash
node scripts/package-release.mjs --repo JerryXiong/agy-bot
```

## 路线图与社区交流

- **官方路线图（Roadmap）**：[ROADMAP_ZH.md](./ROADMAP_ZH.md) — 从 Web/PWA（`v0.2.x`）、原生 macOS（`v0.3.x`）、原生 iPhone（`v0.4.0`）、原生 Android 与 Grok 导入（`v0.4.1`）、定时任务（`v0.5.0`）到 `v0.6+` 的演进进度
- **贡献指南**：[CONTRIBUTING.md](./CONTRIBUTING.md)
- **GitHub Discussions**：[问答、建议与玩法分享](https://github.com/JerryXiong/agy-bot/discussions)
- **Telegram 交流群**：[点击加入 Agy-Bot 开源交流群](https://t.me/+OhK8Gws9NpgwNzU1)

## 开源协议

[MIT](./LICENSE) — 作者：[Jerry Xiong (@Jerry_Galaxy)](https://x.com/Jerry_Galaxy)
