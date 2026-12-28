'use strict';
// Escudo 3.0: bloqueio nativo do Electron com listas atualizadas automaticamente
// (uBlock Origin, EasyList, AdGuard, AdBlock Plus, Fanboy) e Popup Blocker (strict).
// O motor vive na pasta electron/ da extensao "Escudo de bloqueio".

const fs = require('fs');
const path = require('path');
const { app, ipcMain, BrowserWindow, webContents, session } = require('electron');
const motor = require('./motor');
const { CATALOGO, PERFIS, LEVES } = require('./catalogo');
const { criarAtualizador } = require('./atualizador');

// Motor independente: nao usa o Ghostery do navegador. Quem quiser, passa fromElectronDetails ao criar.
let fromElectronDetails = null;

// Uma unica instancia do motor por processo. Chamadas repetidas (host e autoarranque) reusam a mesma.
let instanciaEscudo = null;
function criarEscudo(opcoes) {
  if (!instanciaEscudo) instanciaEscudo = criarEscudoNovo(opcoes);
  return instanciaEscudo;
}

function criarEscudoNovo({ app, dirListas, dirDados, registrarLog, fromElectronDetails: ghosteryFromDetails }) {
  if (typeof ghosteryFromDetails === 'function') fromElectronDetails = ghosteryFromDetails;
  const arquivoEstado = path.join(dirDados, 'escudo.json');
  const dirAuto = path.join(dirDados, 'listas-auto');
  const dirImportadas = path.join(dirDados, 'listas-importadas');
  const COSMETICO_BASE = 'cosmetico-base.txt';
  const LIMITE_DOMINIOS = 300000;
  const MAX_EVENTOS = 200;

  let idx = null;
  let iniciado = false;
  let cosBase = null;
  let cosDominio = null;
  let ativo = true;
  let sitesDesativados = new Set();
  let cosmeticoDesativados = new Set();
  let personalizadas = '';
  let listasImportadas = [];
  let listasPadraoOff = new Set();
  let regrasPadraoOff = new Set();
  let autoAtivo = true;
  let autoIntervaloHoras = 6;
  let autoListasOff = new Set();
  let autoPerfil = 'equilibrado';
  let popupModo = 'strict'; // 'strict' | 'auto' | 'desligado'
  let popupPermitidos = [];
  let popupBloqueados = [];
  let totalBloqueios = 0;
  let popupsBloqueados = 0;
  let popupsPermitidos = 0;
  let eventos = [];
  const contadores = new Map();
  const cssCache = new Map();
  let timerAuto = null;
  let fontesAtivas = [];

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
      autoAtivo = j.autoAtivo !== false;
      autoIntervaloHoras = Math.min(72, Math.max(1, Number(j.autoIntervaloHoras) || 6));
      autoPerfil = PERFIS[j.autoPerfil] ? j.autoPerfil : 'equilibrado';
      autoListasOff = new Set(Array.isArray(j.autoListasOff)
        ? j.autoListasOff
        : CATALOGO.filter((d) => !padraoDoPerfil(d, autoPerfil)).map((d) => d.id));
      popupModo = ['strict', 'auto', 'desligado'].includes(j.popupModo) ? j.popupModo : 'strict';
      popupPermitidos = Array.isArray(j.popupPermitidos) ? j.popupPermitidos.map((x) => String(x).toLowerCase()) : [];
      popupBloqueados = Array.isArray(j.popupBloqueados) ? j.popupBloqueados.map((x) => String(x).toLowerCase()) : [];
      totalBloqueios = Number(j.totalBloqueios) || 0;
      popupsBloqueados = Number(j.popupsBloqueados) || 0;
      popupsPermitidos = Number(j.popupsPermitidos) || 0;
      eventos = Array.isArray(j.eventos) ? j.eventos.slice(-MAX_EVENTOS) : [];
    } catch { /* primeira vez: valores padrao */ }
  }

  function salvarEstado() {
    try {
      fs.writeFileSync(arquivoEstado, JSON.stringify({
        ativo, sitesDesativados: [...sitesDesativados], sitesSemCosmetico: [...cosmeticoDesativados],
        personalizadas, listasImportadas, listasPadraoOff: [...listasPadraoOff], regrasPadraoOff: [...regrasPadraoOff],
        autoAtivo, autoIntervaloHoras, autoListasOff: [...autoListasOff], autoPerfil,
        popupModo, popupPermitidos, popupBloqueados,
        totalBloqueios, popupsBloqueados, popupsPermitidos, eventos: eventos.slice(-MAX_EVENTOS),
      }, null, 2), 'utf8');
    } catch (e) { registrarLog && registrarLog('escudo-erro', { erro: e.message }); }
    cssCache.clear();
  }

  function registrarEvento(tipo, dados) {
    eventos.push({ ts: Date.now(), tipo, ...dados });
    if (eventos.length > MAX_EVENTOS) eventos = eventos.slice(-MAX_EVENTOS);
  }

  const atualizador = criarAtualizador({
    dirListasAuto: dirAuto,
    registrarLog,
    onAtualizado: () => carregarListas(),
  });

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

  function padraoDoPerfil(def, perfil) {
    if (perfil === 'leve') return LEVES.has(def.id) && def.padrao;
    if (perfil === 'maximo') return true;
    return !!def.padrao;
  }

  function listaAtivaAuto(def) {
    return autoAtivo && !autoListasOff.has(def.id);
  }

  // Monta o indice de rede e o CSS a partir de todas as fontes habilitadas.
  function carregarListas() {
    try {
      const linhasRede = [];
      const cosBaseLinhas = [];
      const linhasCosmeticoDominio = [];
      const fontes = [];
      const temAutoCache = CATALOGO.some((d) => listaAtivaAuto(d) && fs.existsSync(path.join(dirAuto, d.id + '.txt')));

      function adicionarTexto(texto, origem, ehBaseCosmetico = false) {
        if (!texto) return;
        const linhas = texto.split(/\r?\n/);
        for (const l of linhas) {
          const t = l.trim();
          if (!t || t[0] === '!') continue;
          if (t.startsWith('##')) {
            if (regrasPadraoOff.has(t)) continue;
            (ehBaseCosmetico ? cosBaseLinhas : linhasCosmeticoDominio).push(t);
          } else if (t.includes('##') || t.includes('#@#')) {
            if (regrasPadraoOff.has(t)) continue;
            linhasCosmeticoDominio.push(t);
          } else {
            linhasRede.push(t);
          }
        }
        fontes.push(origem);
      }

      // 1) Listas embutidas na extensao (fallback offline / complementos do Escudo).
      for (const f of fs.readdirSync(dirListas).filter((f) => f.endsWith('.txt')).sort()) {
        if (f === 'LEIA-ME.txt' || f === COSMETICO_BASE || listasPadraoOff.has(f)) continue;
        // Se as listas automaticas ja baixaram, nao carrega a copia estatica antiga do uBlock.
        if (f === 'filters.min.txt' && temAutoCache) continue;
        adicionarTexto(fs.readFileSync(path.join(dirListas, f), 'utf8'), 'embutida:' + f);
      }
      for (const l of linhasCosmeticoBase()) {
        if (!regrasPadraoOff.has(l)) cosBaseLinhas.push(l);
      }

      // 2) Listas automaticas (uBlock Origin, EasyList, AdGuard, AdBlock Plus, Fanboy).
      for (const def of CATALOGO) {
        if (!listaAtivaAuto(def)) continue;
        const texto = atualizador.textoDe(def.id);
        if (texto) adicionarTexto(texto, 'auto:' + def.id);
      }

      // 3) Listas importadas pelo usuario.
      if (fs.existsSync(dirImportadas)) {
        for (const f of fs.readdirSync(dirImportadas).filter((f) => f.endsWith('.txt')).sort()) {
          adicionarTexto(fs.readFileSync(path.join(dirImportadas, f), 'utf8'), 'importada:' + f);
        }
      }

      // 4) Regras personalizadas (sempre por ultimo, para fins de diagnostico).
      adicionarTexto(personalizadas, 'personalizadas');

      idx = motor.construirIndice(linhasRede, { maxRegras: 90000, maxGenericas: 8000 });
      cosBase = motor.construirCosmetico(cosBaseLinhas, { soDominio: false, maxSels: 3000 });
      cosDominio = motor.construirCosmetico(linhasCosmeticoDominio, { soDominio: true, maxSels: 25000 });
      fontesAtivas = fontes;
      cssCache.clear();
      registrarLog && registrarLog('escudo-listas', {
        regras: idx.total, ignoradas: idx.ignoradas, cortadas: idx.cortadas,
        linhas: linhasRede.length, cosmeticos: (cosBase.genericos || []).length + (cosDominio.incluir ? cosDominio.incluir.size : 0),
        fontes: fontes.length,
      });
    } catch (e) {
      idx = null; cosBase = null; cosDominio = null;
      registrarLog && registrarLog('escudo-erro', { erro: e.message });
    }
  }

  function agendarAuto(ms) {
    if (timerAuto) clearTimeout(timerAuto);
    timerAuto = setTimeout(async () => {
      try { if (autoAtivo) await atualizarAuto(); }
      catch (e) { registrarLog && registrarLog('escudo-auto-erro', { erro: e.message }); }
      agendarAuto(Math.max(1, autoIntervaloHoras) * 3600000);
    }, ms);
    if (timerAuto.unref) timerAuto.unref();
  }

  async function atualizarAuto({ forcar = false, ids = null } = {}) {
    const ativas = {};
    for (const def of CATALOGO) if (listaAtivaAuto(def)) ativas[def.id] = true;
    const r = await atualizador.atualizar({ forcar, ids, ativas });
    carregarListas();
    return r;
  }

  function desativadoNoSite(host) {
    return motor.sufixos(host).some((s) => sitesDesativados.has(s));
  }

  function cosmeticoNoSite(host) {
    return motor.sufixos(host).some((s) => cosmeticoDesativados.has(s));
  }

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
      const wc = det.webContentsId != null ? webContents.fromId(det.webContentsId) : null;
      paginaUrl = wc ? wc.getURL() : (det.referrer || '');
    }
    if (desativadoNoSite(motor.hostDe(paginaUrl))) return false;
    const r = motor.decidir(idx, { url: det.url, tipo, paginaUrl });
    if (!r || r.acao !== 'bloquear') return false;
    contadores.set(det.webContentsId, (contadores.get(det.webContentsId) || 0) + 1);
    totalBloqueios++;
    registrarEvento('bloqueio', { url: String(det.url).slice(0, 220), regra: String(r.regra || '').slice(0, 160) });
    diagnosticoPlayer(det, tipo, paginaUrl, r.regra);
    return true;
  }

  function anexarSessao(s, ghostery) {
    if (!s) return;
    registrarPonteV3(s);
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
                totalBloqueios++;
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

  function aplicarCosmetico(wc) {
    if (!ativo || (!cosBase && !cosDominio)) return;
    const host = motor.hostDe(wc.getURL());
    if (!host || desativadoNoSite(host) || cosmeticoNoSite(host)) return;
    let css = cssCache.get(host);
    if (css === undefined) {
      const a = motor.cssPara(cosBase, host);
      const b = motor.cssPara(cosDominio, host);
      css = [a, b].filter(Boolean).join('\n');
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

  // ---- Popup Blocker (strict): decide o que fazer com cada tentativa de popup/aba nova.
  const SINAIS_POPUNDER = /\/sklnk\/|\/rdl\/|[?&](fadl|pbc|pbi|bavar|puid|var)=/i;
  function avaliarPopup(url, paginaUrl) {
    const destino = String(url || '');
    const origem = String(paginaUrl || '');
    if (!/^https?:\/\//i.test(destino)) return { acao: 'allow', motivo: 'URL interna' };
    if (!/^https?:\/\//i.test(origem)) return { acao: 'allow', motivo: 'Origem interna' };
    const destHost = motor.hostDe(destino);
    const origHost = motor.hostDe(origem);
    if (!destHost || !origHost) return { acao: 'allow', motivo: 'Sem domínio' };
    if (popupModo === 'desligado' || !ativo) return { acao: 'allow', motivo: 'Bloqueio desligado' };
    const permitido = popupPermitidos.some((d) => motor.dentroDe(destHost, d) || motor.dentroDe(origHost, d));
    if (permitido) return { acao: 'allow', motivo: 'Permitido por você' };
    const bloqueado = popupBloqueados.some((d) => motor.dentroDe(destHost, d) || motor.dentroDe(origHost, d));
    if (bloqueado) return { acao: 'block', motivo: 'Bloqueado por você' };
    if (desativadoNoSite(origHost)) return { acao: 'allow', motivo: 'Site sem bloqueio' };

    const regra = idx ? motor.decidir(idx, { url: destino, tipo: 'popup', paginaUrl: origem }) : null;
    const suspeito = SINAIS_POPUNDER.test(destino);
    const terceiro = motor.dominioRegistravel(destHost) !== motor.dominioRegistravel(origHost);
    if (popupModo === 'auto' && (suspeito || (terceiro && regra && regra.acao === 'bloquear'))) {
      return { acao: 'block', motivo: suspeito ? 'Redirecionador de anúncio' : 'Regra de lista ($popup)', regra: regra && regra.regra };
    }
    return {
      acao: 'ask',
      motivo: suspeito ? 'Redirecionador suspeito detectado' : (regra && regra.acao === 'bloquear' ? 'Popup de anúncio (lista de filtros)' : 'Tentativa de abrir popup / nova página'),
      regra: regra && regra.regra,
    };
  }

  function decidirPopup(url, paginaUrl, acao, lembrar) {
    const destHost = motor.hostDe(url);
    const origHost = motor.hostDe(paginaUrl);
    const dominios = [...new Set([origHost, destHost].filter(Boolean))];
    if (acao === 'permitir' || acao === 'bloquear') {
      if (acao === 'permitir') popupsPermitidos++;
      else popupsBloqueados++;
      registrarEvento(acao === 'permitir' ? 'popup-permitido' : 'popup-bloqueado', {
        origem: String(paginaUrl || '').slice(0, 200), destino: String(url || '').slice(0, 220),
      });
      if (lembrar && dominios.length) {
        const alvo = acao === 'permitir' ? popupPermitidos : popupBloqueados;
        const outro = acao === 'permitir' ? popupBloqueados : popupPermitidos;
        for (const d of dominios) {
          if (!alvo.includes(d)) alvo.push(d);
          const idxOutro = outro.indexOf(d);
          if (idxOutro >= 0) outro.splice(idxOutro, 1);
        }
      }
      salvarEstado();
    }
    return { ok: true };
  }

  function estadoAuto() {
    const e = atualizador.estado();
    return {
      ...e,
      listas: e.listas.map((l) => ({ ...l, ativa: listaAtivaAuto(CATALOGO.find((d) => d.id === l.id) || { id: l.id }), desligada: autoListasOff.has(l.id) })),
      ativo: autoAtivo, intervaloHoras: autoIntervaloHoras, perfil: autoPerfil,
      desativadas: [...autoListasOff], perfis: PERFIS,
    };
  }

  function estadoPopup() {
    return {
      modo: popupModo, permitidos: [...popupPermitidos], bloqueados: [...popupBloqueados],
      bloqueadosTotal: popupsBloqueados, permitidosTotal: popupsPermitidos,
      eventos: eventos.filter((x) => String(x.tipo).startsWith('popup')).slice(-60).reverse(),
    };
  }

  // ============================================================================
  // Camada autonoma: o Escudo instala a si mesmo no navegador Electron anfitriao
  // sem exigir nenhuma alteracao nos arquivos do navegador.
  // ============================================================================
  const RAIZ_EXTENSAO = path.dirname(__dirname);
  const PONTE_FRAME = path.join(__dirname, 'ponte-v3.js');
  let ponteRegistrada = false;
  let ipcRegistrada = false;
  let avisosRegistrados = false;
  const AVISO_PRELOAD = path.join(__dirname, 'avisos-pagina.js');

  // Preload proprio das paginas da extensao (options.html / popup.html): expoe
  // window.__escudoV3 -> ipcMain 'cw-escudo-v3', servido pelo motor desta extensao.
  function registrarPonteV3(s) {
    if (!s) return;
    try {
      s.registerPreloadScript({ type: 'frame', id: 'cw-escudo-v3-ponte', filePath: PONTE_FRAME, matches: ['chrome-extension://*/*'] });
    } catch (e) {
      registrarLog && registrarLog('escudo-ponte-erro', { erro: e.message });
    }
  }

  // Preload dos avisos do Popup Blocker: roda dentro de cada pagina http/https carregada.
  const preloadAvisosSessoes = new WeakSet();
  function registrarPreloadAvisos(s) {
    if (!s || preloadAvisosSessoes.has(s)) return;
    preloadAvisosSessoes.add(s);
    try {
      s.registerPreloadScript({ type: 'frame', id: 'cw-escudo-avisos', filePath: AVISO_PRELOAD, matches: ['http://*/*', 'https://*/*'] });
    } catch (e) {
      registrarLog && registrarLog('escudo-avisos-preload-erro', { erro: e.message });
    }
  }

  function registrarCamadaAutonoma() {
    if (!avisosRegistrados) {
      avisosRegistrados = true;
      app.on('session-created', registrarPreloadAvisos);
      try { for (const wc of webContents.getAllWebContents()) registrarPreloadAvisos(wc.session); } catch {}
      ipcMain.on('cw-escudo-aviso-decidir', (e, d) => {
        try { resolverPopupAviso(e.sender, d); } catch (erro) {
          registrarLog && registrarLog('popup-decisao-erro', { erro: String(erro && erro.message || erro) });
        }
      });
    }
    if (!ponteRegistrada) {
      ponteRegistrada = true;
      app.on('session-created', registrarPonteV3);
      try { for (const wc of webContents.getAllWebContents()) registrarPonteV3(wc.session); } catch {}
    }
    if (!ipcRegistrada) {
      ipcRegistrada = true;
      ipcMain.handle('cw-escudo-v3', async (e, msg) => {
        const url = String((e && e.sender && e.sender.getURL) ? e.sender.getURL() : '');
        if (!/^chrome-extension:\/\//i.test(url)) throw new Error('Acesso negado.');
        const nome = String((msg && msg.api) || '');
        const a0 = (msg && Array.isArray(msg.args) && msg.args[0]) || {};
        return apiV3(nome, a0);
      });
    }
  }

  // Seletor de elementos: roda picker.js na pagina da aba informada e cria a regra ocultar-elemento do site.
  async function escolherElemento(tabId) {
    const wc = webContents.fromId(Number(tabId));
    if (!wc || wc.isDestroyed()) throw new Error('Página não encontrada.');
    const codigo = fs.readFileSync(path.join(RAIZ_EXTENSAO, 'picker.js'), 'utf8');
    try { wc.focus(); } catch { /* sem foco: o clique ainda funciona */ }
    const sel = await wc.executeJavaScript(codigo + '\n;window.__escudoPicker()', true);
    if (!sel) return { ok: false, sel: null };
    const host = new URL(wc.getURL()).hostname.replace(/^www\./, '');
    api.anexarPersonalizada(`${host}##${sel}`);
    return { ok: true, sel, host };
  }

  function apiV3(nome, a0) {
    switch (nome) {
      case 'estado': return api.estado();
      case 'estatisticas': return api.estatisticas();
      case 'pagina': {
        const host = String(a0.host || '').toLowerCase();
        return { ativo, desativado: desativadoNoSite(host), cosmetico: cosmeticoNoSite(host), bloqueios: api.bloqueiosDoSite(host) };
      }
      case 'testarUrl': return api.testarUrl(a0.url, a0.paginaUrl);
      case 'ativo': api.definirAtivo(!!a0.ativo); return { ok: true };
      case 'site': api.definirSite(a0.host, !!a0.desativado); return { ok: true };
      case 'cosmetico': api.definirCosmetico(a0.host, !!a0.desativado); return { ok: true };
      case 'personalizadas.ler': return { texto: api.personalizadasTexto() };
      case 'personalizadas.salvar': return api.definirPersonalizadas(String(a0.texto || ''));
      case 'listas.importar': return api.importarLista(a0.nome, String(a0.texto || ''));
      case 'listas.remover': return api.removerLista(a0.id);
      case 'listas.exportar': return api.exportarListas();
      case 'listas.baixar': {
        const url = String(a0.url || '').trim();
        if (!/^https?:\/\//i.test(url)) throw new Error('Endereço inválido (use http:// ou https://).');
        return fetch(url).then(async (resp) => {
          if (!resp.ok) throw new Error('erro ' + resp.status);
          const texto = await resp.text();
          const nome = String(a0.nome || decodeURIComponent(url.split('/').pop() || '').replace(/\.txt$/i, '') || 'Lista');
          return api.importarLista(nome, texto);
        });
      }
      case 'padrao.listas': return api.padraoListas();
      case 'padrao.listaAtiva': return api.definirListaPadrao(a0.arquivo, !!a0.ativa);
      case 'padrao.cosmetico': return api.padraoCosmetico();
      case 'padrao.regraAtiva': return api.definirRegraPadrao(a0.linha, !!a0.ativa);
      case 'padrao.restaurar': return api.restaurarPadrao();
      case 'auto.estado': return estadoAuto();
      case 'auto.configurar': return api.autoConfigurar(a0);
      case 'auto.listaAtiva': return api.autoListaAtiva(a0.id, !!a0.ativa);
      case 'auto.atualizar': return api.autoAtualizar({ forcar: !!a0.forcar, ids: Array.isArray(a0.ids) ? a0.ids : null });
      case 'auto.restaurar': return api.autoRestaurar();
      case 'auto.limparCache': return api.autoLimparCache(a0.id);
      case 'picker': return escolherElemento(a0.tabId);
      case 'popup.estado': return estadoPopup();
      case 'popup.configurar': return api.popupConfigurar(typeof a0 === 'string' ? a0 : (a0.modo || 'strict'));
      case 'popup.site': return api.popupSite(a0.dominio, a0.acao);
      case 'configuracao.exportar': return api.configuracaoExportar();
      case 'configuracao.importar': return api.configuracaoImportar(a0.json);
      case 'catalogo': return { catalogo: CATALOGO, perfis: PERFIS };
      default: throw new Error('API não suportada pelo Escudo: ' + nome);
    }
  }

  // ---- Popup Blocker (strict): aviso injetado DENTRO da pagina que tentou abrir o popup.
  // Os avisos ficam guardados por pagina (webContents do webview). Cada pagina recebe a
  // lista pelo preload avisos-pagina.js, que desenha a pilha no canto superior direito.
  //  - o mesmo link repetido soma no contador do aviso que ja esta na tela;
  //  - avisos de links diferentes empilham abaixo do primeiro;
  //  - ao decidir ou fechar um aviso, os seguintes sobem para a posicao dele.
  const MAX_AVISOS_PAGINA = 30;
  const avisosPorPagina = new Map(); // id do webContents -> { wc, itens: [{ id, url, origem, motivo, contador }] }
  const paginasComCanal = new Set();
  let seqAviso = 0;

  function enviarAvisos(wc) {
    if (!wc || wc.isDestroyed()) return;
    const reg = avisosPorPagina.get(wc.id);
    const itens = reg ? reg.itens.map((x) => ({
      id: x.id,
      origem: String(x.origem || '').slice(0, 500),
      destino: String(x.url || '').slice(0, 800),
      motivo: x.motivo || '',
      contador: x.contador,
    })) : [];
    try {
      wc.send('cw-escudo-avisos', { itens });
    } catch (e) {
      registrarLog && registrarLog('popup-aviso-erro', { erro: String(e && e.message || e) });
    }
  }

  function garantirCanalPagina(wc) {
    if (paginasComCanal.has(wc.id)) return;
    paginasComCanal.add(wc.id);
    // A pagina recarregou: o aviso precisa ser desenhado de novo.
    wc.on('did-finish-load', () => enviarAvisos(wc));
    // Navegou para outra pagina: os avisos da pagina anterior nao valem mais.
    wc.on('did-navigate', () => {
      avisosPorPagina.delete(wc.id);
      enviarAvisos(wc);
    });
    wc.once('destroyed', () => {
      avisosPorPagina.delete(wc.id);
      paginasComCanal.delete(wc.id);
    });
  }

  function enfileirarPopupAviso(item) {
    const wc = item.wc;
    if (!wc || wc.isDestroyed()) return;
    let reg = avisosPorPagina.get(wc.id);
    if (!reg) {
      reg = { wc, itens: [] };
      avisosPorPagina.set(wc.id, reg);
    }
    garantirCanalPagina(wc);
    // Mesmo link ja aguardando decisao: soma no contador em vez de abrir outro aviso.
    const existente = reg.itens.find((x) => x.url === item.url);
    if (existente) {
      existente.contador++;
      enviarAvisos(wc);
      return;
    }
    if (reg.itens.length >= MAX_AVISOS_PAGINA) {
      registrarLog && registrarLog('popup-fila-cheia', { destino: String(item.url || '').slice(0, 300) });
      return;
    }
    reg.itens.push({
      id: 'pv' + (++seqAviso), url: item.url, origem: item.origem, motivo: item.motivo, contador: 1,
    });
    enviarAvisos(wc);
  }

  // Decisao vinda do preload da pagina. A main confere a pagina de origem e o id do aviso.
  function resolverPopupAviso(wc, d) {
    if (!wc || !d || wc.isDestroyed()) return { ok: false };
    const acao = String(d.acao || '');
    if (!['permitir', 'bloquear', 'fechar'].includes(acao)) return { ok: false };
    const reg = avisosPorPagina.get(wc.id);
    if (!reg) return { ok: false };
    const id = String(d.id || '');
    const pos = reg.itens.findIndex((x) => x.id === id);
    if (pos < 0) return { ok: false };
    const [item] = reg.itens.splice(pos, 1);
    if (!reg.itens.length) avisosPorPagina.delete(wc.id);
    const origem = String(item.origem || '').slice(0, 200);
    const destino = String(item.url || '').slice(0, 300);

    if (acao === 'fechar') {
      registrarLog && registrarLog('popup-permissao-ignorada', { origem, destino });
    } else {
      try { decidirPopup(item.url, item.origem, acao, !!d.lembrar); } catch (e) {
        registrarLog && registrarLog('popup-decisao-erro', { erro: String(e && e.message || e) });
      }
      registrarLog && registrarLog('popup-decisao-usuario', {
        acao, lembrar: !!d.lembrar, motivo: item.motivo || '', origem, destino,
      });
      const host = wc.hostWebContents;
      if (acao === 'permitir' && host && !host.isDestroyed()) host.send('nav-nova-aba', item.url);
    }
    enviarAvisos(wc);
    return { ok: true };
  }

  // Intercepta window.open / target=_blank dos webviews antes do handler do navegador.
  // Envolve o metodo de instancia para que, se o navegador registrar o handler depois
  // do Escudo, a decisao do Escudo rode primeiro e o handler original continue valendo
  // para os popups permitidos.
  let popupHookRegistrado = false;
  function instalarPopupHook() {
    if (popupHookRegistrado) return;
    popupHookRegistrado = true;
    app.on('web-contents-created', (_e, wc) => {
      if (!wc || wc.getType() !== 'webview') return;
      const originalSet = typeof wc.setWindowOpenHandler === 'function' ? wc.setWindowOpenHandler.bind(wc) : null;
      if (!originalSet) return;
      const decidir = (url) => {
        try { if (!url || new URL(url).protocol === 'about:') return { acao: 'block', motivo: 'Popup vazio' }; } catch {}
        try { return avaliarPopup(url, wc.getURL()); } catch (erro) {
          registrarLog && registrarLog('popup-escudo-erro', { erro: String(erro && erro.message || erro) });
          return { acao: 'allow' };
        }
      };
      const aplicarDecisao = (url, seguir) => {
        const d = decidir(url);
        if (d.acao === 'block') {
          registrarLog && registrarLog('popup-bloqueado-escudo', {
            origem: String(wc.getURL() || '').slice(0, 200), destino: String(url || '').slice(0, 300),
            motivo: d.motivo, regra: String(d.regra || '').slice(0, 120),
          });
          return { action: 'deny' };
        }
        if (d.acao === 'ask') {
          enfileirarPopupAviso({ url, origem: wc.getURL(), motivo: d.motivo, wc });
          registrarLog && registrarLog('popup-permissao-solicitada', {
            origem: String(wc.getURL() || '').slice(0, 200), destino: String(url || '').slice(0, 300), motivo: d.motivo,
          });
          return { action: 'deny' };
        }
        return seguir ? seguir() : { action: 'deny' };
      };
      try {
        wc.setWindowOpenHandler = (handler) => originalSet(({ url, ...rest }) =>
          aplicarDecisao(url, () => handler({ url, ...rest })));
      } catch {}
      // Cobre o caso de o navegador ja ter registrado o handler antes do Escudo.
      try {
        originalSet(({ url }) => aplicarDecisao(url, () => {
          const host = wc.hostWebContents;
          if (host && !host.isDestroyed()) host.send('nav-nova-aba', url);
          return { action: 'deny' };
        }));
      } catch (e) {
        registrarLog && registrarLog('popup-hook-erro', { erro: String(e && e.message || e) });
      }
    });
  }

  // Liga o bloqueio nas sessoes que ja estao abertas (quando a extensao e importada com o
  // navegador rodando) e nas que forem criadas depois. anexarSessao e idempotente por sessao.
  function anexarSessoesAbertas() {
    const vistas = new Set();
    const anexar = (s) => {
      if (!s || vistas.has(s)) return;
      vistas.add(s);
      try { anexarSessao(s); } catch (e) {
        registrarLog && registrarLog('escudo-sessao-erro', { erro: String(e && e.message || e) });
      }
    };
    try { anexar(session.defaultSession); } catch {}
    try { for (const wc of webContents.getAllWebContents()) anexar(wc.session); } catch {}
    app.on('session-created', anexar);
  }

  const api = {
    iniciar() {
      if (iniciado) return !!idx;
      iniciado = true;
      carregarEstado();
      carregarListas();
      registrarCamadaAutonoma();
      instalarPopupHook();
      anexarSessoesAbertas();
      agendarAuto(15000); // primeira atualizacao 15s depois de abrir o navegador
      return !!idx;
    },
    anexarSessao,
    // Popups/abas novas: strict (pergunta), auto (bloqueia conhecidos e pergunta o resto).
    avaliarPopup,
    decidirPopup,
    bloquearPopup(url, paginaUrl) {
      const r = avaliarPopup(url, paginaUrl);
      if (r.acao !== 'block') return false;
      registrarLog && registrarLog('escudo-popup-bloqueado', {
        url: String(url).slice(0, 200), motivo: r.motivo, regra: String(r.regra || '').slice(0, 120),
      });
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
        regrasIgnoradas: idx ? idx.ignoradas : 0,
        regrasCortadas: idx ? idx.cortadas : 0,
        fontes: fontesAtivas.length,
        auto: estadoAuto(),
        popup: estadoPopup(),
        totalBloqueios,
      };
    },
    estatisticas() {
      return {
        regrasAtivas: idx ? idx.total : 0,
        regrasIgnoradas: idx ? idx.ignoradas : 0,
        fontes: fontesAtivas,
        totalBloqueios,
        popupsBloqueados,
        popupsPermitidos,
        sitesDesativados: sitesDesativados.size,
        listasImportadas: listasImportadas.length,
        auto: estadoAuto(),
        eventos: eventos.slice(-80).reverse(),
      };
    },
    testarUrl(url, paginaUrl = '') {
      const r = motor.decidir(idx, { url: String(url || ''), tipo: 'document', paginaUrl: String(paginaUrl || '') });
      if (!r) return { decisao: 'nao-bloqueado', regra: '', origem: '' };
      return { decisao: r.acao, regra: r.regra || '', origem: r.acao === 'bloquear' ? 'bloqueio' : 'excecao' };
    },
    // ---- Listas automaticas
    autoEstado: estadoAuto,
    autoConfigurar({ ativo: v, intervaloHoras, perfil } = {}) {
      if (v !== undefined) autoAtivo = !!v;
      if (intervaloHoras !== undefined) autoIntervaloHoras = Math.min(72, Math.max(1, Number(intervaloHoras) || 6));
      if (perfil !== undefined && PERFIS[perfil]) {
        autoPerfil = perfil;
        autoListasOff = new Set(CATALOGO.filter((d) => !padraoDoPerfil(d, perfil)).map((d) => d.id));
      }
      salvarEstado();
      carregarListas();
      if (autoAtivo) agendarAuto(2000);
      else if (timerAuto) { clearTimeout(timerAuto); timerAuto = null; }
      return estadoAuto();
    },
    autoListaAtiva(id, ativa) {
      const def = CATALOGO.find((x) => x.id === id);
      if (!def) return { ok: false };
      if (ativa) autoListasOff.delete(id); else autoListasOff.add(id);
      salvarEstado();
      carregarListas();
      return { ok: true, estado: estadoAuto() };
    },
    async autoAtualizar({ forcar = false, ids = null } = {}) {
      return atualizarAuto({ forcar, ids });
    },
    autoRestaurar() {
      autoAtivo = true; autoIntervaloHoras = 6; autoPerfil = 'equilibrado';
      autoListasOff = new Set(CATALOGO.filter((d) => !padraoDoPerfil(d, 'equilibrado')).map((d) => d.id));
      salvarEstado();
      carregarListas();
      agendarAuto(2000);
      return estadoAuto();
    },
    autoLimparCache(id) {
      atualizador.removerCache(id);
      carregarListas();
      return estadoAuto();
    },
    // ---- Popup Blocker
    popupEstado: estadoPopup,
    popupConfigurar(modo) {
      if (['strict', 'auto', 'desligado'].includes(modo)) popupModo = modo;
      salvarEstado();
      return estadoPopup();
    },
    popupSite(dominio, acao) {
      const d = String(dominio || '').toLowerCase().replace(/^www\./, '').trim();
      if (!d || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(d)) throw new Error('Domínio inválido.');
      popupPermitidos = popupPermitidos.filter((x) => x !== d);
      popupBloqueados = popupBloqueados.filter((x) => x !== d);
      if (acao === 'permitir') popupPermitidos.push(d);
      else if (acao === 'bloquear') popupBloqueados.push(d);
      salvarEstado();
      return estadoPopup();
    },
    definirCosmetico(host, desativado) {
      const h = String(host || '').toLowerCase().trim();
      if (!h) return;
      if (desativado) cosmeticoDesativados.add(h);
      else for (const s of [...cosmeticoDesativados]) if (h === s || h.endsWith('.' + s)) cosmeticoDesativados.delete(s);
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
      return { id, total: dominios.length, regras: idx ? idx.total : 0 };
    },
    removerLista(id) {
      const meta = listasImportadas.find((l) => l.id === String(id));
      if (!meta) return { ok: false };
      try { fs.unlinkSync(path.join(dirImportadas, meta.id + '.txt')); } catch {}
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
        } catch {}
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
      return { regras: idx ? idx.total : 0, ignoradas: idx ? idx.ignoradas : 0 };
    },
    definirAtivo(v) { ativo = !!v; salvarEstado(); },
    definirSite(host, desativado) {
      const h = String(host || '').toLowerCase().trim();
      if (!h) return;
      if (desativado) sitesDesativados.add(h);
      else for (const s of [...sitesDesativados]) if (h === s || h.endsWith('.' + s)) sitesDesativados.delete(s);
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
    // ---- Regras padrao embutidas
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
    configuracaoExportar() {
      return {
        json: JSON.stringify({
          versao: 3, ativo, sitesDesativados: [...sitesDesativados], sitesSemCosmetico: [...cosmeticoDesativados],
          personalizadas, listasImportadas, listasPadraoOff: [...listasPadraoOff], regrasPadraoOff: [...regrasPadraoOff],
          autoAtivo, autoIntervaloHoras, autoListasOff: [...autoListasOff], autoPerfil,
          popupModo, popupPermitidos, popupBloqueados,
        }, null, 2),
      };
    },
    configuracaoImportar(json) {
      const texto = typeof json === 'string' ? json : (json && json.json) || '';
      const j = JSON.parse(texto);
      if (!j || typeof j !== 'object') throw new Error('Arquivo de configuração inválido.');
      const arr = (v) => Array.isArray(v) ? v.map((x) => String(x)) : [];
      ativo = j.ativo !== false;
      sitesDesativados = new Set(arr(j.sitesDesativados));
      cosmeticoDesativados = new Set(arr(j.sitesSemCosmetico));
      personalizadas = typeof j.personalizadas === 'string' ? j.personalizadas : '';
      listasImportadas = Array.isArray(j.listasImportadas) ? j.listasImportadas.filter((l) => l && l.id) : [];
      listasPadraoOff = new Set(arr(j.listasPadraoOff));
      regrasPadraoOff = new Set(arr(j.regrasPadraoOff));
      autoAtivo = j.autoAtivo !== false;
      autoIntervaloHoras = Math.min(72, Math.max(1, Number(j.autoIntervaloHoras) || 6));
      autoPerfil = PERFIS[j.autoPerfil] ? j.autoPerfil : 'equilibrado';
      autoListasOff = new Set(j.autoListasOff !== undefined ? arr(j.autoListasOff)
        : CATALOGO.filter((d) => !padraoDoPerfil(d, autoPerfil)).map((d) => d.id));
      popupModo = ['strict', 'auto', 'desligado'].includes(j.popupModo) ? j.popupModo : 'strict';
      popupPermitidos = arr(j.popupPermitidos);
      popupBloqueados = arr(j.popupBloqueados);
      salvarEstado();
      carregarListas();
      if (autoAtivo) agendarAuto(2000);
      return { ok: true, regras: idx ? idx.total : 0 };
    },
    catalogo: CATALOGO,
  };
  return api;
}

// Ponto de entrada para o navegador (declarado no manifest em "electron_main").
// O navegador entrega a pasta de dados e o log; a extensao cuida do resto.
function criarPlugin({ app: appHost, dataDir, registrarLog } = {}) {
  const instancia = criarEscudo({
    app: appHost || app,
    dirListas: path.join(__dirname, 'listas'),
    dirDados: dataDir || path.join(app.getPath('userData'), 'escudo'),
    registrarLog: registrarLog || null,
    fromElectronDetails: null,
  });
  return {
    iniciar: () => instancia.iniciar(),
    anexarSessao: (s) => instancia.anexarSessao(s),
    bloquearPopup: (url, paginaUrl) => instancia.bloquearPopup(url, paginaUrl),
  };
}

module.exports = { criarEscudo, criarPlugin };
