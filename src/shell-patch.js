'use strict';

const SHELL_MARKER_START = '/* AGY_COMPANION_SHELL_START */';
const SHELL_MARKER_END = '/* AGY_COMPANION_SHELL_END */';

function escapeJsString(str) {
  return JSON.stringify(String(str));
}

function patchMenuFileContent(source, menuMap) {
  if (!source || !menuMap) return source;
  let next = source;
  for (const [en, zh] of Object.entries(menuMap)) {
    const escapedEn = en.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(label\\s*:\\s*)(["'])${escapedEn}\\2`, 'g');
    next = next.replace(re, `$1${escapeJsString(zh)}`);
  }
  return next;
}

function buildMainFrameInjectorCode(shellPack) {
  const swarmMap = JSON.stringify((shellPack && shellPack.swarmFrame) || {});
  const appsMap = JSON.stringify((shellPack && shellPack.appsFrame) || {});
  return `
${SHELL_MARKER_START}
;(function(){
  try {
    const { app, ipcMain, net } = require('electron');
    const { registerElectronLiveBridge } = require('./agyCompanionLiveBridge.js');
    registerElectronLiveBridge(ipcMain, net);
    const SWARM_MAP = ${swarmMap};
    const APPS_MAP = ${appsMap};
    if (app && typeof app.on === 'function') {
      app.on('web-contents-created', (_ev, contents) => {
        if (!contents || typeof contents.on !== 'function') return;
        contents.on('did-frame-finish-load', (_e, isMainFrame, frameProcessId, frameRoutingId) => {
          if (isMainFrame) return;
          try {
            const frame = contents.mainFrame && contents.mainFrame.framesInSubtree
              ? contents.mainFrame.framesInSubtree.find(f => f.processId === frameProcessId && f.routingId === frameRoutingId)
              : null;
            if (!frame || !String(frame.url || '').startsWith('blob:')) return;
            const script = '(function(maps){' +
              'const walk=function(dict){' +
              'const w=document.createTreeWalker(document.body||document.documentElement,4);' +
              'let n;while((n=w.nextNode())){const t=(n.nodeValue||"").trim();if(dict[t])n.nodeValue=n.nodeValue.replace(t,dict[t]);}' +
              '};' +
              'const title=(document.title||"");' +
              'const dict=title.includes("Swarm")?maps.swarm:(title.includes("Apps")?maps.apps:null);' +
              'if(dict){walk(dict);new MutationObserver(function(){walk(dict);}).observe(document.documentElement,{childList:true,subtree:true});}' +
              '})(' + JSON.stringify({ swarm: SWARM_MAP, apps: APPS_MAP }) + ');';
            frame.executeJavaScript(script).catch(() => {});
          } catch (_) {}
        });
      });
    }
  } catch (_) {}
})();
${SHELL_MARKER_END}
`;
}

function buildPreloadBootstrapCode(runtimeSource, localePack) {
  const serializedPack = JSON.stringify({
    locale: localePack.locale,
    slashCommands: localePack.slashCommands,
    builtinSkills: localePack.builtinSkills,
    nativeGaps: localePack.nativeGaps,
    nativePolish: localePack.nativePolish,
    pluginDescriptions: localePack.pluginDescriptions
  });
  return `
${SHELL_MARKER_START}
;(function(){
  try {
    ${runtimeSource}
    const api = (typeof window !== 'undefined' && window.__AGY_COMPANION_RUNTIME__) || null;
    if (!api) return;
    let bridge = null;
    try {
      const electron = require('electron');
      if (electron && electron.ipcRenderer) {
        bridge = {
          translateBatch: (texts) => electron.ipcRenderer.invoke('agy-companion:translate-batch', { texts }),
          clearCache: () => electron.ipcRenderer.invoke('agy-companion:clear-cache')
        };
      }
    } catch (_) {}
    const pack = ${serializedPack};
    const boot = () => api.startCompanionRuntime({ window, document, pack, bridge });
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', boot, { once: true });
    } else {
      boot();
    }
  } catch (_) {}
})();
${SHELL_MARKER_END}
`;
}

function stripCompanionBlock(content) {
  const start = content.indexOf(SHELL_MARKER_START);
  const end = content.indexOf(SHELL_MARKER_END);
  if (start === -1 || end === -1 || end < start) return content;
  return (content.slice(0, start) + content.slice(end + SHELL_MARKER_END.length)).trimEnd() + '\n';
}

module.exports = {
  SHELL_MARKER_START,
  SHELL_MARKER_END,
  patchMenuFileContent,
  buildMainFrameInjectorCode,
  buildPreloadBootstrapCode,
  stripCompanionBlock
};
