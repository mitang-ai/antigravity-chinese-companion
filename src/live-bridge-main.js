'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const MAX_CACHE_ENTRIES = 15000;
const BATCH_MAX_ITEMS = 12;
const BATCH_MAX_CHARS = 1600;
const COOLDOWN_MS = 30000;

function normalizeSource(text) {
  return typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
}

function isTranslatableText(text) {
  if (!text || text.length < 2 || text.length > 4000) return false;
  if (!/[a-zA-Z]{2,}/.test(text)) return false;
  const cjk = (text.match(/[\u4e00-\u9fa5]/g) || []).length;
  const latin = (text.match(/[a-zA-Z]/g) || []).length;
  if (cjk >= 4 && cjk >= latin) return false;
  if (/^(https?:\/\/|\/|~\/|[a-zA-Z]:\\)\S+$/.test(text)) return false;
  return true;
}

function postProcessTranslatedText(text) {
  if (typeof text !== 'string') return '';
  return text
    .replace(/⟦\s*(\d+)\s*⟧/g, '⟦$1⟧')
    .replace(/\s+/g, ' ')
    .trim();
}

function defaultStorageDir() {
  return path.join(os.homedir(), '.gemini', 'antigravity');
}

function defaultCachePath() {
  return path.join(defaultStorageDir(), 'companion-live-cache.json');
}

function defaultConfigPath() {
  return path.join(defaultStorageDir(), 'companion-live-config.json');
}

function atomicWriteJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, filePath);
}

