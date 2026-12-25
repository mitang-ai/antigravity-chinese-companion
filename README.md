<div align="center">

<p>
  <img src="docs/assets/overview-sketch.jpg" alt="Antigravity 官中增强伴侣 — 官方中文增量补强与隐私边界一览" width="900">
</p>

# Antigravity Chinese Companion

**Google Antigravity 官方中文增强伴侣 · 轻量增量补全斜杠指令、插件生态、官中术语与原生菜单**

<p>
  <a href="https://github.com/mitang-ai/antigravity-chinese-companion/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/mitang-ai/antigravity-chinese-companion/ci.yml?branch=main&amp;label=CI&amp;logo=github" alt="CI 状态"></a>
  <img src="https://img.shields.io/badge/Version-v1.2.0-2563eb" alt="当前版本 v1.2.0">
  <img src="https://img.shields.io/badge/Target-Antigravity_2.43.1%2B-10b981" alt="适配 Antigravity 2.43.1+">
  <img src="https://img.shields.io/badge/Locale-zh--CN_(Extensible)-7c3aed" alt="内置简体中文并支持多语种扩展">
  <img src="https://img.shields.io/badge/Node.js-%3E%3D18-0d9488?logo=node.js&amp;logoColor=white" alt="Node.js 18+">
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-475569" alt="支持平台">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-64748b" alt="MIT 许可证"></a>
</p>

<p>
  <a href="README.md"><strong>简体中文</strong></a> ·
  <a href="README.en.md">English</a> ·
  <a href="#为什么需要官方中文增强伴侣">为什么需要</a> ·
  <a href="#核心能力与架构">核心架构</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#语言包与多语种扩展">多语种扩展</a> ·
  <a href="#安全与隐私边界">隐私边界</a>
</p>

</div>

> [!IMPORTANT]
> **纯源码分发 · 无损可逆**：本仓库仅提供开源脚本与分层精校语言包，**绝不分发任何官方专有二进制文件（`app.asar`）**。安装前自动按 SHA-256 备份官方原版，随时支持单命令逐字节无损还原。

---

<a id="为什么需要官方中文增强伴侣"></a>

## 为什么需要官方中文增强伴侣？

Google Antigravity `2.43+` 已在 `Settings > Appearance > Language` 中正式提供官方简体中文。但在日常深度使用中，官方语言包仍有若干**尚未覆盖或翻译生硬的盲区**：

| 界面区域 | 官方中文现状 | Antigravity Chinese Companion 增强方案 |
| --- | --- | --- |
| **1. `/` 内置斜杠指令** | `/goal`、`/compact`、`/plan`、`/grill-me`、`/teamwork`、`/learn`、`/boost`、`/btw` 等系统指令描述全英文 | **母语级精译全部 11 条系统指令**，结合 React Fiber 来源校验确保零误伤自定义命令 |
| **2. 官方内置技能与插件技能** | `/swarm`、`/theme`、`/plugin`、`/automation`、`/memory`、`/conversations` 等内置技能及已装插件技能描述全英文 | **预置 19 条官方内置技能精译**，未预置的第三方插件技能自动按需实时翻译并持久化缓存 |
| **3. 插件市场与详情页** | 官方 `zh-CN` 不翻译插件市场卡片简介与插件详情页正文 | **精选官方/合作伙伴插件母语级简介** + 详情页受控实时翻译（自动以 `⟦0⟧` 保护 `<pre>`/`<code>` 代码块，支持原文切换） |
| **4. 官中遗漏英文与术语割裂** | 仍残留 `Loading PDF viewer`、`Default Plugins`、`Enjoy the reset!` 等 30+ 处英文；且多处将 `Subagent/Agent` 译为易与 Proxy 混淆的「子代理 / 代理」、将 `Side Question` 译为「侧边问题」 | **O(1) 增量补全与原地润色**：补齐全部遗漏英文，统一精修为「**子智能体 / 智能体**」与「**旁路提问**」 |
| **5. 桌面原生壳层与独立面板** | Electron 顶部菜单、右键菜单、系统托盘、Swarm 蜂巢图与 Google Cloud Apps `blob:` 侧栏面板未接入官中 | **自动补齐原生壳层与独立 `blob:` 页面本地化** |

---

<a id="核心能力与架构"></a>

## 核心能力与架构

<p align="center">
  <img src="docs/assets/workflow-sketch.jpg" alt="Antigravity 官中增强伴侣 — 零后台常驻自愈启动与一键还原闭环" width="900">
</p>

- **专注增量，绝不与官中冲突**：不再维护数千条传统全量 UI 字典，仅作用于官方中文缺失或需润色的界面节点，体积轻量、加载零卡顿。
- **零常驻后台服务**：内置 `launch` 自愈启动命令与 Windows 桌面快捷方式生成（`shortcut`），仅在双击启动客户端前毫秒级校验版本并在官方升级后自动重注，启动完成后立即退出，不驻留后台进程。
- **模块化多语种接口**：首版专注将简体中文（`locales/zh-CN/`）打磨至母语级体验，同时通过 `locales/<locale>/manifest.json` 暴露标准多语种扩展接口，欢迎社区扩展繁体中文（`zh-TW`）、日语（`ja`）、韩语（`ko`）等语言包。

---

