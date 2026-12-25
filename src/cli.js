#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');
const asar = require('@electron/asar');

const pkg = require('../package.json');
const { loadLocalePack, listAvailableLocales, buildPrewarmLiveCache } = require('./locale-loader');
const { createLiveBridgeService, defaultCachePath } = require('./live-bridge-main');
const {
  SHELL_MARKER_START,
  patchMenuFileContent,
  buildMainFrameInjectorCode,
  buildPreloadBootstrapCode,
  stripCompanionBlock
} = require('./shell-patch');

const META_FILE = '.antigravity_companion_meta.json';
const BACKUP_FILE = 'app.asar.companion-orig.bak';
const STAGED_FILE = 'app.asar.companion.staged';

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function findAsarPath(customPath) {
  if (customPath) {
    const resolved = path.resolve(customPath);
    if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) return resolved;
    const direct = path.join(resolved, 'resources', 'app.asar');
    if (fs.existsSync(direct)) return direct;
    const inRes = path.join(resolved, 'app.asar');
    if (fs.existsSync(inRes)) return inRes;
    return null;
  }

  const candidates = [];
  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    candidates.push(path.join(local, 'Programs', 'antigravity', 'resources', 'app.asar'));
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Antigravity.app/Contents/Resources/app.asar');
    candidates.push(path.join(os.homedir(), 'Applications', 'Antigravity.app', 'Contents', 'Resources', 'app.asar'));
  } else {
    candidates.push('/opt/Antigravity/resources/app.asar');
    candidates.push('/usr/share/antigravity/resources/app.asar');
    candidates.push(path.join(os.homedir(), 'Applications', 'Antigravity', 'resources', 'app.asar'));
  }
  return candidates.find(p => fs.existsSync(p)) || null;
}

function isClientRunning() {
  try {
    if (process.platform === 'win32') {
      const out = execFileSync('tasklist', ['/FI', 'IMAGENAME eq Antigravity.exe', '/NH'], { encoding: 'utf8', windowsHide: true });
      return out.toLowerCase().includes('antigravity.exe');
    }
    const out = execFileSync('pgrep', ['-fi', 'Antigravity'], { encoding: 'utf8' });
    return out.trim().length > 0;
  } catch (_) {
    return false;
  }
}

function isAsarPatched(asarPath) {
  try {
    if (typeof asar.uncacheAll === 'function') asar.uncacheAll();
    const preload = asar.extractFile(asarPath, 'dist/preload.js').toString('utf8');
    return preload.includes(SHELL_MARKER_START);
  } catch (_) {
    return false;
  }
}

