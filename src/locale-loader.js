'use strict';

const fs = require('fs');
const path = require('path');

const LOCALES_DIR = path.join(__dirname, '..', 'locales');

function listAvailableLocales(localesRoot = LOCALES_DIR) {
  if (!fs.existsSync(localesRoot)) return [];
  const results = [];
  for (const entry of fs.readdirSync(localesRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const manifestPath = path.join(localesRoot, entry.name, 'manifest.json');
    if (!fs.existsSync(manifestPath)) continue;
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    results.push({
      id: manifest.locale || entry.name,
      dir: path.join(localesRoot, entry.name),
      manifest
    });
  }
  return results.sort((a, b) => a.id.localeCompare(b.id));
}

function loadLocalePack(localeId = 'zh-CN', localesRoot = LOCALES_DIR) {
  const dir = path.join(localesRoot, localeId);
  const manifestPath = path.join(dir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Locale pack not found: ${localeId}`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const files = manifest.files || {};

  function readJson(key, fallback) {
    if (!files[key]) return fallback;
    const full = path.join(dir, files[key]);
    if (!fs.existsSync(full)) return fallback;
    return JSON.parse(fs.readFileSync(full, 'utf8'));
  }

  const slashCommands = readJson('slashCommands', {});
  const builtinSkills = readJson('builtinSkills', {});
  const nativeGaps = readJson('nativeGaps', { exact: {}, patterns: [] });
  const nativePolish = readJson('nativePolish', { exact: {}, prefixes: [] });
  const nativeShell = readJson('nativeShell', { menus: {}, swarmFrame: {}, appsFrame: {} });
  const pluginDescriptions = readJson('pluginDescriptions', {});

  return {
    locale: manifest.locale || localeId,
    displayName: manifest.displayName || localeId,
    matchPrefixes: Array.isArray(manifest.matchPrefixes) ? manifest.matchPrefixes : [localeId.toLowerCase()],
    targetLiveLang: manifest.targetLiveLang || localeId,
    slashCommands,
    builtinSkills,
    nativeGaps,
    nativePolish,
    nativeShell,
    pluginDescriptions
  };
}

function buildPrewarmLiveCache(pack) {
  const entries = Object.create(null);
  const now = Date.now();
  const put = (source, translation) => {
    const norm = String(source || '').replace(/\s+/g, ' ').trim();
    if (!norm || !translation) return;
    entries[norm] = { zh: translation, ts: now };
    if (norm.includes('`')) {
      const stripped = norm.replace(/`/g, '');
      if (!entries[stripped]) entries[stripped] = { zh: translation, ts: now };
    }
  };

  for (const item of Object.values(pack.builtinSkills || {})) {
    if (item && item.source && item.translation) put(item.source, item.translation);
  }
  for (const [source, item] of Object.entries(pack.pluginDescriptions || {})) {
    if (item && item.translation) put(source, item.translation);
  }
  return entries;
}

module.exports = {
  LOCALES_DIR,
  listAvailableLocales,
  loadLocalePack,
  buildPrewarmLiveCache
};
