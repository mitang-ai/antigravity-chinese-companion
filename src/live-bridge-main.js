'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const MAX_CACHE_ENTRIES = 12000;
const COOLDOWN_MS = 30000;

function normalizeSource(text) {
  return typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
}

function defaultCachePath() {
  return path.join(os.homedir(), '.gemini', 'antigravity', 'companion-live-cache.json');
}

function atomicWriteJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, filePath);
}

async function fetchWithTimeout(fetchFn, url, timeoutMs = 8000) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => { try { controller.abort(); } catch (_) {} }, timeoutMs) : null;
  try {
    return await fetchFn(url, {
      method: 'GET',
      headers: { 'Accept': 'application/json, text/plain, */*' },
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
  if (!res || !res.ok) throw new Error('clients5 HTTP ' + (res ? res.status : 'unknown'));
  const json = await res.json();
  if (typeof json === 'string' && texts.length === 1) return [json];
  if (!Array.isArray(json) || json.length !== texts.length) throw new Error('clients5 payload mismatch');
  return json.map(item => (typeof item === 'string' ? item : (Array.isArray(item) && typeof item[0] === 'string' ? item[0] : '')));
}

async function queryGtx(text, targetLang, fetchFn) {
  const params = new URLSearchParams({ client: 'gtx', sl: 'auto', tl: targetLang, dt: 't', q: text });
  const res = await fetchWithTimeout(fetchFn, 'https://translate.googleapis.com/translate_a/single?' + params.toString());
  if (!res || !res.ok) throw new Error('gtx HTTP ' + (res ? res.status : 'unknown'));
  const json = await res.json();
  if (!Array.isArray(json) || !Array.isArray(json[0])) throw new Error('gtx payload mismatch');
  return json[0].map(seg => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : '')).join('');
}

function createLiveBridgeService(options = {}) {
  const cachePath = options.cachePath || defaultCachePath();
  const targetLang = options.targetLang || 'zh-CN';
  const fetchFn = options.fetchFn || (typeof fetch === 'function' ? fetch : null);
  const cache = new Map();
  let cooldownUntil = 0;

  function load() {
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

  async function translateBatch(rawTexts) {
    const translations = Object.create(null);
    const misses = [];
    for (const raw of Array.isArray(rawTexts) ? rawTexts : []) {
      const norm = normalizeSource(raw);
      if (!norm) continue;
      if (cache.has(norm)) {
        translations[norm] = cache.get(norm).zh;
      } else if (!misses.includes(norm)) {
        misses.push(norm);
      }
    }

    if (!misses.length || !fetchFn || Date.now() < cooldownUntil) {
      return { translations, cacheSize: cache.size };
    }

    let updated = false;
    try {
      const results = await queryClients5(misses, targetLang, fetchFn);
      for (let i = 0; i < misses.length; i++) {
        if (results[i] && results[i] !== misses[i]) {
          cache.set(misses[i], { zh: results[i], ts: Date.now() });
          translations[misses[i]] = results[i];
          updated = true;
        }
      }
    } catch (_) {
      for (const item of misses) {
        try {
          const single = await queryGtx(item, targetLang, fetchFn);
          if (single && single !== item) {
            cache.set(item, { zh: single, ts: Date.now() });
            translations[item] = single;
            updated = true;
          }
        } catch (err) {
          cooldownUntil = Date.now() + COOLDOWN_MS;
          break;
        }
      }
    }

    if (updated) save();
    return { translations, cacheSize: cache.size };
  }

  function clearCache() {
    cache.clear();
    if (fs.existsSync(cachePath)) fs.rmSync(cachePath, { force: true });
  }

  load();

  return {
    cachePath,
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
  defaultCachePath
};
