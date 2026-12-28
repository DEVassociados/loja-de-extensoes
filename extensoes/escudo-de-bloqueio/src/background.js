// Servico da extensao: aplica as regras (estaticas das listas + personalizadas + excecoes por site)
// e responde a interface (popup e configuracoes) pela mensagem "escudo".
importScripts('filtros.js');

const BASE_ID_DINAMICA = 1000000;
const PADRAO = {
  ativo: true, redeOff: [], cosmeticoOff: [], personalizadas: '', personais: [], listas: [],
  bloqueios: 0, eventos: [],
  autoAtivo: true, autoIntervaloHoras: 6, autoPerfil: 'equilibrado', autoListasOff: [], autoUltima: 0,
  popupModo: 'strict', popupPermitidos: [], popupBloqueados: [], popupsBloqueados: 0, popupsPermitidos: 0,
};
// Limite do Chrome para regras dinamicas. As listas usam o que sobrar depois das regras do usuario.
const LIMITE_DINAMICAS = 30000;
const LIMITE_IMPORTACAO = 300000;
const SITE = /^[a-z0-9.-]{1,253}$/;

async function estado() {
  return { ...PADRAO, ...(await chrome.storage.local.get(Object.keys(PADRAO))) };
}

// Recria todas as regras dinamicas a partir do estado. Chamado sempre que algo muda.
async function reaplicar() {
  const s = await estado();
  const antigas = (await chrome.declarativeNetRequest.getDynamicRules()).map((r) => r.id);
  const regras = [];
  let id = BASE_ID_DINAMICA;
  const analise = FILTROS.analisar(s.personalizadas);
  let listasAplicadas = 0;
  let listasTotal = 0;

  if (s.ativo) {
    // Site com bloqueio desativado: todas as requisicoes dentro da pagina dele sao permitidas.
    for (const host of s.redeOff) {
      regras.push({ id: id++, priority: 3, action: { type: 'allowAllRequests' },
        condition: { requestDomains: [host], resourceTypes: ['main_frame', 'sub_frame'] } });
    }
    for (const cond of analise.bloqueio) {
      if (regras.length >= 29000) break;
      regras.push({ id: id++, priority: 1, action: { type: 'block' }, condition: cond });
    }
    for (const cond of analise.excecao) {
      if (regras.length >= 29000) break;
      regras.push({ id: id++, priority: 4, action: { type: 'allow' }, condition: cond });
    }
    // Listas importadas: uma regra por dominio, no que sobrar do limite do Chrome.
    const disponivel = Math.max(0, LIMITE_DINAMICAS - regras.length);
    const dominios = await dominiosDasListas(s.listas);
    listasTotal = dominios.length;
    for (const d of dominios) {
      if (listasAplicadas >= disponivel) break;
      regras.push({ id: id++, priority: 1, action: { type: 'block' }, condition: { urlFilter: '||' + d + '^' } });
      listasAplicadas++;
    }
  }
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: antigas, addRules: regras });
  await chrome.declarativeNetRequest.updateEnabledRulesets({
    enableRulesetIds: s.ativo ? ['anuncios', 'popunder', 'essenciais'] : [],
    disableRulesetIds: s.ativo ? [] : ['anuncios', 'popunder', 'essenciais'],
  });
  // Ocultacao: guarda as regras personalizadas de elementos para o conteudo da pagina usar.
  const personais = analise.cosmetico.map((c) => ({ dominios: c.dominios, sel: c.sel }));
  await chrome.storage.local.set({ personais, listasAplicadas, listasTotal });
  return { regras: regras.length, ignoradas: analise.ignoradas, listasAplicadas, listasTotal };
}

// Dominios de todas as listas importadas (cada lista guarda os seus em storage).
async function dominiosDasListas(listas) {
  const meta = Array.isArray(listas) ? listas : [];
  if (!meta.length) return [];
  const obj = await chrome.storage.local.get(meta.map((l) => 'lista:' + l.id));
  return meta.flatMap((l) => obj['lista:' + l.id] || []);
}

