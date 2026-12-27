'use strict';
// Escudo: bloqueio nativo do Electron (sem Chrome). Usa o motor em motor.js.
// Ligacao com o Ghostery: o listener de requisicoes de cada sessao passa a ser do Escudo, que
// consulta primeiro as proprias listas e depois o motor do Ghostery. Os dois continuam bloqueando.

const fs = require('fs');
const path = require('path');
const { webContents } = require('electron');
const motor = require('./motor');

// Motor do Ghostery (mesma biblioteca usada em main.js), para consultar no mesmo listener.
let fromElectronDetails = null;
try { ({ fromElectronDetails } = require('@ghostery/adblocker-electron')); } catch { fromElectronDetails = null; }

function criarEscudo({ app, dirListas, dirDados, registrarLog, fromElectronDetails: ghosteryFromDetails }) {
  // O navegador entrega o Ghostery (ele esta no node_modules do navegador, nao na extensao).
  if (typeof ghosteryFromDetails === 'function') fromElectronDetails = ghosteryFromDetails;
  const arquivoEstado = path.join(dirDados, 'escudo.json');
  let idx = null;
  let cos = null;
  let ativo = true;
  let sitesDesativados = new Set();
  let cosmeticoDesativados = new Set();
  let personalizadas = '';
  let listasImportadas = [];
  let listasPadraoOff = new Set();   // arquivos de escudo/listas desligados pelo usuario
  let regrasPadraoOff = new Set();   // linhas de cosmetico-base.txt desligadas pelo usuario
  const COSMETICO_BASE = 'cosmetico-base.txt';
  const dirImportadas = path.join(dirDados, 'listas-importadas');
  const LIMITE_DOMINIOS = 300000;
  const contadores = new Map(); // webContentsId -> bloqueios nesta pagina
  const cssCache = new Map();   // host -> css

  function carregarEstado() {
    try {
      const j = JSON.parse(fs.readFileSync(arquivoEstado, 'utf8'));
      ativo = j.ativo !== false;
      sitesDesativados = new Set((j.sitesDesativados || []).map((x) => String(x).toLowerCase()));
      cosmeticoDesativados = new Set((j.sitesSemCosmetico || []).map((x) => String(x).toLowerCase()));
      personalizadas = typeof j.personalizadas === 'string' ? j.personalizadas : '';
      listasImportadas = Array.isArray(j.listasImportadas) ? j.listasImportadas : [];
      listasPadraoOff = new Set(Array.isArray(j.listasPadraoOff) ? j.listasPadraoOff : []);
      regrasPadraoOff = new Set(Array.isArray(j.regrasPadraoOff) ? j.regrasPadraoOff : []);
    } catch { /* primeira vez: valores padrao */ }
  }

  function salvarEstado() {
    try {
      fs.writeFileSync(arquivoEstado, JSON.stringify({ ativo, sitesDesativados: [...sitesDesativados], sitesSemCosmetico: [...cosmeticoDesativados], personalizadas, listasImportadas, listasPadraoOff: [...listasPadraoOff], regrasPadraoOff: [...regrasPadraoOff] }, null, 2), 'utf8');
    } catch (e) { registrarLog && registrarLog('escudo-erro', { erro: e.message }); }
    cssCache.clear();
  }

  // Linhas de ocultacao padrao (##seletor) do arquivo cosmetico-base.txt.
  function linhasCosmeticoBase() {
    try {
      return fs.readFileSync(path.join(dirListas, COSMETICO_BASE), 'utf8').split(/\r?\n/)
        .map((l) => l.trim()).filter((l) => l.startsWith('##') && l.length > 2);
    } catch { return []; }
  }

  function contarRegras(arquivo) {
    try {
      return fs.readFileSync(arquivo, 'utf8').split(/\r?\n/)
        .filter((l) => l.trim() && !l.trim().startsWith('!')).length;
    } catch { return 0; }
  }

  function carregarListas() {
    try {
      const linhas = [];
      for (const f of fs.readdirSync(dirListas).filter((f) => f.endsWith('.txt')).sort()) {
        if (f === 'LEIA-ME.txt' || listasPadraoOff.has(f)) continue;
        for (const l of fs.readFileSync(path.join(dirListas, f), 'utf8').split(/\r?\n/)) {
          if (!regrasPadraoOff.has(l.trim())) linhas.push(l);
        }
      }
      // Listas importadas (dominios, uma por linha em ||dominio^) e regras personalizadas.
      if (fs.existsSync(dirImportadas)) {
        for (const f of fs.readdirSync(dirImportadas).filter((f) => f.endsWith('.txt')).sort()) {
          linhas.push(...fs.readFileSync(path.join(dirImportadas, f), 'utf8').split(/\r?\n/));
        }
      }
      linhas.push(...personalizadas.split(/\r?\n/));
      idx = motor.construirIndice(linhas);
      cos = motor.construirCosmetico(linhas);
      registrarLog && registrarLog('escudo-listas', { regras: idx.total });
    } catch (e) {
      idx = null; cos = null;
      registrarLog && registrarLog('escudo-erro', { erro: e.message });
    }
  }

  function desativadoNoSite(host) {
    return motor.sufixos(host).some((s) => sitesDesativados.has(s));
  }

  function cosmeticoNoSite(host) {
    return motor.sufixos(host).some((s) => cosmeticoDesativados.has(s));
  }

  // Decide se a requisicao deve ser bloqueada pelas listas do Escudo.
  // Por seguranca, o Escudo bloqueia so navegacao de pagina principal (document).
  // Subframes/recursos ficam com o Ghostery, para nao quebrar players/embeds.
  // Diagnostico: anota no instalacoes.log o que o Escudo bloqueia em players/embeds (YouTube, Google, Blogger).
  let diagnosticos = 0;
  const PLAYER = /youtube|googlevideo|googleapis|blogger|ytimg|google/i;
  function diagnosticoPlayer(det, tipo, paginaUrl, regra) {
    if (!registrarLog || diagnosticos >= 200) return;
    const host = motor.hostDe(det.url);
    if (!PLAYER.test(host)) return;
    diagnosticos++;
    registrarLog('escudo-bloqueou-player', {
      url: String(det.url).slice(0, 200), tipo, pagina: String(paginaUrl).slice(0, 120), regra: String(regra || '').slice(0, 120),
    });
  }

  function bloquearPeloEscudo(det) {
    if (!ativo || !idx) return false;
    const tipo = motor.TIPO_ELECTRON[det.resourceType] || 'other';
    if (tipo !== 'document') return false;
    let paginaUrl = '';
    if (det.resourceType === 'mainFrame') paginaUrl = det.url;
    else {
      // Requisicoes sem aba (ex.: service worker) nao tem webContentsId: nao consultar webContents.
      const wc = det.webContentsId != null ? webContents.fromId(det.webContentsId) : null;
      paginaUrl = wc ? wc.getURL() : (det.referrer || '');
    }
    if (desativadoNoSite(motor.hostDe(paginaUrl))) return false;
    const r = motor.decidir(idx, { url: det.url, tipo, paginaUrl });
    if (!r || r.acao !== 'bloquear') return false;
    contadores.set(det.webContentsId, (contadores.get(det.webContentsId) || 0) + 1);
    diagnosticoPlayer(det, tipo, paginaUrl, r.regra);
    return true;
  }

  // Liga o Escudo numa sessao: um unico listener que consulta o Escudo e depois o Ghostery.
  // O Escudo sempre bloqueia por suas listas; o Ghostery (quando disponivel) soma bloqueios.
  function anexarSessao(s, ghostery) {
    if (!s) return;
    // Permite atualizar a referencia do Ghostery quando ele ficar pronto, sem duplicar listener.
    if (ghostery && typeof ghostery.match === 'function') s.__cwGhostery = ghostery;
    if (s.__cwEscudoAnexado) return;
    s.__cwEscudoAnexado = true;
    const temGhostery = () => {
      const g = s.__cwGhostery;
      return !!(g && typeof g.match === 'function' && typeof fromElectronDetails === 'function');
    };
    if (!temGhostery()) {
      registrarLog && registrarLog('escudo-aviso', { motivo: 'Ghostery indisponivel; bloqueio de rede do Escudo continua ativo pelas listas proprias' });
    }
    s.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (det, cb) => {
      try {
        if (bloquearPeloEscudo(det)) return cb({ cancel: true });
        if (temGhostery() && ativo) {
          const tipo = motor.TIPO_ELECTRON[det.resourceType] || 'other';
          // So bloqueia tipos "seguros" pelo Ghostery (nao quebra players/embeds/login):
          // media/script/xhr/subdocument/stylesheet/object/document sao deixados passar aqui.
          // Popunders sao tratados pelo Escudo (document) + guards de clique/window.open.
          const tiposSeguros = new Set(['image', 'font', 'ping']);
          if (tiposSeguros.has(tipo)) {
            let paginaUrl = '';
            if (det.resourceType === 'mainFrame') paginaUrl = det.url;
            else {
              const wc = det.webContentsId != null ? webContents.fromId(det.webContentsId) : null;
              paginaUrl = wc ? wc.getURL() : (det.referrer || '');
            }
            if (!desativadoNoSite(motor.hostDe(paginaUrl))) {
              const r = s.__cwGhostery.match(fromElectronDetails(det));
              if (r && r.match) {
                contadores.set(det.webContentsId, (contadores.get(det.webContentsId) || 0) + 1);
                return cb({ cancel: true });
              }
            }
          }
        }
      } catch (e) {
        registrarLog && registrarLog('escudo-erro', { erro: e.message });
      }
      cb({});
    });
  }

  // Ocultacao de elementos nas abas (webview).
  function aplicarCosmetico(wc) {
    if (!ativo || !cos) return;
    const host = motor.hostDe(wc.getURL());
    if (!host || desativadoNoSite(host) || cosmeticoNoSite(host)) return;
    let css = cssCache.get(host);
    if (css === undefined) {
      css = motor.cssPara(cos, host);
      if (cssCache.size > 300) cssCache.clear();
      cssCache.set(host, css);
    }
    if (css) wc.insertCSS(css).catch(() => {});
  }

  app.on('web-contents-created', (_e, wc) => {
    if (wc.getType() !== 'webview') return;
    wc.on('dom-ready', () => aplicarCosmetico(wc));
    wc.on('did-start-navigation', (_ev, _url, _dentro, principal) => {
      if (principal) contadores.delete(wc.id);
    });
  });

  return {
    iniciar() { carregarEstado(); carregarListas(); return !!idx; },
    anexarSessao,
    // Popups/abas novas: decide com o tipo 'popup' (regras $popup das listas). Devolve true para bloquear.
    bloquearPopup(url, paginaUrl) {
      if (!idx || !url) return false;
      // So paginas web (http/https) disparam o bloqueio; paginas internas do navegador nao.
      if (!/^https?:\/\//i.test(String(paginaUrl || ''))) return false;
      const r = motor.decidir(idx, { url: String(url), tipo: 'popup', paginaUrl: String(paginaUrl || '') });
      if (!r || r.acao !== 'bloquear') return false;
      registrarLog && registrarLog('escudo-popup-bloqueado', { url: String(url).slice(0, 200), regra: String(r.regra || '').slice(0, 120) });
      return true;
    },
    estado() {
      return {
        ativo,
        sitesDesativados: [...sitesDesativados],
        sitesSemCosmetico: [...cosmeticoDesativados],
        personalizadas: personalizadas.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('!')).length,
        listas: listasImportadas.map((l) => ({ id: l.id, nome: l.nome, total: l.total })),
        regras: idx ? idx.total : 0,
      };
    },
    definirCosmetico(host, desativado) {
      const h = String(host || '').toLowerCase().trim();
      if (!h) return;
      if (desativado) {
        cosmeticoDesativados.add(h);
      } else {
        for (const s of [...cosmeticoDesativados]) if (h === s || h.endsWith('.' + s)) cosmeticoDesativados.delete(s);
      }
      salvarEstado();
    },
    cosmeticoDesativadoNoSite: cosmeticoNoSite,
    listas() { return listasImportadas.map((l) => ({ id: l.id, nome: l.nome, total: l.total })); },
    importarLista(nome, texto) {
      const dominios = motor.analisarHosts(texto).slice(0, LIMITE_DOMINIOS);
      if (!dominios.length) throw new Error('Nenhum domínio encontrado no arquivo.');
      fs.mkdirSync(dirImportadas, { recursive: true });
      const id = Date.now().toString(36);
      fs.writeFileSync(path.join(dirImportadas, id + '.txt'), dominios.map((d) => '||' + d + '^').join('\n'), 'utf8');
      listasImportadas.push({ id, nome: String(nome || 'Lista').slice(0, 80), total: dominios.length });
      salvarEstado();
      carregarListas();
      return { id, total: dominios.length };
    },
    removerLista(id) {
      const meta = listasImportadas.find((l) => l.id === String(id));
      if (!meta) return { ok: false };
      try { fs.unlinkSync(path.join(dirImportadas, meta.id + '.txt')); } catch { /* ja removida */ }
      listasImportadas = listasImportadas.filter((l) => l.id !== meta.id);
      salvarEstado();
      carregarListas();
      return { ok: true };
    },
    exportarListas() {
      const partes = [];
      for (const l of listasImportadas) {
        partes.push(`# Lista: ${l.nome} (${l.total} domínios)`);
        try {
          for (const linha of fs.readFileSync(path.join(dirImportadas, l.id + '.txt'), 'utf8').split(/\r?\n/)) {
            const m = /^\|\|([^^]+)\^$/.exec(linha);
            if (m) partes.push('0.0.0.0 ' + m[1]);
          }
        } catch { /* lista ausente */ }
      }
      return { texto: partes.join('\n'), listas: listasImportadas.length };
    },
    anexarPersonalizada(linha) {
      personalizadas = (personalizadas ? personalizadas.replace(/\s*$/, '') + '\n' : '') + String(linha);
      salvarEstado();
      carregarListas();
      return { regras: idx ? idx.total : 0 };
    },
    personalizadasTexto() { return personalizadas; },
    definirPersonalizadas(texto) {
      personalizadas = String(texto || '');
      salvarEstado();
      carregarListas();
      return { regras: idx ? idx.total : 0 };
    },
    definirAtivo(v) { ativo = !!v; salvarEstado(); },
    definirSite(host, desativado) {
      const h = String(host || '').toLowerCase().trim();
      if (!h) return;
      if (desativado) {
        sitesDesativados.add(h);
      } else {
        // Reativar vale para o site e para os sites de que ele faz parte (ex.: a.b.com e b.com).
        for (const s of [...sitesDesativados]) if (h === s || h.endsWith('.' + s)) sitesDesativados.delete(s);
      }
      salvarEstado();
    },
    bloqueiosDoSite(host) {
      const alvo = String(host || '').toLowerCase();
      let total = 0;
      for (const [id, n] of contadores) {
        const wc = webContents.fromId(id);
        if (wc && motor.hostDe(wc.getURL()) === alvo) total += n;
      }
      return total;
    },
    contador(wcId) { return contadores.get(wcId) || 0; },
    desativadoNoSite,
    // ---- Regras padrao (listas de escudo/listas): ligar, desligar e restaurar
    padraoListas() {
      return fs.readdirSync(dirListas).filter((f) => f.endsWith('.txt') && f !== 'LEIA-ME.txt' && f !== COSMETICO_BASE).sort().map((f) => ({
        arquivo: f, regras: contarRegras(path.join(dirListas, f)), ativa: !listasPadraoOff.has(f),
      }));
    },
    definirListaPadrao(arquivo, ativa) {
      const f = path.basename(String(arquivo || ''));
      if (!f.endsWith('.txt') || f === 'LEIA-ME.txt' || f === COSMETICO_BASE || !fs.existsSync(path.join(dirListas, f))) return { ok: false };
      if (ativa) listasPadraoOff.delete(f); else listasPadraoOff.add(f);
      salvarEstado();
      carregarListas();
      return { ok: true, regras: idx ? idx.total : 0 };
    },
    padraoCosmetico() {
      return linhasCosmeticoBase().map((l) => ({ linha: l, sel: l.slice(2), ativa: !regrasPadraoOff.has(l) }));
    },
    definirRegraPadrao(linha, ativa) {
      const l = String(linha || '').trim();
      if (!linhasCosmeticoBase().includes(l)) return { ok: false };
      if (ativa) regrasPadraoOff.delete(l); else regrasPadraoOff.add(l);
      salvarEstado();
      carregarListas();
      return { ok: true };
    },
    restaurarPadrao() {
      listasPadraoOff.clear();
      regrasPadraoOff.clear();
      salvarEstado();
      carregarListas();
      return { ok: true, regras: idx ? idx.total : 0 };
    },
  };
}

module.exports = { criarEscudo };
