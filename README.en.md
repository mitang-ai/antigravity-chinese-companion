<div align="center">

<p>
  <img src="docs/assets/overview-sketch.jpg" alt="Antigravity Chinese Companion — Incremental Localization & Privacy Guardrail Overview" width="900">
</p>

# Antigravity Chinese Companion

**Lightweight Enhancement Companion for Google Antigravity's Native Simplified Chinese Mode**

<p>
  <a href="https://github.com/mitang-ai/antigravity-chinese-companion/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/mitang-ai/antigravity-chinese-companion/ci.yml?branch=main&amp;label=CI&amp;logo=github" alt="CI Status"></a>
  <img src="https://img.shields.io/badge/Version-v1.2.0-2563eb" alt="Version v1.2.0">
  <img src="https://img.shields.io/badge/Target-Antigravity_2.43.1%2B-10b981" alt="Targets Antigravity 2.43.1+">
  <img src="https://img.shields.io/badge/Locale-zh--CN_(Extensible)-7c3aed" alt="Simplified Chinese with Extensible Locale API">
  <img src="https://img.shields.io/badge/Node.js-%3E%3D18-0d9488?logo=node.js&amp;logoColor=white" alt="Node.js 18+">
  <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-475569" alt="Supported Platforms">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-64748b" alt="MIT License"></a>
</p>

<p>
  <a href="README.md">简体中文</a> ·
  <a href="README.en.md"><strong>English</strong></a> ·
  <a href="#why-a-companion">Why a Companion</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#locale-architecture">Locale Architecture</a> ·
  <a href="#privacy--safety-guardrails">Privacy &amp; Safety</a>
</p>

</div>

> [!IMPORTANT]
> **Source-Only & Reversible**: This repository distributes open-source scripts and curated locale files only — **never proprietary binaries (`app.asar`)**. A SHA-256 verified backup of the original `app.asar` is preserved before patching and can be restored byte-for-byte at any time.

---

<a id="why-a-companion"></a>

## Why a Companion?

Starting with Google Antigravity `2.43+`, official Simplified Chinese is available under `Settings > Appearance > Language`. However, several high-frequency surfaces remain untranslated or awkwardly phrased in the built-in catalog:

| Surface | Official Native `zh-CN` State | Antigravity Chinese Companion |
| --- | --- | --- |
| **1. Built-in `/` Slash Commands** | `/goal`, `/compact`, `/plan`, `/grill-me`, `/teamwork`, `/learn`, `/boost`, `/btw`, etc. remain in English | **Curated idiomatic Chinese** for all 11 built-in system commands with React Fiber verification |
| **2. Built-in & Plugin Skills** | `/swarm`, `/theme`, `/plugin`, `/automation`, `/memory`, `/conversations` and third-party skills remain in English | **19 curated built-in skill translations** prewarmed locally, plus controlled on-demand live translation for third-party skills |
| **3. Plugin Marketplace & Details** | Marketplace card summaries and plugin detail pages are not covered by `i18n/zh-CN.json` | **Curated summaries** for popular official/partner plugins + controlled live translation for detail pages (`⟦0⟧` inline code protection) |
| **4. Untranslated Strings & Term Drift** | 30+ strings remain English (`Loading PDF viewer`, `Default Plugins`, `Enjoy the reset!`, etc.), while `Subagent/Agent` is inconsistently rendered as network-style `子代理 / 代理` | **O(1) incremental gap fill & polish**: fills untranslated UI strings and aligns terminology to `子智能体 / 智能体` and `旁路提问` |
| **5. Native Desktop Shell & Isolated Frames** | Electron menus, tray items, Swarm board, and Google Cloud Apps `blob:` frames remain English | **Localized native menus, tray labels, and isolated `blob:` frames** |

---

<a id="architecture"></a>

## Architecture

<p align="center">
  <img src="docs/assets/workflow-sketch.jpg" alt="Antigravity Chinese Companion — Zero-Daemon Self-Healing Launch & One-Click Restore Loop" width="900">
</p>