function hostValido(h) {
  const v = FILTROS.normalizaHost(h);
  if (!v || !SITE.test(v)) throw new Error('Endereço de site inválido.');
  return v;
}

function alterar(lista, host, ligar) {
  const i = lista.indexOf(host);
  if (ligar && i < 0) lista.push(host);
  if (!ligar && i >= 0) lista.splice(i, 1);
  return lista;
}

async function bloqueiosDaAba(tabId) {
  if (tabId == null || tabId < 0) return 0;
  try {
    const { rulesMatchedInfo } = await chrome.declarativeNetRequest.getMatchedRules({ tabId });
    return rulesMatchedInfo.length;
  } catch { return 0; }
}

async function tratar(nome, a) {
  switch (nome) {
    case 'estado': {
      const s = await estado();
      return { ativo: s.ativo, sitesDesativados: s.redeOff, sitesSemCosmetico: s.cosmeticoOff, listas: s.listas,
        personalizadas: FILTROS.analisar(s.personalizadas).bloqueio.length, regras: 0, fontes: 3, totalBloqueios: s.bloqueios || 0,
        auto: { ativo: s.autoAtivo, intervaloHoras: s.autoIntervaloHoras, perfil: s.autoPerfil,
          desativadas: s.autoListasOff, ultimaAtualizacao: s.autoUltima, listas: [] },
        popup: { modo: s.popupModo, permitidos: s.popupPermitidos, bloqueados: s.popupBloqueados,
          bloqueadosTotal: s.popupsBloqueados, permitidosTotal: s.popupsPermitidos, eventos: s.eventos || [] },
      };
    }
    case 'estatisticas': {
      const s = await estado();
      let regrasAtivas = 0;
      try { regrasAtivas = (await chrome.declarativeNetRequest.getDynamicRules()).length; } catch {}
      return { regrasAtivas, regrasIgnoradas: FILTROS.analisar(s.personalizadas).ignoradas,
        fontes: ['regras/anuncios.json', 'regras/popunder.json', 'regras/essenciais.json', 'dinamicas'],
        totalBloqueios: s.bloqueios || 0, popupsBloqueados: s.popupsBloqueados || 0,
        popupsPermitidos: s.popupsPermitidos || 0, sitesDesativados: s.redeOff.length,
        listasImportadas: s.listas.length, eventos: s.eventos || [] };
    }
    case 'aba': {
      try {
        const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
        return t ? { url: t.url || '', id: t.id } : null;
      } catch { return null; }
    }
    case 'testarUrl': {
      const analise = FILTROS.analisar((await estado()).personalizadas);
      const u = String(a.url || '');
      const bloq = analise.bloqueio.find((c) => c.urlFilter && u.toLowerCase().includes(c.urlFilter.replace(/^\|\||\^$/g, '')));
      const exc = analise.excecao.find((c) => c.urlFilter && u.toLowerCase().includes(c.urlFilter.replace(/^\|\||\^$/g, '')));
      if (exc) return { decisao: 'permitir', regra: '@@' + exc.urlFilter };
      if (bloq) return { decisao: 'bloquear', regra: bloq.urlFilter };
      return { decisao: 'nao-bloqueado', regra: '', origem: '' };
    }
    case 'auto.estado': {
      const s = await estado();
      return { ativo: s.autoAtivo, intervaloHoras: s.autoIntervaloHoras, perfil: s.autoPerfil,
        desativadas: s.autoListasOff, ultimaAtualizacao: s.autoUltima,
        listas: [], perfis: { equilibrado: { nome: 'Equilibrado (recomendado)', descricao: 'No Chrome/Edge as listas vêm do pacote da extensão.' } } };
    }
    case 'auto.configurar': {
      const s = await estado();
      await chrome.storage.local.set({
        autoAtivo: a.ativo !== undefined ? !!a.ativo : s.autoAtivo,
        autoIntervaloHoras: a.intervaloHoras ? Number(a.intervaloHoras) : s.autoIntervaloHoras,
        autoPerfil: a.perfil || s.autoPerfil,
      });
      return tratar('auto.estado', {});
    }
    case 'auto.listaAtiva': {
      const s = await estado();
      const off = new Set(s.autoListasOff);
      a.ativa ? off.delete(String(a.id)) : off.add(String(a.id));
      await chrome.storage.local.set({ autoListasOff: [...off] });
      return tratar('auto.estado', {});
    }
    case 'auto.atualizar':
      return { ok: 0, falhas: 0, mudou: 0, ignorado: true,
        motivo: 'No Chrome/Edge as listas são as do pacote; a atualização automática ocorre no Contas Web Navegador.' };
    case 'auto.restaurar': {
      await chrome.storage.local.set({ autoAtivo: true, autoIntervaloHoras: 6, autoPerfil: 'equilibrado', autoListasOff: [] });
      return tratar('auto.estado', {});
    }
    case 'auto.limparCache': return tratar('auto.estado', {});
    case 'popup.estado': {
      const s = await estado();
      return { modo: s.popupModo, permitidos: s.popupPermitidos, bloqueados: s.popupBloqueados,
        bloqueadosTotal: s.popupsBloqueados, permitidosTotal: s.popupsPermitidos, eventos: s.eventos || [] };
    }
    case 'popup.configurar': {
      const modo = typeof a === 'string' ? a : (a.modo || 'strict');
      if (['strict', 'auto', 'desligado'].includes(modo)) await chrome.storage.local.set({ popupModo: modo });
      return tratar('popup.estado', {});
    }
    case 'popup.site': {
      const s = await estado();
      const d = String(a.dominio || '').toLowerCase().replace(/^www\./, '').trim();
      if (!d || !SITE.test(d)) throw new Error('Domínio inválido.');
      let permitidos = s.popupPermitidos.filter((x) => x !== d);
      let bloqueados = s.popupBloqueados.filter((x) => x !== d);
      if (a.acao === 'permitir') permitidos.push(d);
      else if (a.acao === 'bloquear') bloqueados.push(d);
      await chrome.storage.local.set({ popupPermitidos: permitidos, popupBloqueados: bloqueados });
      return tratar('popup.estado', {});
    }
    case 'configuracao.exportar': {
      const s = await estado();
      const { personais, ...exportavel } = s;
      return { json: JSON.stringify({ versao: 3, ...exportavel }, null, 2) };
    }
    case 'configuracao.importar': {
      const j = JSON.parse(typeof a.json === 'string' ? a.json : (a.json && JSON.stringify(a.json)) || '');
      if (!j || typeof j !== 'object') throw new Error('Arquivo de configuração inválido.');
      const permitidas = Object.keys(PADRAO);
      const limpo = {};
      for (const k of permitidas) if (j[k] !== undefined) limpo[k] = j[k];
      await chrome.storage.local.set(limpo);
      await reaplicar();
      return { ok: true };
    }
    case 'pagina': {
      const s = await estado();
      const host = hostValido(a.host || '');
      return { ativo: s.ativo, desativado: s.redeOff.includes(host),
        cosmetico: s.cosmeticoOff.includes(host), bloqueios: await bloqueiosDaAba(a.tabId) };
    }
    case 'site': {
      const s = await estado();
      await chrome.storage.local.set({ redeOff: alterar(s.redeOff, hostValido(a.host), !!a.desativado) });
      return { regras: (await reaplicar()).regras };
    }
    case 'cosmetico': {
      const s = await estado();
      await chrome.storage.local.set({ cosmeticoOff: alterar(s.cosmeticoOff, hostValido(a.host), !!a.desativado) });
      return { ok: true };
    }
    case 'ativo': {
      await chrome.storage.local.set({ ativo: !!a.ativo });
      return { regras: (await reaplicar()).regras };
    }
    case 'listas.importar': {
      const dominios = FILTROS.analisarHosts(String(a.texto || '')).slice(0, LIMITE_IMPORTACAO);
      if (!dominios.length) throw new Error('Nenhum domínio encontrado no arquivo.');
      const id = Date.now().toString(36);
      const s = await estado();
      const listas = [...s.listas, { id, nome: String(a.nome || 'Lista').slice(0, 80), total: dominios.length }];
      await chrome.storage.local.set({ ['lista:' + id]: dominios, listas });
      const r = await reaplicar();
      return { id, total: dominios.length, aplicadas: r.listasAplicadas, disponiveis: r.listasTotal };
    }
    case 'listas.exportar': {
      // Texto no formato hosts (0.0.0.0 dominio), uma secao por lista.
      const s = await estado();
      const partes = [];
      for (const l of s.listas) {
        const dominios = await dominiosDasListas([l]);
        partes.push(`# Lista: ${l.nome} (${dominios.length} domínios)`);
        for (const d of dominios) partes.push('0.0.0.0 ' + d);
      }
      return { texto: partes.join('\n'), listas: s.listas.length };
    }
    case 'listas.remover': {
      const s = await estado();
      const listas = s.listas.filter((l) => l.id !== String(a.id));
      await chrome.storage.local.remove('lista:' + String(a.id));
      await chrome.storage.local.set({ listas });
      const r = await reaplicar();
      return { ok: true, aplicadas: r.listasAplicadas };
    }
    case 'picker': {
      // Seletor de elementos: roda o picker.js na aba e salva o seletor como regra do site.
      const tabId = a.tabId;
      if (tabId == null) throw new Error('Nenhuma aba para selecionar.');
      const aba = await chrome.tabs.get(tabId);
      let host = '';
      try { const u = new URL(aba.url || ''); if (/^https?:$/.test(u.protocol)) host = FILTROS.normalizaHost(u.hostname); } catch { /* sem URL */ }
      if (!host || !host.includes('.')) throw new Error('Esta página não permite seleção de elementos.');
      await chrome.scripting.executeScript({ target: { tabId }, files: ['picker.js'] });
      const [res] = await chrome.scripting.executeScript({
        target: { tabId },
        func: () => (window.__escudoPicker ? window.__escudoPicker() : null),
      });
      const sel = res && res.result;
      if (!sel) return { ok: false };
      const s = await estado();
      const linha = host + '##' + sel;
      const texto = (s.personalizadas ? s.personalizadas.replace(/\s*$/, '') + '\n' : '') + linha;
      await chrome.storage.local.set({ personalizadas: texto });
      await reaplicar();
      return { ok: true, sel, host };
    }
    case 'personalizadas.ler':
      return { texto: (await estado()).personalizadas };
    case 'personalizadas.salvar': {
      await chrome.storage.local.set({ personalizadas: String(a.texto || '') });
      const r = await reaplicar();
      return { regras: r.regras, ignoradas: r.ignoradas };
    }
    default:
      throw new Error(`Função desconhecida: ${nome}`);
  }
}

chrome.runtime.onMessage.addListener((msg, sender, responder) => {
  if (!msg || msg.tipo !== 'escudo') return false;
  const tabId = sender && sender.tab ? sender.tab.id : msg.tabId;
  const args = { ...(msg.args || {}) };
  if (args.tabId === undefined) args.tabId = tabId;
  tratar(msg.nome, args)
    .then((r) => responder({ ok: true, valor: r }))
    .catch((e) => responder({ ok: false, erro: e.message }));
  return true; // resposta assincrona
});

// Cosmeticos da pagina: a extensao de conteudo pede a lista de elementos a esconder.
chrome.runtime.onMessage.addListener((msg, sender, responder) => {
  if (!msg || msg.tipo !== 'cosmetico-pedido') return false;
  estado().then((s) => responder({ ativo: s.ativo, desligadoNoSite: s.cosmeticoOff.includes(msg.host),
    personais: s.personais || [] }));
  return true;
});

chrome.runtime.onInstalled.addListener(() => { reaplicar(); });
chrome.runtime.onStartup.addListener(() => { reaplicar(); });
