'use strict';
// Motor do Escudo: le listas no formato ABP (subconjunto) e decide bloqueios.
// Funcoes puras, sem Electron, para teste. Regras com opcoes nao suportadas sao ignoradas
// (prefere nao bloquear a bloquear por engano).

// Tipos de recurso do formato ABP e o nome que o Electron entrega em onBeforeRequest.
const TIPOS = new Set(['document', 'subdocument', 'script', 'image', 'stylesheet', 'xmlhttprequest',
  'media', 'font', 'object', 'ping', 'websocket', 'popup', 'other']);
const TIPO_ELECTRON = {
  mainFrame: 'document', subFrame: 'subdocument', script: 'script', image: 'image',
  stylesheet: 'stylesheet', xhr: 'xmlhttprequest', media: 'media', font: 'font',
  object: 'object', ping: 'ping', webSocket: 'websocket', other: 'other',
};
const OPCOES_IGNORADAS = new Set(['important', 'match-case', 'badfilter', 'collapse', 'generichide']);
// Sufixos de dois niveis comuns (para achar o dominio registravel).
const SUFIXOS_DUPLOS = new Set(['co.uk', 'com.br', 'net.br', 'org.br', 'gov.br', 'edu.br', 'co.jp', 'com.au']);

function hostDe(url) {
  try { return new URL(url).hostname.toLowerCase(); } catch { return ''; }
}

// 'a.b.c.com' -> ['a.b.c.com', 'b.c.com', 'c.com', 'com'].
function sufixos(host) {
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

// host e igual a dom ou e subdominio dele.
function dentroDe(host, dom) {
  return host === dom || host.endsWith('.' + dom);
}

function escaparRegex(t) {
  return t.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&');
}

// Converte o padrao ABP para regex: * vira qualquer coisa, ^ vira separador.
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
  const regra = {
    linha, excecao, host: null, regex: null,
    terceiros: null, tipos: null, tiposNao: new Set(), dominios: null, dominiosNao: [],
  };
  for (const bruta of opcoes ? opcoes.split(',') : []) {
    const op = bruta.trim();
    if (!op || OPCOES_IGNORADAS.has(op)) continue;
    if (op === 'third-party' || op === '3p') regra.terceiros = true;
    else if (op === '~third-party' || op === '~3p') regra.terceiros = false;
    else if (op === 'first-party' || op === '1p') regra.terceiros = false;
    else if (op === '~first-party' || op === '~1p') regra.terceiros = true;
    else if (op.startsWith('domain=')) {
      for (const d of op.slice(7).split('|')) {
        if (!d) continue;
        if (d[0] === '~') regra.dominiosNao.push(d.slice(1).toLowerCase());
        else (regra.dominios ||= []).push(d.toLowerCase());
      }
    } else if (op[0] === '~' && TIPOS.has(op.slice(1))) regra.tiposNao.add(op.slice(1));
    else if (TIPOS.has(op)) (regra.tipos ||= new Set()).add(op);
    else return null; // opcao nao suportada (redirect, csp, removeparam...): ignora a regra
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

// Indice: regras com dominio (||host) ficam num Map por host; o resto fica numa lista geral.
function construirIndice(linhas) {
  const idx = { hosts: new Map(), genericas: [], excecoesHosts: new Map(), excecoesGenericas: [], total: 0 };
  for (const linha of linhas) {
    const r = parseRede(linha);
    if (!r) continue;
    idx.total++;
    if (r.host) {
      const mapa = r.excecao ? idx.excecoesHosts : idx.hosts;
      const lista = mapa.get(r.host) || [];
      lista.push(r);
      mapa.set(r.host, lista);
    } else {
      (r.excecao ? idx.excecoesGenericas : idx.genericas).push(r);
    }
  }
  return idx;
}

function casa(r, ctx) {
  if (r.tipos && !r.tipos.has(ctx.tipo)) return false;
  if (r.tiposNao.has(ctx.tipo)) return false;
  const terceiro = !!ctx.hostPagina && dominioRegistravel(ctx.host) !== dominioRegistravel(ctx.hostPagina);
  if (r.terceiros === true && !terceiro) return false;
  if (r.terceiros === false && terceiro) return false;
  if (r.dominios && !r.dominios.some((d) => dentroDe(ctx.hostPagina, d))) return false;
  if (r.dominiosNao.some((d) => dentroDe(ctx.hostPagina, d))) return false;
  return r.regex.test(ctx.url);
}

// Decide sobre uma requisicao. Excecao (@@) vence bloqueio.
// Devolve { acao: 'bloquear' | 'permitir', regra } ou null (nada casou).
function decidir(idx, { url, tipo = 'other', paginaUrl = '' }) {
  const host = hostDe(url);
  if (!host) return null;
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
  return exc ? { acao: 'permitir', regra: exc.linha } : { acao: 'bloquear', regra: bloq.linha };
}

// ---- Cosmetica: ocultar elementos com CSS (display:none).
function parseCosmetico(linha) {
  const i = linha.indexOf('##');
  if (i < 0 || linha.includes('#@#') || linha.includes('#?#') || linha.includes('#$#')) return null;
  const sel = linha.slice(i + 2).trim();
  // Scriptlets (+js) e seletores estendidos nao sao suportados nesta versao.
  if (!sel || sel[0] === '+' || sel[0] === '^' || sel.includes(':-abp-')) return null;
  const dom = linha.slice(0, i);
  const todos = dom ? dom.split(',').filter(Boolean) : [];
  return {
    sel,
    dominios: todos.filter((d) => d[0] !== '~').map((d) => d.toLowerCase()),
    excluidos: todos.filter((d) => d[0] === '~').map((d) => d.slice(1).toLowerCase()),
  };
}

function construirCosmetico(linhas) {
  const cos = { genericos: [], porDominio: new Map() };
  for (const linha of linhas) {
    const c = parseCosmetico(linha);
    if (!c) continue;
    if (c.dominios.length === 0) {
      cos.genericos.push({ sel: c.sel, excluidos: c.excluidos });
    } else {
      for (const d of c.dominios) {
        const lista = cos.porDominio.get(d) || [];
        lista.push(c.sel);
        cos.porDominio.set(d, lista);
      }
    }
  }
  return cos;
}

// CSS que oculta os elementos desta pagina (generico + por dominio, subdominios incluidos).
function cssPara(cos, host) {
  if (!host) return '';
  const sels = new Set();
  for (const g of cos.genericos) {
    if (!g.excluidos.some((d) => dentroDe(host, d))) sels.add(g.sel);
  }
  for (const h of sufixos(host)) {
    const lista = cos.porDominio.get(h);
    if (lista) for (const s of lista) sels.add(s);
  }
  // Um seletor invalido so afeta a propria regra (cada um vira uma regra separada).
  return [...sels].map((s) => `${s}{display:none!important}`).join('\n');
}


// Lista de dominios (formato hosts / Pi-hole, ou "||dominio^"). Devolve so os dominios unicos.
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
