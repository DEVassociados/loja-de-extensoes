// Analise de regras no formato ABP. Usado pelo servico (background) e pelas configuracoes.
// Aceita apenas o que o declarativeNetRequest consegue aplicar; o resto e ignorado de proposito.
var FILTROS = (function () {
  const RECURSOS = {
    script: 'script', image: 'image', stylesheet: 'stylesheet', xmlhttprequest: 'xmlhttprequest',
    subdocument: 'sub_frame', sub_frame: 'sub_frame', ping: 'ping', media: 'media', font: 'font',
    other: 'other', object: 'object'
  };
  const PADRAO_URL = /^[a-z0-9._\-\/?&=%*^|~:]+$/i;
  const HOST = /^[a-z0-9.-]{1,253}$/;

  // "||dominio.com/caminho^$script,third-party" -> condicao do declarativeNetRequest, ou null.
  function linhaParaCondicao(linha) {
    let padrao = linha;
    let opcoes = [];
    const i = linha.lastIndexOf('$');
    if (i > 2) { padrao = linha.slice(0, i); opcoes = linha.slice(i + 1).split(','); }
    if (!padrao.startsWith('||')) return null;
    const corpo = padrao.slice(2);
    if (!corpo || !PADRAO_URL.test(corpo)) return null;
    const cond = { urlFilter: padrao.toLowerCase() };
    const tipos = [];
    for (let o of opcoes) {
      o = o.trim();
      if (!o) continue;
      if (o === 'third-party' || o === '3p') cond.domainType = 'thirdParty';
      else if (o === '~third-party' || o === '~3p') cond.domainType = 'firstParty';
      else if (RECURSOS[o]) tipos.push(RECURSOS[o]);
      else return null; // opcao que nao sabemos aplicar: melhor nao bloquear do que bloquear errado
    }
    if (tipos.length) cond.resourceTypes = [...new Set(tipos)];
    return cond;
  }

  function normalizaHost(h) {
    const v = String(h || '').trim().toLowerCase().replace(/^www\./, '');
    return HOST.test(v) ? v : '';
  }

  // Texto do usuario -> { bloqueio, excecao, cosmetico }
  function analisar(texto) {
    const r = { bloqueio: [], excecao: [], cosmetico: [], ignoradas: 0 };
    for (const bruta of String(texto || '').split('\n')) {
      const l = bruta.trim();
      if (!l || l.startsWith('!') || l.startsWith('[')) continue;
      if (l.startsWith('@@||')) {
        const c = linhaParaCondicao(l.slice(2));
        c ? r.excecao.push(c) : r.ignoradas++;
        continue;
      }
      if (l.startsWith('||')) {
        const c = linhaParaCondicao(l);
        c ? r.bloqueio.push(c) : r.ignoradas++;
        continue;
      }
      const k = l.indexOf('##');
      if (k >= 0) {
        const dominios = l.slice(0, k).split(',').map(normalizaHost).filter(Boolean);
        const sel = l.slice(k + 2).trim();
        if (sel && sel.length < 300 && !/[{}<>]/.test(sel)) r.cosmetico.push({ dominios, sel });
        else r.ignoradas++;
        continue;
      }
      r.ignoradas++;
    }
    return r;
  }


  // Lista de dominios (formato hosts / Pi-hole, ou "||dominio^"): so os dominios unicos.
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

  return { analisar, linhaParaCondicao, normalizaHost, analisarHosts };
})();
if (typeof module !== 'undefined') module.exports = FILTROS;
