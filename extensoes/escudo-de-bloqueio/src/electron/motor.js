'use strict';
// Motor do Escudo: interpreta listas no formato ABP (uBlock Origin, EasyList, AdGuard)
// e decide bloqueios de rede, popups e ocultacao por CSS.
// Funcoes puras, sem Electron, para teste. Regras com opcoes nao suportadas sao ignoradas
// (prefere nao bloquear a bloquear por engano).

const TIPOS = new Set(['document', 'subdocument', 'script', 'image', 'stylesheet', 'xmlhttprequest',
  'media', 'font', 'object', 'ping', 'websocket', 'popup', 'other']);
const TIPO_ELECTRON = {
  mainFrame: 'document', subFrame: 'subdocument', script: 'script', image: 'image',
  stylesheet: 'stylesheet', xhr: 'xmlhttprequest', media: 'media', font: 'font',
  object: 'object', ping: 'ping', webSocket: 'websocket', other: 'other',
};
const OPCOES_IGNORADAS = new Set([
  'match-case', 'collapse', 'generichide', 'ghide', 'genericblock', 'elemhide', 'specifichide',
  'inline-script', 'inline-font', 'csp', 'rewrite', 'empty', 'mp4', 'all',
]);
const ALIAS_TIPOS = {
  frame: 'subdocument', doc: 'document', css: 'stylesheet',
  xml: 'xmlhttprequest', popunder: 'popup',
};
const SUFIXOS_DUPLOS = new Set([
  'co.uk', 'com.br', 'net.br', 'org.br', 'gov.br', 'edu.br', 'co.jp', 'com.au',
  'com.mx', 'com.ar', 'co.il', 'co.in', 'com.cn', 'org.uk', 'ac.br',
]);

function hostDe(url) {
  try { return new URL(url).hostname.toLowerCase(); } catch { return ''; }
}

// 'a.b.c.com' -> ['a.b.c.com', 'b.c.com', 'c.com', 'com'].
function sufixos(host) {
  if (!host) return [];
  const partes = host.split('.');
  const out = [];
  for (let i = 0; i < partes.length; i++) out.push(partes.slice(i).join('.'));
  return out;
}

function dominioRegistravel(host) {
  if (!host) return '';
  const p = host.split('.');
  if (p.length >= 3 && SUFIXOS_DUPLOS.has(p.slice(-2).join('.'))) return p.slice(-3).join('.');
  return p.slice(-2).join('.');
}

function dentroDe(host, dom) {
  return !!host && !!dom && (host === dom || host.endsWith('.' + dom));
}

function escaparRegex(t) {
  return t.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&');
}

function paraRegex(p) {
  let out = '';
  for (const c of p) {
    if (c === '*') out += '.*';
    else if (c === '^') out += '(?:[^A-Za-z0-9_\\-.%]|$)';
    else out += escaparRegex(c);
  }
  return out;
}

