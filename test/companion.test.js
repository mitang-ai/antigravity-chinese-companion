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
const { createLiveBridgeService } = require('../src/live-bridge-main');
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