- **Incremental by Design**: Built specifically to work alongside Antigravity's native localization without carrying legacy full-UI dictionaries.
- **Zero Background Daemons**: `node src/cli.js launch` (and the optional Windows desktop shortcut) checks `app.asar` integrity once before startup, auto-reapplies after upstream client updates, launches Antigravity with standard user privileges, and exits immediately.
- **Extensible Multi-Locale Structure**: Focused first on delivering polished `zh-CN` quality while providing a clean `locales/<locale>/manifest.json` structure ready for community contributions (`zh-TW`, `ja`, `ko`, etc.).

---

<a id="quick-start"></a>

## Quick Start

### Prerequisites

- **Node.js >= 18** (Windows / macOS / Linux)
- Official Simplified Chinese enabled in Antigravity (`Settings > Appearance > Language` → `简体中文`)

> [!TIP]
> **Windows Note**: Always launch Antigravity with **standard user privileges**. Launching elevated via "Run as Administrator" can isolate user-scoped proxy environment variables and experiment state, hiding the built-in `Language` selector.

### Installation

```bash
git clone https://github.com/mitang-ai/antigravity-chinese-companion.git
cd antigravity-chinese-companion
npm install

# Install the companion (stages safely if Antigravity is currently running)
node src/cli.js install

# (Windows optional) Create a zero-daemon self-healing desktop shortcut
node src/cli.js shortcut
```

### CLI Commands

| Command | Description |
| --- | --- |
| `node src/cli.js install [--locale zh-CN] [--path <dir\|app.asar>]` | Back up original `app.asar` and apply companion layers |
| `node src/cli.js restore [--path <dir\|app.asar>]` | Byte-exact restoration to the pristine official `app.asar` |
| `node src/cli.js status [--path <dir\|app.asar>]` | Inspect patch status, backup presence, and available locales |
| `node src/cli.js launch [--locale zh-CN]` | Check for upstream updates, re-apply if needed, and start Antigravity |
| `node src/cli.js shortcut` | Create a Windows self-healing desktop launcher shortcut |
| `node src/cli.js clear-cache` | Clear the persisted local live-translation cache |
| `npm test` | Run the full automated unit & ASAR lifecycle test suite |

---

<a id="locale-architecture"></a>

## Locale Architecture

```text
antigravity-chinese-companion/
├── src/
│   ├── cli.js                    # Cross-platform installer, restorer & zero-daemon launcher
│   ├── companion-runtime.js      # Incremental renderer runtime & strict content boundaries
│   ├── live-bridge-main.js       # Main-process live translation bridge & atomic disk cache
│   ├── locale-loader.js          # Multi-locale loader & prewarm cache builder
│   └── shell-patch.js            # Native menu, tray & Swarm/Apps blob frame patcher
├── locales/
│   └── zh-CN/                    # Curated Simplified Chinese pack (extensible to new locales)
│       ├── manifest.json
│       ├── slash-commands.json
│       ├── builtin-skills.json
│       ├── native-gaps.json
│       ├── native-polish.json
│       ├── plugin-descriptions.json
│       └── native-shell.json
├── test/
│   └── companion.test.js         # Automated runtime, boundary, cache & ASAR lifecycle tests
└── docs/assets/                  # Visual banner and vector architecture diagram
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines on refining translations or adding new locales.

---

<a id="privacy--safety-guardrails"></a>

## Privacy & Safety Guardrails

1. **Strict Content Isolation**: User chat messages, Markdown prose (`data-markdown-root`), Monaco code editors, terminals (`.xterm`), editable inputs, CSV data cells, and workspace file paths are never translated, modified, or transmitted.
2. **Scoped Live Translation & Adaptive Prewarming**: Only plugin cards, all plugin detail tabs & modals (with `⟦0⟧` inline code protection), and `/` slash skill/MCP descriptions may query the translation bridge. At idle startup, the main process reads only public `description` metadata from locally installed `SKILL.md` / `commands/*.md` / `plugin.json` files to prewarm and hydrate the local cache (or on demand via `node src/cli.js prewarm`) at `~/.gemini/antigravity/companion-live-cache.json`.
3. **Byte-Exact Backup & Restore**: Original `app.asar` is saved as `app.asar.companion-orig.bak` with SHA-256 verification. Re-running `install` is idempotent, and `restore` returns the client to its exact original bytes.
4. **Notice**: Patching local application archives may be subject to upstream terms of service. Use at your own discretion for local localization enhancement. Not affiliated with Google LLC.

---

## License

Released under the [MIT License](LICENSE).