<a id="快速开始"></a>

## 快速开始

### 环境要求

- **Node.js >= 18**（Windows / macOS / Linux）
- 已在 Antigravity 客户端中启用官方中文（`Settings > Appearance > Language` → `简体中文`）

> [!TIP]
> **Windows 用户提示**：请始终以**普通用户权限**启动 Antigravity。若使用「以管理员身份运行」，UAC 提权环境可能隔离用户级代理变量与实验配置，导致官方 `Language` 设置项不可见。

### 安装与使用

```bash
git clone https://github.com/mitang-ai/antigravity-chinese-companion.git
cd antigravity-chinese-companion
npm install

# 安装官中增强伴侣（如客户端正在运行，会自动生成 staged 包，正常退出重开即生效）
node src/cli.js install

# （Windows 可选）在桌面创建「Antigravity Chinese Companion」自愈快捷方式
node src/cli.js shortcut
```

### 常用命令

| 命令 | 说明 |
| --- | --- |
| `node src/cli.js install [--locale zh-CN] [--path <dir\|app.asar>]` | 备份官方原版 `app.asar` 并注入增强伴侣 |
| `node src/cli.js restore [--path <dir\|app.asar>]` | 从原版备份逐字节无损还原至官方纯净状态 |
| `node src/cli.js status [--path <dir\|app.asar>]` | 查看客户端补丁状态、备份情况与可用语言包 |
| `node src/cli.js launch [--locale zh-CN]` | 自愈启动：检查官方是否更新覆盖，必要时自动重注后拉起客户端 |
| `node src/cli.js shortcut` | Windows 桌面生成零常驻自愈快捷方式 |
| `node src/cli.js clear-cache` | 清空插件详情与技能实时翻译持久化缓存 |
| `npm test` | 运行全量自动化单元测试（引擎、边界隔离、缓存与 ASAR 生命周期） |

---

<a id="语言包与多语种扩展"></a>

## 语言包与多语种扩展

项目采用清晰的分层目录结构，所有翻译数据均位于 `locales/<locale>/` 下：

```text
antigravity-chinese-companion/
├── src/
│   ├── cli.js                    # 跨平台安装、还原、状态与零常驻自愈启动器
│   ├── companion-runtime.js      # 轻量增量渲染运行时（斜杠指令/插件/官中润色/内容隔离）
│   ├── live-bridge-main.js       # 主进程受控实时翻译桥与原子持久化缓存
│   ├── locale-loader.js          # 多语种语言包发现与预热缓存加载器
│   └── shell-patch.js            # Electron 原生菜单、托盘与 Swarm/Apps 独立面板补丁器
├── locales/
│   └── zh-CN/                    # 首版精校简体中文语言包（欢迎按同结构 PR 扩展新语种）
│       ├── manifest.json         #   语言元数据与匹配前缀
│       ├── slash-commands.json   #   11 条系统内置斜杠命令精译
│       ├── builtin-skills.json   #   19 条官方内置技能精译
│       ├── native-gaps.json      #   官中未译英文补全词条与规则
│       ├── native-polish.json    #   官中术语统一与生硬译文润色表
│       ├── plugin-descriptions.json # 精选官方/合作伙伴插件母语级简介
│       └── native-shell.json     #   原生菜单、右键菜单、Swarm 与 Apps 词表
├── test/
│   └── companion.test.js         # 自动化测试套件（JSDOM 隔离边界 + 缓存 + ASAR 生命周期）
└── docs/assets/                  # 视觉与架构文档资源
```

欢迎参阅 [CONTRIBUTING.md](CONTRIBUTING.md) 提交术语校对建议或贡献新的语种包。

---

<a id="安全与隐私边界"></a>

## 安全与隐私边界

1. **内容零误伤红线**：用户对话消息（`user-input-step` / `user-message-content`）、智能体 Markdown 回复正文（`planner-response-text` / `data-markdown-root`）、Monaco 代码编辑器、终端输出（`.xterm`）、可编辑输入框、CSV 数据表格与工作区路径均处于严格保护边界内，绝不翻译、绝不篡改、绝不外发。
2. **实时翻译与自适应预热最小作用域**：受控实时翻译仅作用于插件市场卡片、插件详情页全页签（概览/技能/命令/UI 插件/MCP/钩子与弹窗，自动以 `⟦0⟧` 保护 `<code>`/`<kbd>`）以及 `/` 菜单中的技能与 MCP 描述；客户端启动后会在后台静默读取本机 `SKILL.md` / `commands/*.md` / `plugin.json` 的公开 `description` 元数据完成预热并水合至内存（亦支持 `node src/cli.js prewarm` 手动预热），译文缓存仅保存在本机 `~/.gemini/antigravity/companion-live-cache.json`。
3. **无损可逆备份**：每次首次注入均将官方纯净 `app.asar` 备份为 `app.asar.companion-orig.bak` 并记录 SHA-256 指纹；重复安装严格幂等，随时可通过 `node src/cli.js restore` 逐字节恢复官方原版。
4. **合规提示**：修改本地应用资源包可能受软件使用条款约束，请在了解风险的前提下仅用于个人本地界面体验优化。本项目与 Google LLC 无隶属关系。

---

## 开源许可

本项目采用 [MIT License](LICENSE) 开源许可协议。