async function installCompanion({ customPath, locale = 'zh-CN', noKill = false } = {}) {
  const asarPath = findAsarPath(customPath);
  if (!asarPath) {
    throw new Error('Antigravity app.asar not found. Specify --path "<app-dir-or-asar>".');
  }

  const resDir = path.dirname(asarPath);
  const bakPath = path.join(resDir, BACKUP_FILE);
  const metaPath = path.join(resDir, META_FILE);
  const stagedPath = path.join(resDir, STAGED_FILE);
  const localePack = loadLocalePack(locale);

  // 1. Pristine backup protection: never overwrite backup with an already-patched asar
  const alreadyPatched = isAsarPatched(asarPath);
  if (!alreadyPatched) {
    const curSha = sha256File(asarPath);
    const bakSha = fs.existsSync(bakPath) ? sha256File(bakPath) : null;
    if (curSha !== bakSha) {
      fs.copyFileSync(asarPath, bakPath);
    }
  } else if (!fs.existsSync(bakPath)) {
    throw new Error('Current app.asar is already patched and no pristine backup exists.');
  }

  // 2. Always build cleanly from the pristine backup to guarantee idempotency
  const baseAsar = fs.existsSync(bakPath) ? bakPath : asarPath;
  const origSha = sha256File(baseAsar);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-companion-unpack-'));
  const tmpNewAsar = path.join(os.tmpdir(), `agy-companion-build-${process.pid}-${Date.now()}.asar`);

  try {
    asar.extractAll(baseAsar, tmpDir);

    // Inject main-process live translation bridge module
    const bridgeSrc = path.join(__dirname, 'live-bridge-main.js');
    fs.copyFileSync(bridgeSrc, path.join(tmpDir, 'dist', 'agyCompanionLiveBridge.js'));

    // Patch dist/preload.js
    const preloadPath = path.join(tmpDir, 'dist', 'preload.js');
    if (fs.existsSync(preloadPath)) {
      const runtimeSource = fs.readFileSync(path.join(__dirname, 'companion-runtime.js'), 'utf8');
      const cleaned = stripCompanionBlock(fs.readFileSync(preloadPath, 'utf8'));
      const injected = cleaned + '\n' + buildPreloadBootstrapCode(runtimeSource, localePack);
      fs.writeFileSync(preloadPath, injected, 'utf8');
    }

    // Patch dist/main.js for IPC bridge & Swarm/Apps blob iframe enhancement
    const mainPath = path.join(tmpDir, 'dist', 'main.js');
    if (fs.existsSync(mainPath)) {
      const cleaned = stripCompanionBlock(fs.readFileSync(mainPath, 'utf8'));
      const injected = cleaned + '\n' + buildMainFrameInjectorCode(localePack.nativeShell);
      fs.writeFileSync(mainPath, injected, 'utf8');
    }

    // Patch native menu / tray labels
    for (const rel of ['dist/menu.js', 'dist/tray.js']) {
      const p = path.join(tmpDir, rel);
      if (fs.existsSync(p)) {
        const patched = patchMenuFileContent(fs.readFileSync(p, 'utf8'), localePack.nativeShell.menus);
        fs.writeFileSync(p, patched, 'utf8');
      }
    }

    // Repack without modifying app.asar.unpacked
    await asar.createPackageWithOptions(tmpDir, tmpNewAsar, { unpackDir: undefined });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // Prewarm curated local cache for instant zero-latency slash & plugin rendering
  const liveSvc = createLiveBridgeService({ targetLang: localePack.targetLiveLang });
  liveSvc.seedEntries(buildPrewarmLiveCache(localePack));

  const builtSha = sha256File(tmpNewAsar);
  const meta = {
    companionVersion: pkg.version,
    locale: localePack.locale,
    origSha256: origSha,
    patchedSha256: builtSha,
    updatedAt: new Date().toISOString()
  };

  // Apply directly or stage for safe swap on exit
  const running = !customPath && isClientRunning();
  if (running && (noKill || process.env.ANTIGRAVITY_AGENT === '1')) {
    fs.copyFileSync(tmpNewAsar, stagedPath);
    fs.rmSync(tmpNewAsar, { force: true });
    fs.writeFileSync(metaPath, JSON.stringify({ ...meta, staged: true }, null, 2) + '\n', 'utf8');
    return { status: 'staged', asarPath, stagedPath, meta };
  }

  try {
    fs.copyFileSync(tmpNewAsar, asarPath);
    if (typeof asar.uncacheAll === 'function') asar.uncacheAll();
    fs.rmSync(tmpNewAsar, { force: true });
    if (fs.existsSync(stagedPath)) fs.rmSync(stagedPath, { force: true });
    fs.writeFileSync(metaPath, JSON.stringify({ ...meta, staged: false }, null, 2) + '\n', 'utf8');
    return { status: 'installed', asarPath, meta };
  } catch (err) {
    if (err.code === 'EBUSY' || err.code === 'EPERM') {
      fs.copyFileSync(tmpNewAsar, stagedPath);
      fs.rmSync(tmpNewAsar, { force: true });
      fs.writeFileSync(metaPath, JSON.stringify({ ...meta, staged: true }, null, 2) + '\n', 'utf8');
      return { status: 'staged', asarPath, stagedPath, meta };
    }
    if (fs.existsSync(tmpNewAsar)) fs.rmSync(tmpNewAsar, { force: true });
    throw err;
  }
}

function restoreCompanion({ customPath } = {}) {
  const asarPath = findAsarPath(customPath);
  if (!asarPath) throw new Error('Antigravity app.asar not found.');

  const resDir = path.dirname(asarPath);
  const bakPath = path.join(resDir, BACKUP_FILE);
  const metaPath = path.join(resDir, META_FILE);
  const stagedPath = path.join(resDir, STAGED_FILE);

  const curPatched = isAsarPatched(asarPath);
  if (!curPatched) {
    for (const f of [bakPath, metaPath, stagedPath]) {
      if (fs.existsSync(f)) fs.rmSync(f, { force: true });
    }
    return { status: 'already-clean', asarPath };
  }

  if (!fs.existsSync(bakPath)) {
    throw new Error(`Backup not found: ${bakPath}`);
  }

  fs.copyFileSync(bakPath, asarPath);
  if (typeof asar.uncacheAll === 'function') asar.uncacheAll();
  for (const f of [bakPath, metaPath, stagedPath]) {
    if (fs.existsSync(f)) fs.rmSync(f, { force: true });
  }
  return { status: 'restored', asarPath };
}

function getStatus({ customPath } = {}) {
  const asarPath = findAsarPath(customPath);
  if (!asarPath) return { found: false };
  const resDir = path.dirname(asarPath);
  const metaPath = path.join(resDir, META_FILE);
  const bakPath = path.join(resDir, BACKUP_FILE);
  const stagedPath = path.join(resDir, STAGED_FILE);
  let meta = null;
  try {
    if (fs.existsSync(metaPath)) meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  } catch (_) {}
  return {
    found: true,
    asarPath,
    running: isClientRunning(),
    patched: isAsarPatched(asarPath),
    hasBackup: fs.existsSync(bakPath),
    hasStaged: fs.existsSync(stagedPath),
    meta,
    availableLocales: listAvailableLocales().map(l => l.id)
  };
}

async function launchSelfHealing({ customPath, locale = 'zh-CN' } = {}) {
  const asarPath = findAsarPath(customPath);
  if (!asarPath) throw new Error('Antigravity installation not found.');
  const resDir = path.dirname(asarPath);
  const appDir = path.dirname(resDir);
  const stagedPath = path.join(resDir, STAGED_FILE);
  const metaPath = path.join(resDir, META_FILE);

  if (!isClientRunning()) {
    if (fs.existsSync(stagedPath)) {
      fs.copyFileSync(stagedPath, asarPath);
      fs.rmSync(stagedPath, { force: true });
    }
    let needsInstall = !isAsarPatched(asarPath);
    if (!needsInstall && fs.existsSync(metaPath)) {
      try {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        if (meta.companionVersion !== pkg.version || meta.patchedSha256 !== sha256File(asarPath)) {
          needsInstall = true;
        }
      } catch (_) {
        needsInstall = true;
      }
    }
    if (needsInstall) {
      await installCompanion({ customPath, locale, noKill: true });
    }
  }

  if (process.platform === 'win32') {
    const exe = path.join(appDir, 'Antigravity.exe');
    if (fs.existsSync(exe)) {
      const child = spawn(exe, [], { cwd: appDir, detached: true, stdio: 'ignore' });
      child.unref();
    }
  } else if (process.platform === 'darwin') {
    spawn('open', ['-a', 'Antigravity'], { detached: true, stdio: 'ignore' }).unref();
  }
}

function createWindowsShortcut() {
  if (process.platform !== 'win32') {
    throw new Error('Desktop shortcut creation is currently implemented for Windows.');
  }
  const asarPath = findAsarPath();
  if (!asarPath) throw new Error('Antigravity installation not found.');
  const exe = path.join(path.dirname(path.dirname(asarPath)), 'Antigravity.exe');
  const vbsPath = path.join(os.homedir(), '.gemini', 'antigravity-companion-launch.vbs');
  fs.mkdirSync(path.dirname(vbsPath), { recursive: true });
  const vbs = `Set WshShell = CreateObject("WScript.Shell")\r\nWshShell.Run """${process.execPath}"" ""${__filename}"" launch", 0, False\r\n`;
  fs.writeFileSync(vbsPath, vbs, 'utf8');

  const desktop = path.join(os.homedir(), 'Desktop');
  const lnkPath = path.join(desktop, 'Antigravity Chinese Companion.lnk');
  const ps = `$s=(New-Object -ComObject WScript.Shell).CreateShortcut('${lnkPath}');$s.TargetPath='wscript.exe';$s.Arguments='"${vbsPath}"';$s.IconLocation='${exe},0';$s.Description='Antigravity Chinese Companion';$s.Save()`;
  execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], { windowsHide: true });
  return { lnkPath, vbsPath };
}