async function fetchWithTimeout(fetchFn, url, timeoutMs = 10000) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => { try { controller.abort(); } catch (_) {} }, timeoutMs) : null;
  try {
    return await fetchFn(url, {
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept': 'application/json, text/plain, */*'
      },
      signal: controller ? controller.signal : undefined
    });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function queryClients5(texts, targetLang, fetchFn) {
  const params = new URLSearchParams({ client: 'dict-chrome-ex', sl: 'auto', tl: targetLang });
  for (const t of texts) params.append('q', t);
  const res = await fetchWithTimeout(fetchFn, 'https://clients5.google.com/translate_a/t?' + params.toString());
  if (!res || !res.ok) {
    const err = new Error('clients5 HTTP ' + (res ? res.status : 'unknown'));
    err.status = res ? res.status : 0;
    throw err;
  }
  const json = await res.json();
  if (typeof json === 'string' && texts.length === 1) return [json];
  if (!Array.isArray(json) || json.length !== texts.length) {
    throw new Error('clients5 payload mismatch');
  }
  return json.map(item => (typeof item === 'string' ? item : (Array.isArray(item) && typeof item[0] === 'string' ? item[0] : '')));
}

async function queryGtx(text, targetLang, fetchFn) {
  const params = new URLSearchParams({ client: 'gtx', sl: 'auto', tl: targetLang, dt: 't', q: text });
  const res = await fetchWithTimeout(fetchFn, 'https://translate.googleapis.com/translate_a/single?' + params.toString());
  if (!res || !res.ok) {
    const err = new Error('gtx HTTP ' + (res ? res.status : 'unknown'));
    err.status = res ? res.status : 0;
    throw err;
  }
  const json = await res.json();
  if (!Array.isArray(json) || !Array.isArray(json[0])) throw new Error('gtx payload mismatch');
  return json[0].map(seg => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : '')).join('');
}

function createLiveBridgeService(options = {}) {
  const cachePath = options.cachePath || defaultCachePath();
  const configPath = options.configPath || defaultConfigPath();
  const targetLang = options.targetLang || 'zh-CN';
  const fetchFn = options.fetchFn || (typeof fetch === 'function' ? fetch : null);

  let config = {
    enabled: true,
    autoTranslatePluginDetails: true,
    autoTranslateSlashCommands: true
  };
  const cache = new Map();
  const inFlight = new Map();
  let cooldownUntil = 0;

  function load() {
    try {
      if (fs.existsSync(configPath)) {
        const parsedCfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        if (parsedCfg && typeof parsedCfg === 'object') {
          config = { ...config, ...parsedCfg };
        }
      }
    } catch (_) {}

    try {
      if (!fs.existsSync(cachePath)) return;
      const parsed = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
      const entries = (parsed && parsed.entries) || {};
      for (const [k, v] of Object.entries(entries)) {
        const zh = typeof v === 'string' ? v : (v && typeof v.zh === 'string' ? v.zh : '');
        if (k && zh) cache.set(k, { zh, ts: (v && v.ts) || Date.now() });
      }
    } catch (_) {}
  }

  function save() {
    while (cache.size > MAX_CACHE_ENTRIES) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
    const entries = Object.create(null);
    for (const [k, v] of cache.entries()) entries[k] = v;
    atomicWriteJson(cachePath, { version: 1, targetLang, entries });
  }

  function saveConfig(nextCfg) {
    config = { ...config, ...(nextCfg && typeof nextCfg === 'object' ? nextCfg : {}) };
    try { atomicWriteJson(configPath, config); } catch (_) {}
    return { ...config };
  }

  function seedEntries(prewarmed) {
    let added = 0;
    for (const [k, v] of Object.entries(prewarmed || {})) {
      const norm = normalizeSource(k);
      const zh = typeof v === 'string' ? v : (v && v.zh);
      if (!norm || !zh) continue;
      if (!cache.has(norm)) {
        cache.set(norm, { zh, ts: (v && v.ts) || Date.now() });
        added++;
      }
    }
    if (added > 0) save();
    return added;
  }

  async function requestBatchWithFallback(chunk) {
    try {
      const results = await queryClients5(chunk, targetLang, fetchFn);
      return results.map(postProcessTranslatedText);
    } catch (err) {
      if (chunk.length > 1 && err.status !== 429) {
        const out = [];
        for (const item of chunk) {
          try {
            const single = await queryClients5([item], targetLang, fetchFn);
            out.push(postProcessTranslatedText(single[0]));
          } catch (_) {
            const gtx = await queryGtx(item, targetLang, fetchFn);
            out.push(postProcessTranslatedText(gtx));
          }
        }
        return out;
      }
      const out = [];
      for (const item of chunk) {
        const gtx = await queryGtx(item, targetLang, fetchFn);
        out.push(postProcessTranslatedText(gtx));
      }
      return out;
    }
  }

  async function translateBatch(rawTexts) {
    const translations = Object.create(null);
    const misses = [];
    const seen = new Set();

    for (const raw of Array.isArray(rawTexts) ? rawTexts : []) {
      const norm = normalizeSource(raw);
      if (!norm || seen.has(norm)) continue;
      seen.add(norm);
      if (cache.has(norm)) {
        translations[norm] = cache.get(norm).zh;
      } else if (isTranslatableText(norm)) {
        misses.push(norm);
      }
    }

    if (!config.enabled || !misses.length || !fetchFn) {
      return { translations, cacheSize: cache.size, disabled: !config.enabled };
    }

    if (Date.now() < cooldownUntil) {
      return { translations, cacheSize: cache.size, rateLimited: true };
    }

    const waitPromises = [];
    const freshToFetch = [];
    for (const item of misses) {
      if (inFlight.has(item)) {
        waitPromises.push(inFlight.get(item).then(zh => {
          if (zh) translations[item] = zh;
        }).catch(() => {}));
      } else {
        freshToFetch.push(item);
      }
    }

    const chunks = [];
    let currentChunk = [];
    let currentChars = 0;
    for (const item of freshToFetch) {
      if (currentChunk.length >= BATCH_MAX_ITEMS || (currentChunk.length > 0 && currentChars + item.length > BATCH_MAX_CHARS)) {
        chunks.push(currentChunk);
        currentChunk = [];
        currentChars = 0;
      }
      currentChunk.push(item);
      currentChars += item.length;
    }
    if (currentChunk.length > 0) chunks.push(currentChunk);

    let updated = false;
    let lastError = null;
    for (const chunk of chunks) {
      const chunkPromise = requestBatchWithFallback(chunk);
      chunk.forEach((src, idx) => {
        inFlight.set(src, chunkPromise.then(arr => arr[idx] || ''));
      });
      try {
        const results = await chunkPromise;
        for (let i = 0; i < chunk.length; i++) {
          const zh = results[i];
          if (zh && zh !== chunk[i]) {
            cache.set(chunk[i], { zh, ts: Date.now() });
            translations[chunk[i]] = zh;
            updated = true;
          }
        }
      } catch (err) {
        lastError = err ? err.message : 'Translation failed';
        if (err && err.status === 429) {
          cooldownUntil = Date.now() + COOLDOWN_MS;
          break;
        }
      } finally {
        chunk.forEach(src => inFlight.delete(src));
      }
    }

    if (waitPromises.length > 0) await Promise.all(waitPromises);
    if (updated) save();
    return {
      translations,
      cacheSize: cache.size,
      error: lastError || undefined
    };
  }

  function clearCache() {
    cache.clear();
    if (fs.existsSync(cachePath)) fs.rmSync(cachePath, { force: true });
    return { cacheSize: 0 };
  }

  function getState() {
    return {
      config: { ...config },
      stats: {
        cacheCount: cache.size,
        cachePath,
        configPath
      }
    };
  }

  load();

  return {
    cachePath,
    configPath,
    getState,
    setConfig: saveConfig,
    translateBatch,
    seedEntries,
    clearCache,
    size: () => cache.size
  };
}

function registerElectronLiveBridge(ipcMain, net, options = {}) {
  if (!ipcMain || typeof ipcMain.handle !== 'function') return null;
  const fetchFn = net && typeof net.fetch === 'function' ? net.fetch.bind(net) : (typeof fetch === 'function' ? fetch : null);
  const service = createLiveBridgeService({ ...options, fetchFn });

  ipcMain.handle('agy-companion:get-state', () => service.getState());
  ipcMain.handle('agy-companion:set-config', (_event, nextCfg) => {
    const updated = service.setConfig(nextCfg);
    if (options.BrowserWindow && typeof options.BrowserWindow.getAllWindows === 'function') {
      for (const win of options.BrowserWindow.getAllWindows()) {
        try {
          if (!win.isDestroyed()) win.webContents.send('agy-companion:config-changed', updated);
        } catch (_) {}
      }
    }
    return service.getState();
  });
  ipcMain.handle('agy-companion:translate-batch', async (_event, payload) => {
    return service.translateBatch((payload && payload.texts) || []);
  });
  ipcMain.handle('agy-companion:clear-cache', async () => {
    service.clearCache();
    return { ok: true };
  });
  return service;
}

module.exports = {
  createLiveBridgeService,
  registerElectronLiveBridge,
  defaultCachePath,
  postProcessTranslatedText,
  isTranslatableText
};
