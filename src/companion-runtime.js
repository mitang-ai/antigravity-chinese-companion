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
 *    - Controlled live translation for plugin detail pages & unlisted slash skills
 *      with inline code token protection (⟦0⟧) and one-click original toggle.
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

  function isVerifiedSystemSlashRow(descEl, commandName, expectedText) {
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
    const liveCache = new Map();
    const pendingLive = new Map();
    const blockSnapshots = new WeakMap();
    let showOriginalInDetail = false;
    let observer = null;
    let observing = false;
    let flushTimer = null;
    let scanScheduled = false;

    function isProtectedNode(el) {
      if (!el || el.nodeType !== 1) return true;
      if (PROTECTED_TAGS[el.tagName]) return true;
      if (el.closest && el.closest(PROTECTED_ANCESTOR_SELECTOR)) return true;
      return false;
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

    function queueLiveTranslation(template, applyFn) {
      if (!bridge || typeof bridge.translateBatch !== 'function') return;
      if (liveCache.has(template)) {
        const cached = liveCache.get(template);
        if (cached) applyFn(cached);
        return;
      }
      if (!pendingLive.has(template)) pendingLive.set(template, new Set());
      pendingLive.get(template).add(applyFn);
      if (flushTimer) return;
      flushTimer = win.setTimeout(async () => {
        flushTimer = null;
        const batch = Array.from(pendingLive.entries());
        pendingLive.clear();
        if (!batch.length) return;
        const keys = batch.map(b => b[0]);
        try {
          const res = await bridge.translateBatch(keys);
          const map = (res && res.translations) || {};
          disconnect();
          try {
            for (const [tpl, listeners] of batch) {
              const zh = map[tpl];
              if (zh && zh !== tpl) {
                liveCache.set(tpl, zh);
                listeners.forEach(fn => { try { fn(zh); } catch (_) {} });
              }
            }
          } finally {
            reconnect();
          }
        } catch (_) {}
      }, 60);
    }

    function processSlashDescription(descEl) {
      if (!descEl || descEl.getAttribute('dir') === 'rtl') return;
      const raw = normalizeSpace(descEl.textContent || '');
      if (!raw) return;
      const cmdName = readCommandNameForDescription(descEl);

      // 1. System slash command (Fiber verified) or curated built-in skill
      let curated = null;
      if (cmdName && hasOwn.call(engine.slashCommands, cmdName)) {
        if (isVerifiedSystemSlashRow(descEl, cmdName, raw)) {
          curated = engine.translateSlashDescription(cmdName, raw);
        }
      } else if (hasOwn.call(engine.skillBySource, raw)) {
        curated = engine.skillBySource[raw];
      }

      if (curated) {
        if (descEl.childNodes.length === 1 && descEl.firstChild.nodeType === 3) {
          applyTextPreservingWhitespace(descEl.firstChild, curated);
        } else if (descEl.textContent !== curated) {
          descEl.textContent = curated;
        }
        return;
      }

      // 2. Fallback to live translation for third-party plugin skills in / menu
      if (needsLiveTranslation(raw)) {
        queueLiveTranslation(raw, zh => {
          if (normalizeSpace(descEl.textContent || '') === raw) {
            descEl.textContent = zh;
          }
        });
      }
    }

    function processPluginCardDescription(el) {
      const raw = normalizeSpace(el.textContent || '');
      if (!raw) return;
      const curated = engine.translatePluginSummary(raw);
      if (curated) {
        if (el.childNodes.length === 1 && el.firstChild.nodeType === 3) {
          applyTextPreservingWhitespace(el.firstChild, curated);
        } else {
          el.textContent = curated;
        }
        return;
      }
      if (needsLiveTranslation(raw)) {
        queueLiveTranslation(raw, zh => {
          if (normalizeSpace(el.textContent || '') === raw) {
            el.textContent = zh;
          }
        });
      }
    }

    function processPluginDetail(detailRoot) {
      if (!detailRoot || showOriginalInDetail) return;
      const blocks = detailRoot.querySelectorAll(DETAIL_BLOCK_SELECTOR);
      for (let i = 0; i < blocks.length; i++) {
        const block = blocks[i];
        if (block.closest('pre, code, kbd, [data-ag-localization-skip], [data-testid="plugin-detail-footer-author"], [data-testid="plugin-detail-footer-version"]')) {
          continue;
        }
        if (block.querySelector(DETAIL_BLOCK_SELECTOR)) continue;
        const { template, tokens } = extractInlineTemplate(block);
        if (!needsLiveTranslation(template)) continue;
        if (!blockSnapshots.has(block)) {
          blockSnapshots.set(block, {
            originalNodes: Array.from(block.childNodes).map(n => n.cloneNode(true)),
            template
          });
        }
        queueLiveTranslation(template, zh => {
          if (!showOriginalInDetail) applyInlineTemplate(block, zh, tokens, doc);
        });
      }
    }

    function scanElement(rootEl) {
      if (!rootEl || rootEl.nodeType !== 1) return;

      // A. Slash command menu descriptions
      const slashNodes = rootEl.matches && rootEl.matches('[data-testid="menu-option-description"]')
        ? [rootEl]
        : (rootEl.querySelectorAll ? rootEl.querySelectorAll('[data-mention-menu] [data-testid="menu-option-description"]') : []);
      for (let i = 0; i < slashNodes.length; i++) processSlashDescription(slashNodes[i]);

      // B. Plugin marketplace & installed plugin card descriptions
      const cardDescs = rootEl.querySelectorAll
        ? rootEl.querySelectorAll('[data-testid="customization-card"] div.text-sm.text-muted-foreground.truncate, [data-testid="workspace-customizations-view"] div.text-sm.text-muted-foreground.line-clamp-2.mt-1, [data-testid="featured-carousel"] p.text-muted-foreground.line-clamp-3')
        : [];
      for (let i = 0; i < cardDescs.length; i++) processPluginCardDescription(cardDescs[i]);

      // C. Plugin detail & doc-row modal live translation
      const details = rootEl.matches && rootEl.matches('[data-testid="plugin-detail"]')
        ? [rootEl]
        : (rootEl.querySelectorAll ? rootEl.querySelectorAll('[data-testid="plugin-detail"], [data-testid="doc-row-modal"]') : []);
      for (let i = 0; i < details.length; i++) processPluginDetail(details[i]);

      // D. Native zh-CN gap fill & terminology polish on non-protected UI leaves
      const walker = doc.createTreeWalker(rootEl, win.NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      while (node) {
        const parent = node.parentElement;
        if (parent && !isProtectedNode(parent) && !parent.closest('[data-testid="plugin-detail"], [data-mention-menu]')) {
          const translated = engine.translateUiLeaf(node.nodeValue || '');
          if (translated) applyTextPreservingWhitespace(node, translated);
        }
        node = walker.nextNode();
      }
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

    function scheduleScan() {
      if (scanScheduled) return;
      scanScheduled = true;
      const run = () => {
        scanScheduled = false;
        disconnect();
        try { scanElement(doc.body || doc.documentElement); }
        finally { reconnect(); }
      };
      if (typeof win.requestAnimationFrame === 'function') win.requestAnimationFrame(run);
      else win.setTimeout(run, 16);
    }

    if (typeof win.MutationObserver === 'function') {
      observer = new win.MutationObserver(() => scheduleScan());
    }

    disconnect();
    try { scanElement(doc.body || doc.documentElement); }
    finally { reconnect(); }

    return {
      engine,
      scanNow() {
        disconnect();
        try { scanElement(doc.body || doc.documentElement); }
        finally { reconnect(); }
      },
      setShowOriginalInDetail(flag) {
        showOriginalInDetail = !!flag;
      },
      stop() {
        disconnect();
        if (flushTimer) { win.clearTimeout(flushTimer); flushTimer = null; }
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