function parseCliArgs(argv) {
  const args = argv.slice(2);
  const cmd = args[0] || 'help';
  let customPath = null;
  let locale = 'zh-CN';
  for (let i = 1; i < args.length; i++) {
    if (args[i] === '--path' && args[i + 1]) { customPath = args[++i]; }
    else if (args[i] === '--locale' && args[i + 1]) { locale = args[++i]; }
  }
  return { cmd, customPath, locale };
}

function printHelp() {
  console.log(`Antigravity Chinese Companion v${pkg.version}

Usage:
  node src/cli.js install [--locale zh-CN] [--path <dir|app.asar>]
  node src/cli.js restore [--path <dir|app.asar>]
  node src/cli.js status  [--path <dir|app.asar>]
  node src/cli.js launch  [--locale zh-CN]
  node src/cli.js shortcut
  node src/cli.js prewarm [--locale zh-CN]
  node src/cli.js clear-cache
  node src/cli.js help`);
}

if (require.main === module) {
  (async () => {
    const { cmd, customPath, locale } = parseCliArgs(process.argv);
    try {
      switch (cmd) {
        case 'install': {
          const res = await installCompanion({ customPath, locale });
          console.log(res.status === 'staged'
            ? `Companion staged at ${res.stagedPath}. Close and reopen Antigravity to apply.`
            : `Companion v${pkg.version} (${locale}) installed to ${res.asarPath}.`);
          break;
        }
        case 'restore': {
          const res = restoreCompanion({ customPath });
          console.log(`Restore result: ${res.status} (${res.asarPath})`);
          break;
        }
        case 'status': {
          console.log(JSON.stringify(getStatus({ customPath }), null, 2));
          break;
        }
        case 'launch': {
          await launchSelfHealing({ customPath, locale });
          break;
        }
        case 'shortcut': {
          const res = createWindowsShortcut();
          console.log(`Created desktop shortcut: ${res.lnkPath}`);
          break;
        }
        case 'prewarm': {
          const localePack = loadLocalePack(locale);
          const svc = createLiveBridgeService({ targetLang: localePack.targetLiveLang });
          const seeded = svc.seedEntries(buildPrewarmLiveCache(localePack));
          const res = await svc.prewarmLocalExtensions();
          console.log(`Prewarm complete (${locale}): seeded=${seeded}, discovered=${res.discovered}, newlyTranslated=${res.translated}, totalCache=${svc.size()}`);
          break;
        }
        case 'clear-cache': {
          createLiveBridgeService().clearCache();
          console.log(`Cleared live translation cache (${defaultCachePath()}).`);
          break;
        }
        default:
          printHelp();
      }
    } catch (err) {
      console.error('Error:', err.message);
      process.exit(1);
    }
  })();
}

module.exports = {
  installCompanion,
  restoreCompanion,
  getStatus,
  launchSelfHealing,
  findAsarPath,
  isAsarPatched,
  META_FILE,
  BACKUP_FILE,
  STAGED_FILE
};
