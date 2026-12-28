// Preload da extensao para as paginas chrome-extension:// (popup e configuracoes).
// Expoe window.__escudoV3 e encaminha tudo ao motor desta propria extensao.
const { contextBridge, ipcRenderer } = require('electron');

function chamar(api, args) {
  const a = Array.isArray(args) ? args : [args || {}];
  return ipcRenderer.invoke('cw-escudo-v3', { api, args: a });
}

try {
  contextBridge.exposeInMainWorld('__escudoV3', chamar);
} catch (e) {
  try { window.__escudoV3 = chamar; } catch {}
}
