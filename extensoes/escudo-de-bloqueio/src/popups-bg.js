// Controle de popups da extensao (estilo Popup Blocker strict), sem depender do navegador.
// Decisao: site na excecao de login > regra do usuario > lista de bloqueio > modo.
// Quando precisa perguntar, fecha a aba criada e mostra uma janela de aviso (aviso.html).
const POPUPS_REGRAS = 'popupsRegras';
const POPUPS_MODO = 'popupsModo';
const POPUPS_EXCECOES = ['google.com', 'accounts.google.com', 'microsoft.com', 'live.com', 'apple.com', 'github.com',
  'facebook.com', 'paypal.com', 'mercadopago.com.br'];
const DUPLOS_TLD = new Set(['co.uk', 'com.br', 'net.br', 'org.br', 'gov.br', 'edu.br', 'co.jp', 'com.au']);

function hostDe(url) { try { return new URL(String(url)).hostname.toLowerCase(); } catch { return ''; } }
function ehWebUrl(url) { return /^https?:\/\//i.test(String(url || '')); }

function dominioRegistravel(url) {
  const p = hostDe(url).split('.').filter(Boolean);
  if (p.length >= 3 && DUPLOS_TLD.has(p.slice(-2).join('.'))) return p.slice(-3).join('.');
  return p.slice(-2).join('.');
}

function hostNaLista(host, hosts) {
  const p = host.split('.');
  for (let i = 0; i < p.length - 1; i++) if (hosts.has(p.slice(i).join('.'))) return true;
  return false;
}

// Funcao pura: testada em node. hosts e um Set de dominios bloqueados pelas listas.
function decidirPopupPuro({ origem, destino, regras = {}, modo = 'perguntar', hosts = new Set() }) {
  if (!ehWebUrl(destino)) return { acao: 'permitir', motivo: 'pagina-interna' };
  if (!ehWebUrl(origem)) return { acao: 'permitir', motivo: 'origem-interna' };
  const site = dominioRegistravel(origem);
  if (dominioRegistravel(destino) === site) return { acao: 'permitir', motivo: 'mesmo-site', site };
  const dest = dominioRegistravel(destino);
  if (POPUPS_EXCECOES.includes(dest)) return { acao: 'permitir', motivo: 'excecao-login', site };
  if (regras[site] === 'permitir') return { acao: 'permitir', motivo: 'regra-do-site', site };
  if (regras[site] === 'bloquear') return { acao: 'bloquear', motivo: 'regra-do-site', site };
  const naLista = hostNaLista(hostDe(destino), hosts);
  if (modo === 'silencioso' && naLista) return { acao: 'bloquear', motivo: 'lista', site };
  return { acao: 'perguntar', motivo: naLista ? 'lista' : 'terceiro', site };
}

async function popupsEstado() {
  const o = await chrome.storage.local.get([POPUPS_REGRAS, POPUPS_MODO]);
  return { regras: o[POPUPS_REGRAS] || {}, modo: o[POPUPS_MODO] || 'perguntar' };
}

async function popupsListar() {
  const s = await popupsEstado();
  return { modo: s.modo, regras: Object.entries(s.regras).map(([site, acao]) => ({ site, acao })) };
}

async function popupsDefinir(site, acao) {
  const s = await popupsEstado();
  if (acao === 'padrao') delete s.regras[site]; else s.regras[site] = acao;
  await chrome.storage.local.set({ [POPUPS_REGRAS]: s.regras });
  return popupsListar();
}

async function popupsDefinirModo(modo) {
  if (modo !== 'perguntar' && modo !== 'silencioso') throw new Error('Modo inválido.');
  await chrome.storage.local.set({ [POPUPS_MODO]: modo });
  return popupsListar();
}

// Abas criadas por outra aba (window.open ou target=_blank) passam por aqui.
const popupsAguardando = new Map();   // tabId -> tabId de origem (quando a URL ainda nao chegou)

async function tratarPopup(tabId, origemTabId, destino) {
  let origem = '';
  try { origem = (await chrome.tabs.get(origemTabId)).url || ''; } catch { return; }
  const s = await popupsEstado();
  const { hosts } = await condicoesRemotas();
  const d = decidirPopupPuro({ origem, destino, regras: s.regras, modo: s.modo, hosts });
  if (d.acao === 'permitir') return;
  try { await chrome.tabs.remove(tabId); } catch { /* aba ja fechada */ }
  if (d.acao === 'bloquear') return;
  const id = Math.random().toString(36).slice(2, 10);
  const pend = (await chrome.storage.session.get('popupsPendentes')).popupsPendentes || {};
  pend[id] = { url: destino, origem, site: d.site, motivo: d.motivo };
  await chrome.storage.session.set({ popupsPendentes: pend });
  await chrome.windows.create({ url: chrome.runtime.getURL('aviso.html?id=' + id), type: 'popup',
    width: 480, height: 250, focused: true });
}

async function popupResposta(id, acao) {
  const pend = (await chrome.storage.session.get('popupsPendentes')).popupsPendentes || {};
  const p = pend[id];
  delete pend[id];
  await chrome.storage.session.set({ popupsPendentes: pend });
  if (!p) return { ok: false };
  if (acao === 'sempre') await popupsDefinir(p.site, 'permitir');
  if (acao === 'bloquear') await popupsDefinir(p.site, 'bloquear');
  if (acao === 'abrir' || acao === 'sempre') await chrome.tabs.create({ url: p.url });
  return { ok: true };
}

chrome.tabs.onCreated.addListener(async (tab) => {
  if (tab.openerTabId == null) return;
  const url = tab.pendingUrl || tab.url || '';
  if (ehWebUrl(url)) await tratarPopup(tab.id, tab.openerTabId, url);
  else popupsAguardando.set(tab.id, tab.openerTabId);
});

chrome.tabs.onUpdated.addListener(async (tabId, info) => {
  if (!popupsAguardando.has(tabId) || !info.url) return;
  const origem = popupsAguardando.get(tabId);
  popupsAguardando.delete(tabId);
  if (ehWebUrl(info.url)) await tratarPopup(tabId, origem, info.url);
});

if (typeof module !== 'undefined') module.exports = { decidirPopupPuro, dominioRegistravel, hostNaLista, POPUPS_EXCECOES };
