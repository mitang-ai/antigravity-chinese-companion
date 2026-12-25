'use strict';

/**
 * Antigravity Chinese Companion - Renderer Runtime
 *
 * Designed specifically to complement Antigravity's native localization:
 * 1. Never fights native localized UI; operates as a focused incremental layer.
 * 2. Strictly isolates user chat content, Markdown prose, code blocks, Monaco editor,
 *    terminals, editable inputs, and file paths.
 * 3. Provides 4 targeted layers:
 *    - Native zh-CN gap fill & terminology polish (e.g. Subagent "子代理" -> "子智能体")
 *    - Built-in /slash command & built-in skill natural localization (React Fiber verified)
 *    - Curated official & partner plugin card descriptions
 *    - Complete controlled live translation for plugin detail pages & unlisted slash skills
 *      (header intros, suggested prompt rows, commands/skills/agents rows, overview paragraphs,
 *      and Markdown blocks with inline code token protection ⟦0⟧), plus an anti-overlap
 *      floating toggle bar anchored inside the visible plugin-detail panel.
 */
(function (root) {
  if (!root) {
    root = typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this);
  }

  const hasOwn = Object.prototype.hasOwnProperty;

  const PROTECTED_TAGS = {
    CODE: 1, PRE: 1, SCRIPT: 1, STYLE: 1, TEXTAREA: 1, INPUT: 1, NOSCRIPT: 1, SVG: 1, MATH: 1
  };

  const PROTECTED_ANCESTOR_SELECTOR = [
    'code', 'pre', 'textarea', 'input', 'script', 'style',
    '.monaco-editor', '.view-lines', '.view-line', '.xterm', '.terminal', '.hljs', '.code-block',
    '[contenteditable="true"]', '[contenteditable=""]', '[contenteditable="plaintext-only"]',
    '[data-ag-localization-skip]', '[data-companion-skip]',
    '[data-testid="user-input-step"]', '[data-testid="user-message-content"]',
    '[data-testid="planner-response-text"]', '[data-markdown-root]',
    '.prose', '.markdown', '.markdown-body', '.markdown-content',
    '[data-testid="csv-scroll-viewport"]', '[data-testid="workspace-trust-folder"]'
  ].join(', ');

  const INLINE_TOKEN_TAGS = { CODE: 1, KBD: 1, SAMP: 1, VAR: 1, IMG: 1, SVG: 1 };
  const DETAIL_BLOCK_SELECTOR = 'h1, h2, h3, h4, h5, h6, p, li, td, th, blockquote, summary';
  const DETAIL_NESTED_BLOCK_SELECTOR = 'p, h1, h2, h3, h4, h5, h6, blockquote, ul, ol, table';
  const DETAIL_EXCLUDED_SELECTOR = 'pre, code, kbd, samp, svg, [data-ag-localization-skip], [data-companion-skip], [data-testid="plugin-detail-footer-author"], [data-testid="plugin-detail-footer-version"], [data-testid="third-party-tools-disclaimer"], footer';
  const DETAIL_ROW_DESC_SELECTOR = '[data-testid="doc-row-title"] ~ span, [data-testid="doc-row-title"] ~ div, [data-testid="doc-row-title"] ~ p';
  const DETAIL_GENERIC_DESC_SELECTOR = 'span.text-muted-foreground, div.text-muted-foreground, p.text-muted-foreground, dd.text-muted-foreground, [class*="text-muted"], [class*="line-clamp-"], span.truncate, div.truncate';

  function normalizeSpace(text) {
    return typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  }

  function isCodeOnlyLink(el) {
    if (!el || el.tagName !== 'A') return false;
    const text = normalizeSpace(el.textContent || '');
    if (!text) return true;
    if (el.querySelector && el.querySelector('code, kbd, svg, img')) return true;
    return /^https?:\/\/|^[\w./-]+$/.test(text);
  }

  function extractInlineTemplate(el, sharedTokens) {
    const tokens = sharedTokens || [];
    const parts = [];
    let child = el.firstChild;
    while (child) {
      if (child.nodeType === 3) {
        parts.push(child.nodeValue || '');
      } else if (child.nodeType === 1) {
        if (INLINE_TOKEN_TAGS[child.tagName] || isCodeOnlyLink(child)) {
          const idx = tokens.length;
          tokens.push(child);
          parts.push('⟦' + idx + '⟧');
        } else if (child.tagName === 'BR') {
          parts.push(' ');
        } else {
          parts.push(extractInlineTemplate(child, tokens).template);
        }
      }
      child = child.nextSibling;
    }
    return { template: normalizeSpace(parts.join('')), tokens };
  }

  function applyInlineTemplate(el, translated, tokens, doc) {
    const frag = doc.createDocumentFragment();
    const re = /⟦(\d+)⟧/g;
    let last = 0;
    let m;
    while ((m = re.exec(translated)) !== null) {
      if (m.index > last) frag.appendChild(doc.createTextNode(translated.slice(last, m.index)));
      const idx = parseInt(m[1], 10);
      frag.appendChild(tokens[idx] ? tokens[idx] : doc.createTextNode(m[0]));
      last = re.lastIndex;
    }
    if (last < translated.length) frag.appendChild(doc.createTextNode(translated.slice(last)));
    while (el.firstChild) el.removeChild(el.firstChild);
    el.appendChild(frag);
  }

  function needsLiveTranslation(text) {
    const norm = normalizeSpace(text);
    if (!norm || norm.length < 3 || norm.length > 4000) return false;
    if (!/[a-zA-Z]{2,}/.test(norm)) return false;
    const cjk = (norm.match(/[\u4e00-\u9fa5]/g) || []).length;
    const latin = (norm.match(/[a-zA-Z]/g) || []).length;
    if (cjk >= 4 && cjk >= latin) return false;
    if (/^(https?:\/\/|\/|~\/|[a-zA-Z]:\\)\S+$/.test(norm)) return false;
    return true;
  }

  function isGenericDescriptionPhrase(text, strictSentence) {
    const norm = normalizeSpace(text);
    if (!needsLiveTranslation(norm)) return false;
    if (/^(\/|@)?[a-z0-9._/-]+$/i.test(norm)) return false;
    if (/^v?\d+(\.\d+)+([\w.-]*)?$/i.test(norm)) return false;
    const words = norm.split(/\s+/).filter(Boolean);
    if (strictSentence) {
      if (words.length >= 4) return true;
      if (words.length >= 3 && /[.,:;()—–`?!]/.test(norm)) return true;
      return false;
    }
    if (words.length < 2) return false;
    return (norm.match(/[a-zA-Z]/g) || []).length >= 8;
  }

  function isLeafDescriptionElement(el) {
    if (!el || !el.querySelector) return false;
    return !el.querySelector('p, div, ul, ol, li, table, section, article, pre, h1, h2, h3, h4, h5, h6, [data-testid="doc-row-title"]');
  }

  function looksLikeRowTitle(el) {
    if (!el) return false;
    const cls = typeof el.className === 'string' ? el.className : '';
    return /\b(font-medium|font-semibold|font-bold|text-foreground)\b/.test(cls) && !/\btext-muted-foreground\b/.test(cls);
  }

  function createCompanionEngine(pack) {
    const gapsExact = (pack && pack.nativeGaps && pack.nativeGaps.exact) || {};
    const gapsPatterns = ((pack && pack.nativeGaps && pack.nativeGaps.patterns) || []).map(p => ({
      regex: new RegExp(p.regex),
      replacement: p.replacement
    }));
    const polishExact = (pack && pack.nativePolish && pack.nativePolish.exact) || {};
    const polishPrefixes = (pack && pack.nativePolish && pack.nativePolish.prefixes) || [];
    const slashCommands = (pack && pack.slashCommands) || {};
    const builtinSkills = (pack && pack.builtinSkills) || {};
    const pluginDescriptions = (pack && pack.pluginDescriptions) || {};

    // Index built-in skills by exact normalized source text for O(1) lookup
    const skillBySource = Object.create(null);
    for (const item of Object.values(builtinSkills)) {
      if (!item || !item.source || !item.translation) continue;
      const norm = normalizeSpace(item.source);
      skillBySource[norm] = item.translation;
      if (norm.includes('`')) skillBySource[norm.replace(/`/g, '')] = item.translation;
    }

    function translateUiLeaf(rawText) {
      const norm = normalizeSpace(rawText);
      if (!norm) return null;

      // 1. Native zh-CN terminology polish (exact + prefix)
      if (hasOwn.call(polishExact, norm)) return polishExact[norm];
      for (let i = 0; i < polishPrefixes.length; i++) {
        const p = polishPrefixes[i];
        if (norm.startsWith(p.from)) return p.to + norm.slice(p.from.length);
      }

      // 2. Native zh-CN missing English gaps (exact + anchored templates)
      if (hasOwn.call(gapsExact, norm)) return gapsExact[norm];
      if (/[a-zA-Z]/.test(norm)) {
        for (let i = 0; i < gapsPatterns.length; i++) {
          const rule = gapsPatterns[i];
          if (rule.regex.test(norm)) return norm.replace(rule.regex, rule.replacement);
        }
      }
      return null;
    }

    function translateSlashDescription(name, rawText) {
      const norm = normalizeSpace(rawText);
      if (!norm) return null;
      if (name && hasOwn.call(slashCommands, name)) {
        const entry = slashCommands[name];
        if (normalizeSpace(entry.source) === norm) return entry.translation;
      }
      if (hasOwn.call(skillBySource, norm)) return skillBySource[norm];
      return null;
    }

    function translatePluginSummary(rawText) {
      const norm = normalizeSpace(rawText);
      if (!norm || !hasOwn.call(pluginDescriptions, norm)) return null;
      return pluginDescriptions[norm].translation;
    }

    return {
      translateUiLeaf,
      translateSlashDescription,
      translatePluginSummary,
      slashCommands,
      skillBySource,
      pluginDescriptions
    };
  }

  function findReactFiber(el) {
    if (!el) return null;
    const keys = Object.keys(el);
    for (let i = 0; i < keys.length; i++) {
      if (keys[i].startsWith('__reactFiber$')) return el[keys[i]];
    }
    return null;
  }

  function isVerifiedSystemSlashRow(descEl, commandName) {
    const fiber = findReactFiber(descEl);
    if (!fiber) return true; // In non-React/test DOM fixtures without fiber, fallback to exact source match
    let row = fiber.return;
    for (let d = 0; row && d < 12; row = row.return, d++) {
      const item = row.memoizedProps && row.memoizedProps.item;
      if (!item) continue;
      const scopeItem = item.item && item.item.scopeItem;
      if (!scopeItem) return false;
      if (scopeItem.case === 'slashCommand') {
        const info = scopeItem.value && scopeItem.value.info;
        return !!(info && info.type === 1 && !info.plugin && info.name === commandName);
      }
      if (scopeItem.case === 'recipe') {
        return commandName === 'btw' && scopeItem.value && scopeItem.value.recipeId === 'btw';
      }
      return false;
    }
    return false;
  }

  function startCompanionRuntime(options) {
    const opts = options || {};
    const win = opts.window || root;
    const doc = opts.document || (win && win.document);
    const pack = opts.pack || {};
    const bridge = opts.bridge || null;
    if (!doc || !doc.documentElement) return null;

    const engine = createCompanionEngine(pack);
    const state = {
      enabled: true,
      showOriginalInDetail: false,
      collapsed: false,
      pendingCount: 0,
      cacheCount: 0
    };

    const liveCache = new Map();
    const translatedValues = new Set();
    const pendingLive = new Map();
    const leafSnapshots = new WeakMap();
    const titleSnapshots = new WeakMap();
    const blockSnapshots = new WeakMap();

    let observer = null;
    let observing = false;
    let flushTimer = null;
    let scanScheduled = false;
    let toolbarSyncTimer = null;
    let toolbarEl = null;
    let activeDetailEl = null;
    let cachedIsDark = null;
    let cacheHydrated = !(bridge && typeof bridge.getState === 'function');

    function isProtectedNode(el) {
      if (!el || el.nodeType !== 1) return true;
      if (PROTECTED_TAGS[el.tagName]) return true;
      if (el.closest && el.closest(PROTECTED_ANCESTOR_SELECTOR)) return true;
      return false;
    }

    function hasRealLayoutEngine() {
      try {
        if (!doc.body || typeof doc.body.getBoundingClientRect !== 'function') return false;
        const br = doc.body.getBoundingClientRect();
        return br.width > 0 || br.height > 0;
      } catch (_) {
        return false;
      }
    }

    function isElementActuallyVisible(el) {
      if (!el || !el.isConnected) return false;
      const view = doc.defaultView || win;
      let cur = el;
      while (cur && cur.nodeType === 1) {
        if (cur.hasAttribute && (cur.hasAttribute('hidden') || cur.getAttribute('aria-hidden') === 'true')) {
          return false;
        }
        if (view && typeof view.getComputedStyle === 'function') {
          try {
            const cs = view.getComputedStyle(cur);
            if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse' || cs.opacity === '0')) {
              return false;
            }
          } catch (_) {}
        }
        cur = cur.parentElement;
      }
      if (hasRealLayoutEngine() && typeof el.getBoundingClientRect === 'function') {
        try {
          const rect = el.getBoundingClientRect();
          if (rect.width < 80 || rect.height < 80) return false;
          const winW = (win && win.innerWidth) || (doc.documentElement && doc.documentElement.clientWidth) || 0;
          const winH = (win && win.innerHeight) || (doc.documentElement && doc.documentElement.clientHeight) || 0;
          if (winW > 0 && winH > 0) {
            if (rect.bottom <= 20 || rect.right <= 20 || rect.top >= winH - 20 || rect.left >= winW - 20) {
              return false;
            }
          }
        } catch (_) {}
      }
      return true;
    }

    function isDetailObscuredByChat(detailEl) {
      if (!detailEl || !hasRealLayoutEngine()) return false;
      try {
        const composer = doc.querySelector('[data-lexical-editor="true"]');
        if (!composer || !isElementActuallyVisible(composer)) return false;
        const dRect = detailEl.getBoundingClientRect();
        const cRect = composer.getBoundingClientRect();
        if (cRect.width < 40 || cRect.height < 16) return false;
        const overlapX = Math.max(0, Math.min(dRect.right, cRect.right) - Math.max(dRect.left, cRect.left));
        const overlapY = Math.max(0, Math.min(dRect.bottom, cRect.bottom) - Math.max(dRect.top, cRect.top));
        return (overlapX * overlapY) > (cRect.width * cRect.height * 0.25);
      } catch (_) {
        return false;
      }
    }

    function findVisiblePluginDetail() {
      if (!doc || !doc.querySelectorAll) return null;
      const details = doc.querySelectorAll('[data-testid="plugin-detail"]');
      for (let i = 0; i < details.length; i++) {
        if (isElementActuallyVisible(details[i]) && !isDetailObscuredByChat(details[i])) {
          return details[i];
        }
      }
      return null;
    }

    function hideToolbar() {
      activeDetailEl = null;
      if (toolbarEl) toolbarEl.style.display = 'none';
      cachedIsDark = null;
    }

    function positionToolbarForDetail(bar, detailEl) {
      if (!bar || !detailEl || !hasRealLayoutEngine() || typeof detailEl.getBoundingClientRect !== 'function') return;
      try {
        const rect = detailEl.getBoundingClientRect();
        const winW = (win && win.innerWidth) || (doc.documentElement && doc.documentElement.clientWidth) || 0;
        const winH = (win && win.innerHeight) || (doc.documentElement && doc.documentElement.clientHeight) || 0;
        if (rect.width < 80 || winW <= 0 || winH <= 0) return;
        let centerX = Math.round(rect.left + rect.width / 2);
        const minX = Math.min(winW - 24, Math.max(24, Math.round(rect.left + 80)));
        const maxX = Math.max(minX, Math.min(winW - 24, Math.round(rect.right - 80)));
        centerX = Math.max(minX, Math.min(maxX, centerX));
        bar.style.left = centerX + 'px';
        bar.style.right = 'auto';
        bar.style.bottom = '18px';
        bar.style.transform = 'translateX(-50%)';
      } catch (_) {}
    }

    function detectIsDarkTheme(detailEl) {
      try {
        const view = doc.defaultView || win;
        const probes = [detailEl, doc.body, doc.documentElement];
        if (view && typeof view.getComputedStyle === 'function') {
          for (let i = 0; i < probes.length; i++) {
            const p = probes[i];
            if (!p) continue;
            const bg = view.getComputedStyle(p).backgroundColor;
            const m = bg && bg.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/);
            if (m) {
              const alpha = m[4] !== undefined ? parseFloat(m[4]) : 1;
              if (alpha > 0.1) {
                const lum = 0.299 * parseInt(m[1], 10) + 0.587 * parseInt(m[2], 10) + 0.114 * parseInt(m[3], 10);
                return lum < 128;
              }
            }
          }
        }
      } catch (_) {}
      const rootEl = doc.documentElement;
      if (rootEl && rootEl.classList && rootEl.classList.contains('dark')) return true;
      if (rootEl && rootEl.getAttribute && rootEl.getAttribute('data-theme') === 'dark') return true;
      return false;
    }

    function collectLeafTextNodes(rootEl) {
      const list = [];
      const w = doc.createTreeWalker(rootEl, win.NodeFilter ? win.NodeFilter.SHOW_TEXT : 4);
      let n = w.nextNode();
      while (n) {
        list.push(n);
        n = w.nextNode();
      }
      return list;
    }

    function getSourceForLeafElement(el) {
      const nodes = collectLeafTextNodes(el);
      let combined = '';
      for (let i = 0; i < nodes.length; i++) {
        const snap = leafSnapshots.get(nodes[i]);
        combined += (snap && nodes[i].nodeValue === snap.zh) ? snap.source : (nodes[i].nodeValue || '');
      }
      return normalizeSpace(combined);
    }

    function restoreTextLeaves(el) {
      const nodes = collectLeafTextNodes(el);
      for (let i = 0; i < nodes.length; i++) {
        const snap = leafSnapshots.get(nodes[i]);
        if (snap && nodes[i].nodeValue === snap.zh) {
          nodes[i].nodeValue = snap.source;
          leafSnapshots.delete(nodes[i]);
        }
      }
      const tSnap = titleSnapshots.get(el);
      if (tSnap && tSnap.target) {
        if (tSnap.hadTitle) tSnap.target.setAttribute('title', tSnap.origTitle);
        else tSnap.target.removeAttribute('title');
        titleSnapshots.delete(el);
      }
    }

    function applyTextLeavesTranslation(el, sourceText, zhText) {
      const nodes = collectLeafTextNodes(el);
      if (!nodes.length) return false;
      const currentJoined = normalizeSpace(nodes.map(n => n.nodeValue || '').join(''));
      if (currentJoined === zhText) return true;

      const promptRow = el.closest ? el.closest('[data-testid="plugin-suggested-prompt-row"]') : null;
      const titleTarget = promptRow || el;
      if (!titleSnapshots.has(el)) {
        titleSnapshots.set(el, {
          target: titleTarget,
          hadTitle: titleTarget.hasAttribute('title'),
          origTitle: titleTarget.getAttribute('title') || ''
        });
      }
      if (promptRow && !titleTarget.getAttribute('title')) {
        titleTarget.setAttribute('title', '原文：' + sourceText);
      }

      leafSnapshots.set(nodes[0], { source: nodes[0].nodeValue, zh: zhText });
      nodes[0].nodeValue = zhText;
      for (let i = 1; i < nodes.length; i++) {
        leafSnapshots.set(nodes[i], { source: nodes[i].nodeValue, zh: '' });
        nodes[i].nodeValue = '';
      }
      return true;
    }

    function restoreBlockElement(el) {
      const snap = blockSnapshots.get(el);
      if (!snap) return;
      blockSnapshots.delete(el);
      while (el.firstChild) el.removeChild(el.firstChild);
      for (let i = 0; i < snap.originalNodes.length; i++) {
        el.appendChild(snap.originalNodes[i]);
      }
    }

    function applyBlockTranslation(el, snap, translatedTemplate) {
      if (!translatedTemplate || translatedTemplate === snap.template) return false;
      if (!blockSnapshots.has(el)) {
        blockSnapshots.set(el, {
          originalNodes: Array.from(el.childNodes).map(n => n.cloneNode(true)),
          template: snap.template,
          zhRendered: ''
        });
      }
      const stored = blockSnapshots.get(el);
      const cloneHost = el.cloneNode(false);
      for (let i = 0; i < stored.originalNodes.length; i++) {
        cloneHost.appendChild(stored.originalNodes[i].cloneNode(true));
      }
      const fresh = extractInlineTemplate(cloneHost);
      applyInlineTemplate(el, translatedTemplate, fresh.tokens, doc);
      stored.zhRendered = normalizeSpace(el.textContent || '');
      return true;
    }

    function readCommandNameForDescription(descEl) {
      const row = descEl.closest && descEl.closest('[role="option"], [data-testid="menu-option-row"]');
      if (!row) return '';
      const label = row.querySelector('[data-testid="menu-option-label"]');
      const raw = normalizeSpace(label ? label.textContent : '');
      return raw.startsWith('/') ? raw.slice(1) : raw;
    }

    function applyTextPreservingWhitespace(textNode, translated) {
      const raw = textNode.nodeValue || '';
      const trimmed = raw.trim();
      if (!trimmed || trimmed === translated) return false;
      const leading = raw.slice(0, raw.indexOf(trimmed));
      const trailing = raw.slice(raw.indexOf(trimmed) + trimmed.length);
      textNode.nodeValue = leading + translated + trailing;
      return true;
    }

    function countTranslatedInDetail(detailEl) {
      const detail = detailEl || findVisiblePluginDetail();
      if (!detail) return 0;
      const counted = new Set();
      const blocks = detail.querySelectorAll(DETAIL_BLOCK_SELECTOR);
      for (let i = 0; i < blocks.length; i++) {
        if (blockSnapshots.has(blocks[i])) counted.add(blocks[i]);
      }
      const leaves = detail.querySelectorAll('p.leading-relaxed, [data-testid="plugin-suggested-prompt-row"], ' + DETAIL_ROW_DESC_SELECTOR + ', ' + DETAIL_GENERIC_DESC_SELECTOR);
      for (let j = 0; j < leaves.length; j++) {
        if (counted.has(leaves[j])) continue;
        const nodes = collectLeafTextNodes(leaves[j]);
        for (let k = 0; k < nodes.length; k++) {
          if (leafSnapshots.has(nodes[k])) { counted.add(leaves[j]); break; }
        }
      }
      return counted.size;
    }

    function ensureToolbar() {
      if (toolbarEl || !doc.body || !bridge) return toolbarEl;
      const bar = doc.createElement('div');
      bar.id = 'agy-companion-translate-bar';
      bar.setAttribute('data-companion-skip', '1');
      bar.setAttribute('data-ag-localization-skip', '1');
      bar.style.cssText = [
        'position:fixed',
        'bottom:18px',
        'left:50%',
        'transform:translateX(-50%)',
        'z-index:9999',
        'display:none',
        'align-items:center',
        'gap:10px',
        'padding:7px 12px 7px 14px',
        'border-radius:9999px',
        'font-size:13px',
        'line-height:1.35',
        'font-weight:500',
        'font-family:system-ui,-apple-system,"Segoe UI","Microsoft YaHei UI","PingFang SC",sans-serif',
        'user-select:none'
      ].join(';');

      const statusSpan = doc.createElement('span');
      statusSpan.className = 'agy-cp-status';
      statusSpan.style.cssText = 'white-space:nowrap;';

      const toggleBtn = doc.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'agy-cp-view-btn';
      toggleBtn.style.cssText = 'cursor:pointer;padding:4px 11px;border-radius:9999px;font-size:12.5px;font-weight:500;white-space:nowrap;';
      toggleBtn.addEventListener('click', () => {
        state.showOriginalInDetail = !state.showOriginalInDetail;
        runScanNow();
      });

      const autoBtn = doc.createElement('button');
      autoBtn.type = 'button';
      autoBtn.className = 'agy-cp-auto-btn';
      autoBtn.style.cssText = 'cursor:pointer;padding:4px 9px;border-radius:9999px;border:1px solid transparent;background:transparent;font-size:12.5px;white-space:nowrap;';
      autoBtn.addEventListener('click', () => {
        state.enabled = !state.enabled;
        state.showOriginalInDetail = !state.enabled;
        if (typeof bridge.setConfig === 'function') {
          Promise.resolve(bridge.setConfig({ enabled: state.enabled })).catch(() => {});
        }
        runScanNow();
      });

      const collapseBtn = doc.createElement('button');
      collapseBtn.type = 'button';
      collapseBtn.className = 'agy-cp-collapse-btn';
      collapseBtn.textContent = '×';
      collapseBtn.title = '收起悬浮条';
      collapseBtn.style.cssText = 'cursor:pointer;width:22px;height:22px;border-radius:9999px;border:none;background:transparent;font-size:15px;line-height:1;';
      collapseBtn.addEventListener('click', () => {
        state.collapsed = !state.collapsed;
        updateToolbar();
      });

      bar.appendChild(statusSpan);
      bar.appendChild(toggleBtn);
      bar.appendChild(autoBtn);
      bar.appendChild(collapseBtn);
      doc.body.appendChild(bar);
      toolbarEl = bar;
      return toolbarEl;
    }

    function updateToolbar(forceThemeRefresh) {
      const detail = findVisiblePluginDetail();
      if (!detail) {
        hideToolbar();
        return;
      }
      activeDetailEl = detail;
      const bar = ensureToolbar();
      if (!bar) return;
      positionToolbarForDetail(bar, detail);

      if (forceThemeRefresh || cachedIsDark === null) {
        cachedIsDark = detectIsDarkTheme(detail);
        if (cachedIsDark) {
          bar.style.background = 'rgba(30, 32, 38, 0.96)';
          bar.style.color = '#f3f4f6';
          bar.style.border = '1px solid rgba(255,255,255,0.14)';
          bar.style.boxShadow = '0 10px 28px rgba(0,0,0,0.48)';
        } else {
          bar.style.background = 'rgba(255, 255, 255, 0.98)';
          bar.style.color = '#1f2937';
          bar.style.border = '1px solid #e4e4e7';
          bar.style.boxShadow = '0 8px 24px -4px rgba(15,23,42,0.10)';
        }
      }

      bar.style.display = 'flex';
      const statusSpan = bar.querySelector('.agy-cp-status');
      const toggleBtn = bar.querySelector('.agy-cp-view-btn');
      const autoBtn = bar.querySelector('.agy-cp-auto-btn');
      const collapseBtn = bar.querySelector('.agy-cp-collapse-btn');

      if (state.collapsed) {
        statusSpan.textContent = '译';
        statusSpan.style.cursor = 'pointer';
        statusSpan.onclick = () => { state.collapsed = false; updateToolbar(); };
        toggleBtn.style.display = 'none';
        autoBtn.style.display = 'none';
        collapseBtn.style.display = 'none';
        return;
      }

      statusSpan.style.cursor = 'default';
      statusSpan.onclick = null;
      autoBtn.style.display = 'inline-block';
      collapseBtn.style.display = 'inline-block';
      collapseBtn.style.color = cachedIsDark ? '#9ca3af' : '#6b7280';

      const cnt = countTranslatedInDetail(detail);
      if (!state.enabled) {
        statusSpan.textContent = '详情翻译已暂停';
        toggleBtn.style.display = 'none';
        autoBtn.textContent = '开启翻译';
        autoBtn.style.color = cachedIsDark ? '#f3f4f6' : '#18181b';
      } else {
        toggleBtn.style.display = 'inline-block';
        if (state.pendingCount > 0) statusSpan.textContent = `正在翻译 (${state.pendingCount})…`;
        else if (state.showOriginalInDetail) statusSpan.textContent = '当前为英文原文';
        else statusSpan.textContent = cnt > 0 ? `已译 ${cnt} 段` : '详情实时翻译';
        toggleBtn.textContent = state.showOriginalInDetail ? '切回译文' : '查看原文';
        toggleBtn.style.background = cachedIsDark ? 'rgba(255,255,255,0.08)' : '#f4f4f5';
        toggleBtn.style.color = cachedIsDark ? '#f3f4f6' : '#18181b';
        toggleBtn.style.border = cachedIsDark ? '1px solid rgba(255,255,255,0.14)' : '1px solid #e4e4e7';
        autoBtn.textContent = '● 自动';
        autoBtn.style.color = cachedIsDark ? '#34d399' : '#10b981';
      }
    }

    function scheduleToolbarSync(delayMs) {
      if (toolbarSyncTimer) win.clearTimeout(toolbarSyncTimer);
      toolbarSyncTimer = win.setTimeout(() => {
        toolbarSyncTimer = null;
        updateToolbar();
      }, typeof delayMs === 'number' ? delayMs : 40);
    }

    function hydrateLiveCache(entries) {
      if (!entries || typeof entries !== 'object') return 0;
      let added = 0;
      for (const [k, v] of Object.entries(entries)) {
        if (!k || typeof v !== 'string' || !v) continue;
        liveCache.set(k, v);
        translatedValues.add(normalizeSpace(v));
        if (k.includes('`')) {
          const stripped = normalizeSpace(k.replace(/`/g, ''));
          if (stripped && !liveCache.has(stripped)) liveCache.set(stripped, v);
        }
        added++;
      }
      return added;
    }

    function lookupLiveCache(source) {
      if (!source) return null;
      const hit = liveCache.get(source);
      if (hit) return hit;
      if (source.includes('`')) {
        const stripped = normalizeSpace(source.replace(/`/g, ''));
        if (stripped) {
          const alias = liveCache.get(stripped);
          if (alias) return alias;
        }
      }
      return null;
    }

    function queueLiveTranslation(template, applyFn, fastDelayMs) {
      if (!bridge || typeof bridge.translateBatch !== 'function') return;
      const cached = lookupLiveCache(template);
      if (cached) {
        try { applyFn(cached); } catch (_) {}
        return;
      }
      if (!cacheHydrated) return;
      if (!pendingLive.has(template)) pendingLive.set(template, new Set());
      pendingLive.get(template).add(applyFn);
      const delay = typeof fastDelayMs === 'number' ? fastDelayMs : 60;
      if (flushTimer) {
        if (delay < 60) {
          win.clearTimeout(flushTimer);
          flushTimer = null;
        } else {
          return;
        }
      }
      flushTimer = win.setTimeout(async () => {
        flushTimer = null;
        const rawBatch = Array.from(pendingLive.entries());
        pendingLive.clear();
        if (!rawBatch.length || !state.enabled) return;
        const batch = [];
        for (const [tpl, listeners] of rawBatch) {
          const hit = lookupLiveCache(tpl);
          if (hit) {
            disconnect();
            try { listeners.forEach(fn => { try { fn(hit); } catch (_) {} }); }
            finally { reconnect(); }
          } else {
            batch.push([tpl, listeners]);
          }
        }
        if (!batch.length) return;
        const keys = batch.map(b => b[0]);
        state.pendingCount += keys.length;
        updateToolbar();
        try {
          const res = await bridge.translateBatch(keys);
          const map = (res && res.translations) || {};
          if (res && typeof res.cacheSize === 'number') state.cacheCount = res.cacheSize;
          disconnect();
          try {
            for (const [tpl, listeners] of batch) {
              const zh = map[tpl];
              if (zh && zh !== tpl) {
                liveCache.set(tpl, zh);
                translatedValues.add(normalizeSpace(zh));
                if (tpl.includes('`')) {
                  const stripped = normalizeSpace(tpl.replace(/`/g, ''));
                  if (stripped && !liveCache.has(stripped)) liveCache.set(stripped, zh);
                }
                listeners.forEach(fn => {
                  try { fn(zh); } catch (_) {}
                });
              }
            }
          } finally {
            reconnect();
          }
        } catch (_) {
        } finally {
          state.pendingCount = Math.max(0, state.pendingCount - keys.length);
          updateToolbar();
        }
      }, delay);
    }

    function handleDetailLeaf(el) {
      if (!el || !el.isConnected) return;
      if (state.showOriginalInDetail || !state.enabled) {
        restoreTextLeaves(el);
        return;
      }
      const curRaw = normalizeSpace(el.textContent || '');
      if (translatedValues.has(curRaw)) return;
      const source = getSourceForLeafElement(el);
      if (!needsLiveTranslation(source)) return;
      const curated = engine.translatePluginSummary(source);
      if (curated) {
        translatedValues.add(normalizeSpace(curated));
        applyTextLeavesTranslation(el, source, curated);
        return;
      }
      queueLiveTranslation(source, zh => {
        if (!state.showOriginalInDetail && state.enabled && el.isConnected) {
          applyTextLeavesTranslation(el, source, zh);
        }
      });
    }

    function handleDetailBlock(block) {
      if (!block || !block.isConnected) return;
      if (block.closest && block.closest(DETAIL_EXCLUDED_SELECTOR)) return;
      if (block.querySelector && block.querySelector(DETAIL_NESTED_BLOCK_SELECTOR)) return;
      if (state.showOriginalInDetail || !state.enabled) {
        restoreBlockElement(block);
        return;
      }
      if (blockSnapshots.has(block)) {
        const prev = blockSnapshots.get(block);
        const curRendered = normalizeSpace(block.textContent || '');
        if ((prev.zhRendered && curRendered === prev.zhRendered) || !needsLiveTranslation(curRendered)) {
          return;
        }
        // React reused this DOM block with new English text
        blockSnapshots.delete(block);
      }
      const snap = extractInlineTemplate(block);
      if (!needsLiveTranslation(snap.template)) return;
      queueLiveTranslation(snap.template, zh => {
        if (!state.showOriginalInDetail && state.enabled && block.isConnected) {
          applyBlockTranslation(block, snap, zh);
        }
      });
    }

    function processSlashDescription(descEl) {
      if (!descEl || descEl.getAttribute('dir') === 'rtl') return;
      const raw = normalizeSpace(descEl.textContent || '');
      if (!raw || translatedValues.has(raw)) return;
      const cmdName = readCommandNameForDescription(descEl);

      // 1. System slash command (Fiber verified) or curated built-in skill
      let curated = null;
      if (cmdName && hasOwn.call(engine.slashCommands, cmdName)) {
        if (isVerifiedSystemSlashRow(descEl, cmdName)) {
          curated = engine.translateSlashDescription(cmdName, raw);
        }
      } else if (hasOwn.call(engine.skillBySource, raw)) {
        curated = engine.skillBySource[raw];
      }

      if (curated) {
        translatedValues.add(normalizeSpace(curated));
        // Always mutate leaf text nodes in-place to preserve React search-highlight <span> children
        applyTextLeavesTranslation(descEl, raw, curated);
        return;
      }

      // 2. 0ms synchronous hit from hydrated local skill/plugin/MCP cache
      const hydrated = lookupLiveCache(raw);
      if (hydrated) {
        translatedValues.add(normalizeSpace(hydrated));
        applyTextLeavesTranslation(descEl, raw, hydrated);
        return;
      }

      // 3. Fast-path live fallback for unseen dynamic MCP prompts & workspace-local skills
      if (state.enabled && needsLiveTranslation(raw)) {
        queueLiveTranslation(raw, zh => {
          if (descEl.isConnected && normalizeSpace(descEl.textContent || '') === raw) {
            applyTextLeavesTranslation(descEl, raw, zh);
          }
        }, 30);
      }
    }

    function scanSlashMenuOnly() {
      const menu = doc.querySelector('[data-mention-menu]');
      if (!menu) return;
      const nodes = menu.querySelectorAll('[data-testid="menu-option-description"]:not([dir="rtl"]), [data-testid="hover-card-description"]');
      for (let i = 0; i < nodes.length; i++) processSlashDescription(nodes[i]);
    }

    function processPluginCardDescription(el) {
      const raw = normalizeSpace(el.textContent || '');
      if (!raw || translatedValues.has(raw)) return;
      const curated = engine.translatePluginSummary(raw);
      if (curated) {
        translatedValues.add(normalizeSpace(curated));
        if (el.childNodes.length === 1 && el.firstChild.nodeType === 3) {
          applyTextPreservingWhitespace(el.firstChild, curated);
        } else {
          el.textContent = curated;
        }
        return;
      }
      if (state.enabled && needsLiveTranslation(raw)) {
        queueLiveTranslation(raw, zh => {
          if (normalizeSpace(el.textContent || '') === raw) {
            el.textContent = zh;
          }
        });
      }
    }

    function processPluginDetail(detailRoot) {
      if (!detailRoot || !isElementActuallyVisible(detailRoot)) return;
      const handled = new Set();

      // 1. Header & modal intro paragraphs (outside Markdown roots)
      const intros = detailRoot.querySelectorAll('p.leading-relaxed:not([data-testid="third-party-tools-disclaimer"])');
      for (let i = 0; i < intros.length; i++) {
        if (intros[i].closest && intros[i].closest('[data-markdown-root]')) continue;
        handled.add(intros[i]);
        handleDetailLeaf(intros[i]);
      }

      // 2. Suggested prompt rows (preserves React click closure)
      const prompts = detailRoot.querySelectorAll('[data-testid="plugin-suggested-prompt-row"]');
      for (let i = 0; i < prompts.length; i++) {
        const labelSpan = prompts[i].querySelector('span.truncate') || prompts[i];
        handled.add(prompts[i]);
        handled.add(labelSpan);
        handleDetailLeaf(labelSpan);
      }

      // 3. Commands / Skills / Agents / Rules row descriptions (keeps doc-row-title untouched)
      const rowDescs = detailRoot.querySelectorAll(DETAIL_ROW_DESC_SELECTOR);
      for (let i = 0; i < rowDescs.length; i++) {
        if (handled.has(rowDescs[i]) || (rowDescs[i].closest && rowDescs[i].closest(DETAIL_EXCLUDED_SELECTOR)) || !isLeafDescriptionElement(rowDescs[i])) continue;
        handled.add(rowDescs[i]);
        handleDetailLeaf(rowDescs[i]);
      }

      // 4. Markdown blocks with inline code token protection (⟦0⟧)
      const mdRoots = detailRoot.querySelectorAll('[data-markdown-root]');
      for (let m = 0; m < mdRoots.length; m++) {
        const mdBlocks = mdRoots[m].querySelectorAll(DETAIL_BLOCK_SELECTOR);
        for (let b = 0; b < mdBlocks.length; b++) {
          handled.add(mdBlocks[b]);
          handleDetailBlock(mdBlocks[b]);
        }
      }

      // 5. Generic muted/truncated row descriptions (UI Plugins, MCP Servers, Hooks, Connectors, Modals)
      const genericDescs = detailRoot.querySelectorAll(DETAIL_GENERIC_DESC_SELECTOR);
      for (let g = 0; g < genericDescs.length; g++) {
        const gEl = genericDescs[g];
        if (handled.has(gEl) || (gEl.closest && gEl.closest(DETAIL_EXCLUDED_SELECTOR))) continue;
        if (gEl.closest && gEl.closest('[data-markdown-root], [role="tab"], [role="tablist"], nav, [data-testid="doc-row-title"], [data-testid="plugin-suggested-prompt-row"]')) {
          continue;
        }
        if (!isLeafDescriptionElement(gEl)) continue;
        const isMuted = typeof gEl.className === 'string' && gEl.className.includes('text-muted');
        if (!isMuted && looksLikeRowTitle(gEl)) continue;
        const gSource = getSourceForLeafElement(gEl);
        if (!isGenericDescriptionPhrase(gSource, !isMuted)) continue;
        handled.add(gEl);
        handleDetailLeaf(gEl);
      }

      // 6. Fallback non-markdown overview / skills prose paragraphs
      const extraBlocks = detailRoot.querySelectorAll('p, li, blockquote, summary');
      for (let e = 0; e < extraBlocks.length; e++) {
        const eb = extraBlocks[e];
        if (handled.has(eb) || (eb.closest && eb.closest(DETAIL_EXCLUDED_SELECTOR))) continue;
        if (eb.closest && eb.closest('[data-markdown-root], [role="tab"], [role="tablist"], nav, [data-testid="plugin-suggested-prompt-row"], [data-testid="doc-row-title"]')) {
          continue;
        }
        handled.add(eb);
        handleDetailBlock(eb);
      }
    }

    function scanElement(rootEl) {
      if (!rootEl || rootEl.nodeType !== 1) return;

      // A. Slash command menu descriptions & hover cards (skipping dir="rtl" file paths)
      const slashNodes = rootEl.matches && rootEl.matches('[data-testid="menu-option-description"]:not([dir="rtl"]), [data-testid="hover-card-description"]')
        ? [rootEl]
        : (rootEl.querySelectorAll ? rootEl.querySelectorAll('[data-mention-menu] [data-testid="menu-option-description"]:not([dir="rtl"]), [data-mention-menu] [data-testid="hover-card-description"]') : []);
      for (let i = 0; i < slashNodes.length; i++) processSlashDescription(slashNodes[i]);

      // B. Plugin marketplace & installed plugin card descriptions
      const cardDescs = rootEl.querySelectorAll
        ? rootEl.querySelectorAll('[data-testid="customization-card"] .text-muted-foreground, [data-testid="workspace-customizations-view"] .text-muted-foreground.line-clamp-2, [data-testid="workspace-customizations-view"] .text-muted-foreground.truncate, [data-testid="featured-carousel"] .text-muted-foreground')
        : [];
      for (let i = 0; i < cardDescs.length; i++) {
        if (!isLeafDescriptionElement(cardDescs[i])) continue;
        if (!isGenericDescriptionPhrase(cardDescs[i].textContent || '', false)) continue;
        processPluginCardDescription(cardDescs[i]);
      }

      // C. Plugin detail & plugin sub-item modals (Skills, UI Plugins, MCP, Hooks, Commands)
      const hasVisibleDetail = !!findVisiblePluginDetail();
      const details = rootEl.matches && rootEl.matches('[data-testid="plugin-detail"], [data-testid="doc-row-modal"], [role="dialog"]')
        ? [rootEl]
        : (rootEl.querySelectorAll ? rootEl.querySelectorAll('[data-testid="plugin-detail"], [data-testid="doc-row-modal"], [role="dialog"]') : []);
      for (let i = 0; i < details.length; i++) {
        const dEl = details[i];
        if (dEl.getAttribute('role') === 'dialog' && !dEl.querySelector('[data-testid="doc-row-modal"]') && !hasVisibleDetail) {
          continue;
        }
        processPluginDetail(dEl);
      }

      // D. Native zh-CN gap fill & terminology polish on non-protected UI leaves
      const walker = doc.createTreeWalker(rootEl, win.NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      while (node) {
        const parent = node.parentElement;
        if (parent && !isProtectedNode(parent) && !parent.closest('[data-testid="plugin-detail"], [data-testid="doc-row-modal"], [data-mention-menu]')) {
          const translated = engine.translateUiLeaf(node.nodeValue || '');
          if (translated) applyTextPreservingWhitespace(node, translated);
        }
        node = walker.nextNode();
      }

      updateToolbar();
    }

    function disconnect() {
      if (observer && observing) {
        observer.disconnect();
        observing = false;
      }
    }

    function reconnect() {
      if (observer && !observing && doc.documentElement) {
        observer.observe(doc.documentElement, { childList: true, subtree: true, characterData: true });
        observing = true;
      }
    }

    function runScanNow() {
      disconnect();
      try { scanElement(doc.body || doc.documentElement); }
      finally { reconnect(); }
    }

    function scheduleScan() {
      if (scanScheduled) return;
      scanScheduled = true;
      const run = () => {
        scanScheduled = false;
        runScanNow();
      };
      if (typeof win.requestAnimationFrame === 'function') win.requestAnimationFrame(run);
      else win.setTimeout(run, 16);
    }

    if (typeof win.MutationObserver === 'function') {
      observer = new win.MutationObserver(mutations => {
        if (toolbarEl && toolbarEl.style.display !== 'none' && activeDetailEl && !activeDetailEl.isConnected) {
          hideToolbar();
        }
        let hasRelevant = false;
        let hasFreshSlashMenu = false;
        for (let i = 0; i < mutations.length; i++) {
          const mut = mutations[i];
          const t = mut.target;
          if (toolbarEl && (t === toolbarEl || (toolbarEl.contains && toolbarEl.contains(t)))) continue;
          if (mut.addedNodes && mut.addedNodes.length) {
            for (let j = 0; j < mut.addedNodes.length; j++) {
              const n = mut.addedNodes[j];
              if (n && n.nodeType === 1 && ((n.matches && n.matches('[data-mention-menu]')) || (n.querySelector && n.querySelector('[data-mention-menu]')))) {
                hasFreshSlashMenu = true;
              }
            }
          }
          hasRelevant = true;
          if (hasFreshSlashMenu) break;
        }
        if (hasFreshSlashMenu) {
          disconnect();
          try { scanSlashMenuOnly(); }
          finally { reconnect(); }
        }
        if (hasRelevant) scheduleScan();
      });
    }

    const onRouteOrResize = () => {
      if (toolbarEl && toolbarEl.style.display !== 'none') scheduleToolbarSync(40);
    };
    const onDocClick = ev => {
      const t = ev && ev.target;
      if (toolbarEl && t && (t === toolbarEl || (toolbarEl.contains && toolbarEl.contains(t)))) return;
      if (t && t.closest && t.closest('[data-testid="plugin-detail"], [data-testid="workspace-customizations-view"], [role="dialog"]')) {
        scheduleScan();
        win.setTimeout(() => runScanNow(), 220);
        return;
      }
      if (!toolbarEl || toolbarEl.style.display === 'none') return;
      scheduleToolbarSync(50);
    };
    const onDocKeydown = ev => {
      if (!toolbarEl || toolbarEl.style.display === 'none') return;
      if (ev && (ev.key === 'Escape' || ev.ctrlKey || ev.metaKey || ev.altKey)) scheduleToolbarSync(80);
    };

    if (win.addEventListener) {
      win.addEventListener('popstate', onRouteOrResize, { passive: true });
      win.addEventListener('hashchange', onRouteOrResize, { passive: true });
      win.addEventListener('resize', onRouteOrResize, { passive: true });
    }
    if (doc.addEventListener) {
      doc.addEventListener('click', onDocClick, { capture: true, passive: true });
      doc.addEventListener('keydown', onDocKeydown, { passive: true });
    }

    if (bridge && typeof bridge.getState === 'function') {
      Promise.resolve(bridge.getState()).then(res => {
        if (res && res.config && typeof res.config.enabled === 'boolean') {
          state.enabled = res.config.enabled;
        }
        if (res && res.stats && typeof res.stats.cacheCount === 'number') {
          state.cacheCount = res.stats.cacheCount;
        }
        if (res && res.preloadedEntries) {
          hydrateLiveCache(res.preloadedEntries);
        }
        cacheHydrated = true;
        runScanNow();
      }).catch(() => {
        cacheHydrated = true;
        runScanNow();
      });
    }

    if (bridge && typeof bridge.onConfigChanged === 'function') {
      bridge.onConfigChanged(cfg => {
        if (cfg && typeof cfg.enabled === 'boolean') {
          state.enabled = cfg.enabled;
          if (state.enabled) state.showOriginalInDetail = false;
          runScanNow();
        }
      });
    }

    if (bridge && typeof bridge.onCacheUpdated === 'function') {
      bridge.onCacheUpdated(payload => {
        if (!payload || !payload.entries) return;
        if (typeof payload.cacheCount === 'number') state.cacheCount = payload.cacheCount;
        if (hydrateLiveCache(payload.entries) > 0 && doc.querySelector('[data-mention-menu]')) {
          disconnect();
          try { scanSlashMenuOnly(); }
          finally { reconnect(); }
        }
      });
    }

    runScanNow();

    return {
      engine,
      scanNow: runScanNow,
      setShowOriginalInDetail(flag) {
        state.showOriginalInDetail = !!flag;
        runScanNow();
      },
      stop() {
        disconnect();
        if (flushTimer) { win.clearTimeout(flushTimer); flushTimer = null; }
        if (toolbarSyncTimer) { win.clearTimeout(toolbarSyncTimer); toolbarSyncTimer = null; }
        if (win.removeEventListener) {
          win.removeEventListener('popstate', onRouteOrResize);
          win.removeEventListener('hashchange', onRouteOrResize);
          win.removeEventListener('resize', onRouteOrResize);
        }
        if (doc.removeEventListener) {
          doc.removeEventListener('click', onDocClick, { capture: true });
          doc.removeEventListener('keydown', onDocKeydown);
        }
        if (toolbarEl && toolbarEl.parentNode) {
          toolbarEl.parentNode.removeChild(toolbarEl);
          toolbarEl = null;
        }
      }
    };
  }

  const exportsObj = {
    createCompanionEngine,
    startCompanionRuntime,
    extractInlineTemplate,
    applyInlineTemplate,
    needsLiveTranslation,
    normalizeSpace
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObj;
  } else {
    root.__AGY_COMPANION_RUNTIME__ = exportsObj;
  }
})(typeof window !== 'undefined' ? window : globalThis);