// Interpreta uma linha de regra de rede. Devolve null se for comentario, cosmetica ou nao suportada.
function parseRede(linha) {
  let s = linha.trim();
  if (!s || s[0] === '!' || s[0] === '[') return null;
  if (s.includes('##') || s.includes('#@#') || s.includes('#?#') || s.includes('#$#')) return null;
  let excecao = false;
  if (s.startsWith('@@')) { excecao = true; s = s.slice(2); }
  const literalRegex = s.length > 2 && s[0] === '/' && s[s.length - 1] === '/';
  let opcoes = '';
  if (!literalRegex) {
    const i = s.lastIndexOf('$');
    if (i >= 0) { opcoes = s.slice(i + 1); s = s.slice(0, i); }
  }
  // Divide opcoes respeitando regex literais dentro de $... (ex.: $removeparam=/.../)
  const partesOpcoes = [];
  if (opcoes) {
    let atual = ''; let dentroRegex = false;
    for (let i = 0; i < opcoes.length; i++) {
      const c = opcoes[i];
      if (c === '/') dentroRegex = !dentroRegex;
      if (c === ',' && !dentroRegex) { partesOpcoes.push(atual); atual = ''; }
      else atual += c;
    }
    partesOpcoes.push(atual);
  }
  const regra = {
    linha, excecao, host: null, regex: null, importante: false, badfilter: false,
    terceiros: null, tipos: null, tiposNao: new Set(), dominios: null, dominiosNao: [], denyallow: [],
  };
  for (const bruta of partesOpcoes) {
    const op = bruta.trim();
    if (!op || OPCOES_IGNORADAS.has(op)) continue;
    if (op === 'important') regra.importante = true;
    else if (op === 'badfilter') regra.badfilter = true;
    else if (op === 'third-party' || op === '3p') regra.terceiros = true;
    else if (op === '~third-party' || op === '~3p') regra.terceiros = false;
    else if (op === 'first-party' || op === '1p') regra.terceiros = false;
    else if (op === '~first-party' || op === '~1p') regra.terceiros = true;
    else if (op.startsWith('domain=')) {
      for (const d of op.slice(7).split('|')) {
        if (!d) continue;
        if (d[0] === '~') regra.dominiosNao.push(d.slice(1).toLowerCase());
        else (regra.dominios ||= []).push(d.toLowerCase());
      }
    } else if (op.startsWith('denyallow=')) {
      for (const d of op.slice(10).split('|')) if (d) regra.denyallow.push(d.toLowerCase());
    } else if (op[0] === '~' && TIPOS.has(ALIAS_TIPOS[op.slice(1)] || op.slice(1))) {
      regra.tiposNao.add(ALIAS_TIPOS[op.slice(1)] || op.slice(1));
    } else if (TIPOS.has(ALIAS_TIPOS[op] || op)) {
      (regra.tipos ||= new Set()).add(ALIAS_TIPOS[op] || op);
    } else return null; // opcao nao suportada (redirect, csp, removeparam...): ignora a regra
  }
  if (literalRegex) {
    try { regra.regex = new RegExp(s.slice(1, -1), 'i'); } catch { return null; }
    return regra;
  }
  let p = s;
  if (p.startsWith('||')) {
    const m = /^\|\|([^\/^*|:?#]+)/.exec(p);
    if (!m) return null;
    regra.host = m[1].toLowerCase().replace(/\.$/, '');
    p = p.slice(2 + m[1].length);
    let src = '^[a-z][a-z0-9+.\\-]*:\\/\\/(?:[^\\/?#]*\\.)?' + escaparRegex(regra.host);
    if (p.endsWith('|')) src += paraRegex(p.slice(0, -1)) + '$';
    else src += paraRegex(p);
    regra.regex = new RegExp(src, 'i');
  } else {
    let src = '';
    if (p.startsWith('|')) { src += '^'; p = p.slice(1); }
    const fim = p.endsWith('|');
    if (fim) p = p.slice(0, -1);
    src += paraRegex(p) + (fim ? '$' : '');
    try { regra.regex = new RegExp(src, 'i'); } catch { return null; }
  }
  return regra;
}

function chaveBadfilter(linha) {
  return String(linha || '').trim().replace(/,?\$?badfilter,?/gi, '').replace(/\$\s*$/, '').toLowerCase();
}

// Indice: regras com dominio (||host) ficam num Map por host; o resto fica numa lista geral.
function construirIndice(linhas, opcoes = {}) {
  const maxRegras = opcoes.maxRegras || 90000;
  const maxGenericas = opcoes.maxGenericas || 8000;
  const idx = {
    hosts: new Map(), genericas: [], excecoesHosts: new Map(), excecoesGenericas: [],
    total: 0, ignoradas: 0, cortadas: 0,
  };
  const vistas = new Set();
  const parseadas = [];
  const ruins = new Set();
  for (const linha of linhas) {
    const t = String(linha || '').trim();
    if (!t || t[0] === '!' || t[0] === '[') continue;
    if (vistas.has(t)) continue;
    vistas.add(t);
    const r = parseRede(t);
    if (!r) { idx.ignoradas++; continue; }
    if (r.badfilter) { ruins.add(chaveBadfilter(t)); continue; }
    parseadas.push({ t, r });
  }
  for (const { t, r } of parseadas) {
    if (ruins.has(chaveBadfilter(t)) || idx.total >= maxRegras) { idx.cortadas++; continue; }
    const genericas = !r.host;
    if (genericas) {
      const alvo = r.excecao ? idx.excecoesGenericas : idx.genericas;
      if (alvo.length >= maxGenericas) { idx.cortadas++; continue; }
      alvo.push(r);
    } else {
      const mapa = r.excecao ? idx.excecoesHosts : idx.hosts;
      const lista = mapa.get(r.host) || [];
      lista.push(r);
      mapa.set(r.host, lista);
    }
    idx.total++;
  }
  return idx;
}

function casa(r, ctx) {
  if (r.tipos && !r.tipos.has(ctx.tipo)) return false;
  if (r.tiposNao.has(ctx.tipo)) return false;
  if (r.denyallow.length && r.denyallow.some((d) => dentroDe(ctx.host, d))) return false;
  const terceiro = !!ctx.hostPagina && dominioRegistravel(ctx.host) !== dominioRegistravel(ctx.hostPagina);
  if (r.terceiros === true && !terceiro) return false;
  if (r.terceiros === false && terceiro) return false;
  if (r.dominios && !r.dominios.some((d) => dentroDe(ctx.hostPagina, d))) return false;
  if (r.dominiosNao.some((d) => dentroDe(ctx.hostPagina, d))) return false;
  return r.regex.test(ctx.url);
}

// Decide sobre uma requisicao. Excecao (@@) vence bloqueio, salvo $important.
// Devolve { acao: 'bloquear' | 'permitir', regra, importante } ou null.
function decidir(idx, { url, tipo = 'other', paginaUrl = '' }) {
  const host = hostDe(url);
  if (!host || !idx) return null;
  const ctx = { url, tipo, host, hostPagina: hostDe(paginaUrl) };
  const achar = (mapa, genericas) => {
    for (const h of sufixos(host)) {
      const lista = mapa.get(h);
      if (lista) for (const r of lista) if (casa(r, ctx)) return r;
    }
    for (const r of genericas) if (casa(r, ctx)) return r;
    return null;
  };
  const bloq = achar(idx.hosts, idx.genericas);
  if (!bloq) return null;
  const exc = achar(idx.excecoesHosts, idx.excecoesGenericas);
  if (exc && (!bloq.importante || exc.importante)) {
    return { acao: 'permitir', regra: exc.linha };
  }
  return { acao: 'bloquear', regra: bloq.linha, importante: !!bloq.importante };
}

// ---- Cosmetica: ocultar elementos com CSS (display:none).
function parseCosmetico(linha) {
  const neg = linha.includes('#@#');
  const i = neg ? linha.indexOf('#@#') : linha.indexOf('##');
  if (i < 0 || linha.includes('#?#') || linha.includes('#$#')) return null;
  const sel = linha.slice(i + (neg ? 3 : 2)).trim();
  if (!sel || sel[0] === '+' || sel[0] === '^' || sel.includes(':-abp-')) return null;
  const dom = linha.slice(0, i);
  const todos = dom ? dom.split(',').filter(Boolean) : [];
  return {
    sel, neg,
    dominios: todos.filter((d) => d[0] !== '~').map((d) => d.toLowerCase().trim()),
    excluidos: todos.filter((d) => d[0] === '~').map((d) => d.slice(1).toLowerCase().trim()),
  };
}

// soDominio:true ignora seletores genericos de listas externas (evita CSS enorme e quebras).
function construirCosmetico(linhas, opcoes = {}) {
  const soDominio = !!opcoes.soDominio;
  const maxSels = opcoes.maxSels || 25000;
  const cos = { genericos: [], incluir: new Map(), excecoes: [], total: 0 };
  for (const linha of linhas) {
    const c = parseCosmetico(String(linha || '').trim());
    if (!c) continue;
    if (cos.total >= maxSels) break;
    if (c.neg) {
      cos.excecoes.push({ sel: c.sel, dominios: c.dominios, excluidos: c.excluidos });
      cos.total++;
      continue;
    }
    if (c.dominios.length === 0) {
      if (soDominio) continue;
      cos.genericos.push({ sel: c.sel, excluidos: c.excluidos });
      cos.total++;
    } else {
      for (const d of c.dominios) {
        if (!d || d.includes('*')) continue;
        const lista = cos.incluir.get(d) || [];
        lista.push({ sel: c.sel, excluidos: c.excluidos });
        cos.incluir.set(d, lista);
        cos.total++;
      }
    }
  }
  return cos;
}

// CSS que oculta os elementos desta pagina (generico + por dominio, subdominios incluidos).
function cssPara(cos, host) {
  if (!host || !cos) return '';
  const sufs = sufixos(host);
  const libs = [];
  for (const g of cos.genericos || []) {
    if (!g.excluidos.some((d) => dentroDe(host, d))) libs.push(g.sel);
  }
  for (const h of sufs) {
    const lista = cos.incluir && cos.incluir.get(h);
    if (lista) for (const g of lista) {
      if (!g.excluidos.some((d) => dentroDe(host, d))) libs.push(g.sel);
    }
  }
  const incluidos = new Set(libs);
  for (const e of cos.excecoes || []) {
    if (e.dominios.length) {
      if (!e.dominios.some((d) => sufs.includes(d))) continue;
    }
    if (e.excluidos.some((d) => dentroDe(host, d))) continue;
    incluidos.delete(e.sel);
  }
  return [...incluidos].map((s) => `${s}{display:none!important}`).join('\n');
}

const HOST_LISTA = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
function analisarHosts(texto) {
  const set = new Set();
  for (const bruta of String(texto || '').split(/\r?\n/)) {
    const l = bruta.trim();
    if (!l || l[0] === '#' || l[0] === '!') continue;
    let d = '';
    const m = /^\|\|([a-z0-9.-]+)\^/i.exec(l);
    if (m) d = m[1];
    else {
      const t = l.split(/\s+/);
      if (t.length >= 2 && /^(0\.0\.0\.0|127\.0\.0\.1|::|::1)$/.test(t[0])) d = t[1];
      else if (t.length === 1) d = t[0];
    }
    d = d.toLowerCase().replace(/\.$/, '');
    if (HOST_LISTA.test(d) && d !== 'localhost' && !/^\d+(\.\d+){3}$/.test(d)) set.add(d);
  }
  return [...set];
}

module.exports = {
  analisarHosts,
  TIPO_ELECTRON, hostDe, sufixos, dominioRegistravel, dentroDe,
  parseRede, construirIndice, decidir,
  parseCosmetico, construirCosmetico, cssPara,
};
