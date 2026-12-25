'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { JSDOM } = require('jsdom');
const asar = require('@electron/asar');

const { listAvailableLocales, loadLocalePack, buildPrewarmLiveCache } = require('../src/locale-loader');
const {
  createCompanionEngine,
  startCompanionRuntime,
  extractInlineTemplate,
  applyInlineTemplate,
  needsLiveTranslation
} = require('../src/companion-runtime');
const {
  createLiveBridgeService,
  discoverLocalExtensionDescriptions,
  extractFrontmatterDescription
} = require('../src/live-bridge-main');
const { patchMenuFileContent, stripCompanionBlock, SHELL_MARKER_START } = require('../src/shell-patch');
const { installCompanion, restoreCompanion, getStatus, isAsarPatched } = require('../src/cli');

function sha256(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

test('locale loader discovers zh-CN and produces complete structured pack', () => {
  const locales = listAvailableLocales();
  assert.ok(locales.some(l => l.id === 'zh-CN'));
  const pack = loadLocalePack('zh-CN');
  assert.equal(pack.locale, 'zh-CN');
  assert.ok(Object.keys(pack.slashCommands).length >= 11);
  assert.ok(Object.keys(pack.builtinSkills).length >= 19);
  assert.ok(Object.keys(pack.nativeGaps.exact).length >= 20);
  assert.ok(Object.keys(pack.nativePolish.exact).length >= 7);
  assert.ok(Object.keys(pack.pluginDescriptions).length >= 20);

  const prewarm = buildPrewarmLiveCache(pack);
  assert.ok(Object.keys(prewarm).length >= 35);
});

test('engine polishes native zh-CN terminology and fills untranslated English gaps', () => {
  const pack = loadLocalePack('zh-CN');
  const engine = createCompanionEngine(pack);

  // Terminology polish
  assert.equal(engine.translateUiLeaf('子代理'), '子智能体');
  assert.equal(engine.translateUiLeaf('停止子代理'), '停止子智能体');
  assert.equal(engine.translateUiLeaf('打开子代理：Code Reviewer'), '打开子智能体：Code Reviewer');
  assert.equal(engine.translateUiLeaf('针对所选内容提出侧边问题'), '针对选中内容发起旁路提问');

  // Missing English gaps
  assert.equal(engine.translateUiLeaf('Loading PDF viewer'), '正在加载 PDF 查看器');
  assert.equal(engine.translateUiLeaf('Default Plugins'), '默认插件');
  assert.equal(engine.translateUiLeaf('Enjoy the reset!'), '尽享全新额度！');
  assert.equal(
    engine.translateUiLeaf('Billing is not enabled for your organization. Please ask your administrator to review billing in the Gemini Admin Console at https://admin.google.com.'),
    '您的组织尚未启用计费功能，请联系管理员前往 Gemini 管理控制台（https://admin.google.com）检查结算设置。'
  );
  assert.equal(engine.translateUiLeaf('3 results'), '共 3 条结果');
});

test('DOM runtime enhances slash commands, plugins, and native gaps while protecting user content and code', async () => {
  const pack = loadLocalePack('zh-CN');
  const dom = new JSDOM(`<!doctype html><html lang="zh-CN"><body>
    <div id="ui-polish"><span>子代理</span><span>Loading PDF viewer</span></div>
    <div data-testid="user-input-step"><span>子代理</span><span>Loading PDF viewer</span></div>
    <div data-testid="planner-response-text"><div data-markdown-root class="prose"><p>子代理</p><p>Loading PDF viewer</p></div></div>
    <div class="monaco-editor"><div class="view-line"><span>Loading PDF viewer</span></div></div>
    <pre><code>Default Plugins</code></pre>
    <div data-mention-menu role="listbox">
      <div role="option">
        <span data-testid="menu-option-label">/goal</span>
        <span id="slash-goal" data-testid="menu-option-description">Run until the specified goal is completely finished.</span>
      </div>
      <div role="option">
        <span data-testid="menu-option-label">/memory</span>
        <span id="slash-memory" data-testid="menu-option-description">Review, understand, update, or delete what the agent remembers across chats.</span>
      </div>
      <div role="option">
        <span data-testid="menu-option-label">/custom-skill</span>
        <span id="slash-custom" data-testid="menu-option-description">Automate custom deployment steps for staging clusters.</span>
      </div>
    </div>
    <div data-testid="customization-card">
      <div id="plugin-card" class="text-sm text-muted-foreground truncate">Search, read, draft, and send emails in Gmail.</div>
    </div>
    <div data-testid="plugin-detail">
      <p id="detail-p">Run <code>npm test</code> before opening a PR.</p>
    </div>
  </body></html>`);

  const { window } = dom;
  const { document } = window;

  // Attach verified React Fiber to /goal
  const goalDesc = document.getElementById('slash-goal');
  goalDesc.__reactFiber$test = {
    return: {
      memoizedProps: {
        item: { item: { scopeItem: { case: 'slashCommand', value: { info: { type: 1, name: 'goal' } } } } }
      }
    }
  };

  const mockBridge = {
    async translateBatch(texts) {
      const translations = {};
      for (const t of texts) {
        if (t === 'Automate custom deployment steps for staging clusters.') {
          translations[t] = '自动执行预发布集群的自定义部署步骤。';
        } else if (t === 'Run ⟦0⟧ before opening a PR.') {
          translations[t] = '在提交 PR 前先运行 ⟦0⟧。';
        }
      }
      return { translations };
    }
  };

  const controller = startCompanionRuntime({ window, document, pack, bridge: mockBridge });
  await new Promise(resolve => setTimeout(resolve, 120));

  // Protected UI leaves enhanced
  assert.deepEqual(
    Array.from(document.querySelectorAll('#ui-polish span')).map(el => el.textContent),
    ['子智能体', '正在加载 PDF 查看器']
  );

  // User content, planner prose, Monaco editor, and code blocks remain 100% untouched
  assert.deepEqual(
    Array.from(document.querySelectorAll('[data-testid="user-input-step"] span')).map(el => el.textContent),
    ['子代理', 'Loading PDF viewer']
  );
  assert.deepEqual(
    Array.from(document.querySelectorAll('[data-markdown-root] p')).map(el => el.textContent),
    ['子代理', 'Loading PDF viewer']
  );
  assert.equal(document.querySelector('.monaco-editor .view-line span').textContent, 'Loading PDF viewer');
  assert.equal(document.querySelector('pre code').textContent, 'Default Plugins');

  // Slash commands & skills translated cleanly
  assert.equal(document.getElementById('slash-goal').textContent, '持续自动推进，直到指定目标彻底完成。');
  assert.equal(document.getElementById('slash-memory').textContent, '跨会话记忆管理：查看、理解、更新或删除智能体在不同对话间保留的长期记忆内容。');
  assert.equal(document.getElementById('slash-custom').textContent, '自动执行预发布集群的自定义部署步骤。');

  // Plugin summary card translated
  assert.equal(document.getElementById('plugin-card').textContent, '在 Gmail 中检索、阅读、起草并发送电子邮件。');

  // Plugin detail preserves inline <code> tag via ⟦0⟧ placeholder
  const detailP = document.getElementById('detail-p');
  assert.equal(detailP.textContent, '在提交 PR 前先运行 npm test。');
  assert.equal(detailP.querySelector('code').textContent, 'npm test');

  controller.stop();
});

test('plugin detail translates all sections completely, recovers on React reuse, and hides floating bar on chat switch', async () => {
  const pack = loadLocalePack('zh-CN');
  const dom = new JSDOM(`<!doctype html><html lang="zh-CN"><body>
    <div id="app">
      <div data-testid="plugin-detail">
        <p id="header-desc" class="text-muted-foreground leading-relaxed">Search, upload, download, and share files.</p>
        <div data-testid="plugin-suggested-prompt-list">
          <button data-testid="plugin-suggested-prompt-row"><span class="truncate">Find last quarter's budget and share it with Alex</span></button>
          <button data-testid="plugin-suggested-prompt-row"><span class="truncate">Move this week's design exports into the Launch folder</span></button>
          <button data-testid="plugin-suggested-prompt-row"><span class="truncate">Download the Q3 report as a PDF</span></button>
        </div>
        <div id="overview-body">
          <p id="overview-p">Find and organize your Google Drive. Search across your files, tidy up folders, share them with the right people, and download or export them as PDF, CSV, or Markdown.</p>
        </div>
        <div id="commands-list">
          <div>
            <span data-testid="doc-row-title">/gdrive</span>
            <span id="cmd-desc" class="text-muted-foreground">Browse, search, and manage Google Drive files and folders.</span>
          </div>
        </div>
        <div id="ui-plugins-tab">
          <button type="button" class="flex items-center gap-2">
            <span id="ui-plugin-title-1" class="font-medium truncate">Android Compose Preview</span>
            <span id="ui-plugin-desc-1" class="text-muted-foreground truncate">Renders Jetpack Compose previews with \`android preview\` and shows them in a pane.</span>
          </button>
          <button type="button" class="flex items-center gap-2">
            <span id="ui-plugin-title-2" class="font-medium truncate">Android Device Hub</span>
            <span id="ui-plugin-desc-2" class="text-muted-foreground truncate">Sidecar for managing Android Virtual Devices (list, start, stop, create, remove) via the android CLI.</span>
          </button>
        </div>
        <div data-markdown-root>
          <p id="md-p">Run <code>/gdrive search</code> to locate files quickly.</p>
        </div>
        <footer>
          <dd data-testid="plugin-detail-footer-author">Android Developer Tools Team</dd>
          <dd data-testid="plugin-detail-footer-version">0.0.13</dd>
        </footer>
      </div>
      <div role="dialog" id="sidecar-modal">
        <p id="sidecar-modal-desc" class="text-muted-foreground">Inspect live Android Compose preview frames without leaving the workspace.</p>
      </div>
    </div>
  </body></html>`);

  const { window } = dom;
  const { document } = window;
  const translationsMap = {
    'Search, upload, download, and share files.': '搜索、上传、下载和共享文件。',
    "Find last quarter's budget and share it with Alex": '查找上季度的预算并与 Alex 分享',
    "Move this week's design exports into the Launch folder": '将本周的设计导出移至 Launch 文件夹中',
    'Download the Q3 report as a PDF': '下载 PDF 格式的第三季度报告',
    'Find and organize your Google Drive. Search across your files, tidy up folders, share them with the right people, and download or export them as PDF, CSV, or Markdown.': '查找并整理您的 Google 云端硬盘。搜索文件、整理文件夹、与合适的人共享，以及下载或导出为 PDF、CSV 或 Markdown。',
    'Browse, search, and manage Google Drive files and folders.': '浏览、搜索和管理 Google 云端硬盘文件和文件夹。',
    'Renders Jetpack Compose previews with `android preview` and shows them in a pane.': '使用 `android preview` 渲染 Jetpack Compose 预览并在侧边面板中展示。',
    'Sidecar for managing Android Virtual Devices (list, start, stop, create, remove) via the android CLI.': '用于通过 android CLI 管理 Android 虚拟设备（列表、启动、停止、创建、删除）的辅助侧边服务。',
    'Inspect live Android Compose preview frames without leaving the workspace.': '无需离开工作区即可实时查看 Android Compose 预览画面。',
    'Run ⟦0⟧ to locate files quickly.': '运行 ⟦0⟧ 快速定位文件。',
    'Inspect repository pull requests and review comments.': '检查仓库 Pull Request 及代码评审意见。'
  };

  const mockBridge = {
    async getState() { return { config: { enabled: true }, stats: { cacheCount: 8 } }; },
    async setConfig(cfg) { return { config: cfg }; },
    async translateBatch(texts) {
      const translations = {};
      for (const t of texts) {
        if (translationsMap[t]) translations[t] = translationsMap[t];
      }
      return { translations, cacheSize: Object.keys(translationsMap).length };
    }
  };

  const controller = startCompanionRuntime({ window, document, pack, bridge: mockBridge });
  await new Promise(resolve => setTimeout(resolve, 150));

  // Every single section in plugin-detail must be translated completely (curated static pack takes priority for header intro)
  assert.equal(document.getElementById('header-desc').textContent, '在 Google Drive 中检索、上传、下载并分享云端文件。');
  assert.deepEqual(
    Array.from(document.querySelectorAll('[data-testid="plugin-suggested-prompt-row"]')).map(el => el.textContent),
    [
      '查找上季度的预算并与 Alex 分享',
      '将本周的设计导出移至 Launch 文件夹中',
      '下载 PDF 格式的第三季度报告'
    ]
  );
  assert.equal(
    document.getElementById('overview-p').textContent,
    translationsMap['Find and organize your Google Drive. Search across your files, tidy up folders, share them with the right people, and download or export them as PDF, CSV, or Markdown.']
  );
  assert.equal(document.querySelector('[data-testid="doc-row-title"]').textContent, '/gdrive');
  assert.equal(document.getElementById('cmd-desc').textContent, '浏览、搜索和管理 Google 云端硬盘文件和文件夹。');
  // UI Plugins tab: titles stay intact, descriptions translate completely
  assert.equal(document.getElementById('ui-plugin-title-1').textContent, 'Android Compose Preview');
  assert.equal(document.getElementById('ui-plugin-desc-1').textContent, '使用 `android preview` 渲染 Jetpack Compose 预览并在侧边面板中展示。');
  assert.equal(document.getElementById('ui-plugin-title-2').textContent, 'Android Device Hub');
  assert.equal(document.getElementById('ui-plugin-desc-2').textContent, '用于通过 android CLI 管理 Android 虚拟设备（列表、启动、停止、创建、删除）的辅助侧边服务。');
  // Plugin sub-item dialog without doc-row-modal also translates
  assert.equal(document.getElementById('sidecar-modal-desc').textContent, '无需离开工作区即可实时查看 Android Compose 预览画面。');
  assert.equal(document.getElementById('md-p').textContent, '运行 /gdrive search 快速定位文件。');
  assert.equal(document.getElementById('md-p').querySelector('code').textContent, '/gdrive search');
  assert.equal(document.querySelector('[data-testid="plugin-detail-footer-author"]').textContent, 'Android Developer Tools Team');
  assert.equal(document.querySelector('[data-testid="plugin-detail-footer-version"]').textContent, '0.0.13');

  // Floating bar appears in plugin detail and toggles original/translated losslessly
  const bar = document.getElementById('agy-companion-translate-bar');
  assert.ok(bar);
  assert.equal(bar.style.display, 'flex');
  controller.setShowOriginalInDetail(true);
  assert.equal(document.getElementById('overview-p').textContent, 'Find and organize your Google Drive. Search across your files, tidy up folders, share them with the right people, and download or export them as PDF, CSV, or Markdown.');
  assert.equal(document.querySelectorAll('[data-testid="plugin-suggested-prompt-row"]')[2].textContent, 'Download the Q3 report as a PDF');
  controller.setShowOriginalInDetail(false);
  assert.equal(document.querySelectorAll('[data-testid="plugin-suggested-prompt-row"]')[2].textContent, '下载 PDF 格式的第三季度报告');

  // React reuses the overview paragraph for a different plugin -> must re-translate
  document.getElementById('overview-p').textContent = 'Inspect repository pull requests and review comments.';
  controller.scanNow();
  await new Promise(resolve => setTimeout(resolve, 120));
  assert.equal(document.getElementById('overview-p').textContent, '检查仓库 Pull Request 及代码评审意见。');

  // Real layout positioning: centered inside detail pane, and hides if chat composer overlaps
  document.body.getBoundingClientRect = () => ({ left: 0, top: 0, right: 1400, bottom: 900, width: 1400, height: 900 });
  Object.defineProperty(window, 'innerWidth', { value: 1400, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 900, configurable: true });
  const detail = document.querySelector('[data-testid="plugin-detail"]');
  detail.getBoundingClientRect = () => ({ left: 260, top: 48, right: 1200, bottom: 880, width: 940, height: 832 });
  controller.scanNow();
  assert.equal(bar.style.display, 'flex');
  assert.equal(bar.style.left, '730px');

  const composer = document.createElement('div');
  composer.setAttribute('data-lexical-editor', 'true');
  composer.getBoundingClientRect = () => ({ left: 320, top: 760, right: 1120, bottom: 840, width: 800, height: 80 });
  document.getElementById('app').appendChild(composer);
  controller.scanNow();
  assert.equal(bar.style.display, 'none');

  // Unmount plugin-detail (navigate back to chat) -> bar stays hidden
  document.getElementById('app').innerHTML = '<div data-testid="chat-view"><div data-lexical-editor="true"></div><button>Send</button></div>';
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.equal(bar.style.display, 'none');

  controller.stop();
});

test('inline token extraction preserves code elements and needsLiveTranslation filters CJK/URLs', () => {
  const dom = new JSDOM('<p id="p">Use <code>--locale zh-CN</code> to switch.</p>');
  const p = dom.window.document.getElementById('p');
  const { template, tokens } = extractInlineTemplate(p);
  assert.equal(template, 'Use ⟦0⟧ to switch.');
  assert.equal(tokens.length, 1);
  applyInlineTemplate(p, '使用 ⟦0⟧ 进行切换。', tokens, dom.window.document);
  assert.equal(p.textContent, '使用 --locale zh-CN 进行切换。');
  assert.equal(p.querySelector('code').textContent, '--locale zh-CN');

  assert.equal(needsLiveTranslation('Configure your workspace'), true);
  assert.equal(needsLiveTranslation('https://antigravity.google/docs'), false);
  assert.equal(needsLiveTranslation('已翻译为流畅中文界面'), false);
});

test('live bridge service caches translations atomically and serves hits offline', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-companion-cache-'));
  const cachePath = path.join(tmpDir, 'cache.json');
  let networkCalls = 0;

  try {
    const svc = createLiveBridgeService({
      cachePath,
      targetLang: 'zh-CN',
      async fetchFn() {
        networkCalls++;
        return { ok: true, async json() { return ['自动生成文档摘要']; } };
      }
    });

    const r1 = await svc.translateBatch(['Auto-generate document summaries']);
    assert.equal(r1.translations['Auto-generate document summaries'], '自动生成文档摘要');
    assert.equal(networkCalls, 1);

    // Reload from disk with no network fetch function -> must hit persisted cache
    const svcOffline = createLiveBridgeService({ cachePath, fetchFn: null });
    const r2 = await svcOffline.translateBatch(['Auto-generate document summaries']);
    assert.equal(r2.translations['Auto-generate document summaries'], '自动生成文档摘要');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('adaptive slash engine auto-discovers user skills/commands/plugins, prewarms cache, hydrates 0ms hits, and preserves highlight spans', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-adaptive-slash-'));
  const cachePath = path.join(tmpDir, 'cache.json');
  const configPath = path.join(tmpDir, 'config.json');
  const skillsRoot = path.join(tmpDir, 'user-skills');
  const pluginsRoot = path.join(tmpDir, 'user-plugins');

  try {
    fs.mkdirSync(path.join(skillsRoot, 'my-k8s-helper'), { recursive: true });
    fs.writeFileSync(path.join(skillsRoot, 'my-k8s-helper', 'SKILL.md'), [
      '---',
      'name: my-k8s-helper',
      'description: >',
      '  Inspect Kubernetes pods and deploy manifests with `kubectl`.',
      '---',
      '# Body ignored'
    ].join('\n'), 'utf8');

    fs.mkdirSync(path.join(pluginsRoot, 'acme-db', 'commands'), { recursive: true });
    fs.writeFileSync(path.join(pluginsRoot, 'acme-db', 'commands', 'migrate.md'), [
      '---',
      'description: "Run database schema migrations safely across staging and production."',
      '---'
    ].join('\n'), 'utf8');
    fs.mkdirSync(path.join(pluginsRoot, 'acme-db', '.claude-plugin'), { recursive: true });
    fs.writeFileSync(path.join(pluginsRoot, 'acme-db', '.claude-plugin', 'plugin.json'), JSON.stringify({
      name: 'acme-db',
      description: 'Query and inspect PostgreSQL databases directly from Antigravity.'
    }), 'utf8');

    // 1. YAML frontmatter extraction & local metadata discovery
    assert.equal(
      extractFrontmatterDescription('---\ndescription: "Quick single line."\n---\nbody'),
      'Quick single line.'
    );
    const discovered = discoverLocalExtensionDescriptions({ scanRoots: [skillsRoot, pluginsRoot] });
    assert.equal(discovered.length, 3);

    // 2. Background prewarm translates user's own skills/commands/plugins and persists backtick-stripped aliases
    const svc = createLiveBridgeService({
      cachePath,
      configPath,
      targetLang: 'zh-CN',
      async fetchFn(url) {
        const u = new URL(url);
        const qs = u.searchParams.getAll('q');
        return { ok: true, async json() { return qs.map(q => '自动译：' + q); } };
      }
    });
    const pushedBatches = [];
    const prewarmRes = await svc.prewarmLocalExtensions({
      scanRoots: [skillsRoot, pluginsRoot],
      chunkDelayMs: 0,
      onBatchTranslated: entries => pushedBatches.push(entries)
    });
    assert.equal(prewarmRes.discovered, 3);
    assert.equal(prewarmRes.translated, 3);
    assert.ok(pushedBatches.length >= 1);

    const state = svc.getState();
    assert.ok(state.preloadedEntries['Inspect Kubernetes pods and deploy manifests with `kubectl`.']);
    assert.ok(state.preloadedEntries['Inspect Kubernetes pods and deploy manifests with kubectl.']);

    // 3. Renderer hydrates preloadedEntries -> 0ms synchronous hit (zero translateBatch calls for prewarmed skills!)
    //    AND unseen dynamic MCP prompt translates on-demand while preserving search-highlight <span> nodes!
    const pack = loadLocalePack('zh-CN');
    const dom = new JSDOM(`<!doctype html><html><body>
      <div data-mention-menu role="listbox">
        <div role="option">
          <span data-testid="menu-option-label">/my-k8s-helper</span>
          <span id="prewarmed-skill" data-testid="menu-option-description" dir="auto"><span>Inspect </span><span class="font-semibold">Kubernetes</span><span> pods and deploy manifests with kubectl.</span></span>
        </div>
        <div role="option">
          <span data-testid="menu-option-label">/mcp-live-query</span>
          <span id="dynamic-mcp" data-testid="menu-option-description" dir="auto"><span>Execute </span><span class="font-semibold">GraphQL</span><span> introspection against live API.</span></span>
        </div>
        <div role="option">
          <span data-testid="menu-option-label">src/index.ts</span>
          <span id="rtl-file" data-testid="menu-option-description" dir="rtl">src/server/index.ts</span>
        </div>
      </div>
    </body></html>`);

    const batchCalls = [];
    const bridge = {
      async getState() { return state; },
      async translateBatch(texts) {
        batchCalls.push(...texts);
        return {
          translations: {
            'Execute GraphQL introspection against live API.': '针对线上 API 执行 GraphQL 结构自省。'
          }
        };
      }
    };

    const controller = startCompanionRuntime({ window: dom.window, document: dom.window.document, pack, bridge });
    await new Promise(resolve => setTimeout(resolve, 120));

    const prewarmedEl = dom.window.document.getElementById('prewarmed-skill');
    assert.equal(prewarmedEl.textContent, '自动译：Inspect Kubernetes pods and deploy manifests with `kubectl`.');
    assert.equal(prewarmedEl.querySelectorAll('span').length, 3, 'React search-highlight spans MUST be preserved');
    assert.ok(!batchCalls.some(t => t.includes('Kubernetes')), 'Prewarmed user skill MUST hit hydrated memory cache with 0 network calls');

    const dynamicMcpEl = dom.window.document.getElementById('dynamic-mcp');
    assert.equal(dynamicMcpEl.textContent, '针对线上 API 执行 GraphQL 结构自省。');
    assert.equal(dynamicMcpEl.querySelectorAll('span').length, 3, 'Dynamic MCP prompt MUST preserve highlight spans');

    assert.equal(dom.window.document.getElementById('rtl-file').textContent, 'src/server/index.ts');
    controller.stop();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('native menu patcher replaces only exact label strings and stripCompanionBlock is reversible', () => {
  const src = `const menu = [{ label: "Zoom In" }, { label: 'New Window' }, { label: "Custom" }];`;
  const patched = patchMenuFileContent(src, { 'Zoom In': '放大', 'New Window': '新建窗口' });
  assert.ok(patched.includes('label: "放大"'));
  assert.ok(patched.includes('label: "新建窗口"'));
  assert.ok(patched.includes('label: "Custom"'));

  const combined = `console.log(1);\n${SHELL_MARKER_START}\nconsole.log(2);\n/* AGY_COMPANION_SHELL_END */\n`;
  assert.equal(stripCompanionBlock(combined), 'console.log(1);\n');
});

test('ASAR lifecycle: install, idempotent reinstall, and byte-exact restore', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-companion-asar-'));
  const unpackSrc = path.join(tmpRoot, 'src-app');
  const resDir = path.join(tmpRoot, 'resources');
  const asarPath = path.join(resDir, 'app.asar');

  try {
    fs.mkdirSync(path.join(unpackSrc, 'dist'), { recursive: true });
    fs.mkdirSync(resDir, { recursive: true });
    fs.writeFileSync(path.join(unpackSrc, 'package.json'), JSON.stringify({ name: 'antigravity', version: '2.43.1' }), 'utf8');
    fs.writeFileSync(path.join(unpackSrc, 'dist', 'preload.js'), 'console.log("orig preload");\n', 'utf8');
    fs.writeFileSync(path.join(unpackSrc, 'dist', 'main.js'), 'console.log("orig main");\n', 'utf8');
    fs.writeFileSync(path.join(unpackSrc, 'dist', 'menu.js'), 'const m = [{ label: "Zoom In" }, { label: "Docs" }];\n', 'utf8');
    await asar.createPackageWithOptions(unpackSrc, asarPath, { unpackDir: undefined });

    const origSha = sha256(asarPath);
    assert.equal(isAsarPatched(asarPath), false);

    // 1. First install
    const res1 = await installCompanion({ customPath: asarPath, locale: 'zh-CN' });
    assert.equal(res1.status, 'installed');
    assert.equal(isAsarPatched(asarPath), true);
    const sha1 = sha256(asarPath);
    assert.notEqual(sha1, origSha);

    const patchedMenu = asar.extractFile(asarPath, 'dist/menu.js').toString('utf8');
    assert.ok(patchedMenu.includes('"放大"'));
    assert.ok(patchedMenu.includes('"官方文档"'));

    // 2. Idempotent reinstall (must not pollute backup or duplicate blocks)
    const res2 = await installCompanion({ customPath: asarPath, locale: 'zh-CN' });
    assert.equal(res2.status, 'installed');
    assert.equal(sha256(asarPath), sha1);

    const status = getStatus({ customPath: asarPath });
    assert.equal(status.patched, true);
    assert.equal(status.hasBackup, true);

    // 3. Byte-exact restore to original ASAR
    const resRestore = restoreCompanion({ customPath: asarPath });
    assert.equal(resRestore.status, 'restored');
    assert.equal(isAsarPatched(asarPath), false);
    assert.equal(sha256(asarPath), origSha);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
