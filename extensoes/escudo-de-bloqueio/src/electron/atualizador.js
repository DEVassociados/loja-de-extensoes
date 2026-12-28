'use strict';
// Atualizador automatico das listas do catalogo. Baixa em segundo plano, respeita
// ETag/Last-Modified, guarda cache em disco e nunca apaga a ultima versao boa se falhar.

const fs = require('fs');
const path = require('path');
const { CATALOGO } = require('./catalogo');

const LIMITE_BYTES = 24 * 1024 * 1024; // 24 MB por lista (seguranca)
const TIMEOUT_MS = 25000;
const CONCORRENCIA = 3;

function criarAtualizador({ dirListasAuto, registrarLog, onAtualizado }) {
  fs.mkdirSync(dirListasAuto, { recursive: true });
  const arquivoMeta = path.join(dirListasAuto, 'meta.json');
  let meta = {};
  try { meta = JSON.parse(fs.readFileSync(arquivoMeta, 'utf8')); } catch { meta = {}; }
  let emAndamento = false;
  let ultimaAtualizacao = 0;

  function salvarMeta() {
    try {
      fs.writeFileSync(arquivoMeta, JSON.stringify({ ...meta, ultimaAtualizacao }, null, 2), 'utf8');
    } catch (e) { registrarLog && registrarLog('escudo-auto-erro', { erro: e.message }); }
  }

  function arquivoDe(id) { return path.join(dirListasAuto, String(id).replace(/[^a-z0-9_-]/gi, '') + '.txt'); }

  function entrada(id) {
    const def = CATALOGO.find((x) => x.id === id);
    const m = meta[id] || {};
    const arq = arquivoDe(id);
    let tamanho = 0;
    try { tamanho = fs.statSync(arq).size; } catch { /* sem cache */ }
    return {
      id,
      nome: def ? def.nome : m.nome || id,
      fonte: def ? def.fonte : 'Personalizada',
      categoria: def ? def.categoria : 'Outros',
      descricao: def ? def.descricao : '',
      url: def ? def.url : m.url || '',
      padrao: def ? !!def.padrao : true,
      pesada: def ? !!def.pesada : false,
      regras: Number(m.regras) || 0,
      atualizadaEm: Number(m.atualizadaEm) || 0,
      tamanho,
      erro: m.erro || '',
      etag: m.etag || '',
      lastModified: m.lastModified || '',
      ok: tamanho > 0 && !m.erro,
    };
  }

  function estado() {
    return {
      ativo: true,
      emAndamento,
      ultimaAtualizacao,
      listas: CATALOGO.map((d) => entrada(d.id)),
    };
  }

  function textoDe(id) {
    try { return fs.readFileSync(arquivoDe(id), 'utf8'); } catch { return ''; }
  }

  async function baixarUm(def, forcar) {
    const ant = meta[def.id] || {};
    const headers = { 'User-Agent': 'ContasWeb/Escudo3 (+auto-filter-updates)' };
    if (!forcar && ant.etag) headers['If-None-Match'] = ant.etag;
    if (!forcar && ant.lastModified) headers['If-Modified-Since'] = ant.lastModified;
    const resp = await fetch(def.url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (resp.status === 304) {
      meta[def.id] = { ...ant, erro: '', atualizadaEm: Date.now() };
      return { mudou: false, regras: ant.regras || 0 };
    }
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    const len = Number(resp.headers.get('content-length') || 0);
    if (len > LIMITE_BYTES) throw new Error('Lista maior que o limite de ' + Math.round(LIMITE_BYTES / 1048576) + ' MB');
    const texto = await resp.text();
    if (!texto || texto.length < 100) throw new Error('Lista vazia ou inválida');
    if (texto.length > LIMITE_BYTES) throw new Error('Lista maior que o limite');

    const arq = arquivoDe(def.id);
    const tmp = arq + '.tmp';
    fs.writeFileSync(tmp, texto, 'utf8');
    fs.renameSync(tmp, arq);
    const regras = texto.split(/\r?\n/).filter((l) => {
      const t = l.trim();
      return t && t[0] !== '!' && t[0] !== '#';
    }).length;
    meta[def.id] = {
      nome: def.nome,
      url: def.url,
      etag: resp.headers.get('etag') || '',
      lastModified: resp.headers.get('last-modified') || '',
      atualizadaEm: Date.now(),
      tamanho: texto.length,
      regras,
      erro: '',
    };
    return { mudou: true, regras, tamanho: texto.length };
  }

  // Atualiza as listas ativas (ou uma lista especifica / forcar todas).
  async function atualizar({ ids, ativas, forcar = false } = {}) {
    if (emAndamento) return { ignorado: true, motivo: 'atualizacao ja em andamento' };
    emAndamento = true;
    const alvo = ids && ids.length ? CATALOGO.filter((d) => ids.includes(d.id))
      : CATALOGO.filter((d) => !ativas || ativas[d.id] !== false);
    let ok = 0; let falhas = 0; let mudou = 0;
    const erros = [];
    try {
      let i = 0;
      async function worker() {
        while (i < alvo.length) {
          const def = alvo[i++];
          try {
            const r = await baixarUm(def, forcar);
            ok++;
            if (r.mudou) mudou++;
          } catch (e) {
            falhas++;
            const msg = String(e && e.message || e).slice(0, 160);
            erros.push(def.id + ': ' + msg);
            meta[def.id] = { ...(meta[def.id] || {}), nome: def.nome, url: def.url, erro: msg };
            registrarLog && registrarLog('escudo-auto-falha', { id: def.id, erro: msg });
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(CONCORRENCIA, alvo.length) }, worker));
      ultimaAtualizacao = Date.now();
      salvarMeta();
      registrarLog && registrarLog('escudo-auto-concluido', { ok, falhas, mudou });
      if (mudou && typeof onAtualizado === 'function') {
        try { onAtualizado(); } catch (e) { registrarLog && registrarLog('escudo-auto-reaplicar', { erro: e.message }); }
      }
    } finally {
      emAndamento = false;
    }
    return { ok, falhas, mudou, erros };
  }

  function removerCache(id) {
    try { fs.unlinkSync(arquivoDe(id)); } catch {}
    delete meta[id];
    salvarMeta();
  }

  return { estado, textoDe, atualizar, removerCache, salvarMeta, get emAndamento() { return emAndamento; } };
}

module.exports = { criarAtualizador };
