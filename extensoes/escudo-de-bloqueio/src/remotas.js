// Listas publicas (uBlock Origin, AdGuard, EasyList...) baixadas e atualizadas pela propria extensao.
// Usa o mesmo conversor das listas do usuario (filtros.js). Guarda por lista: regras de bloqueio,
// de excecao e os dominios bloqueados (para decidir popups).
const REMOTAS_CATALOGO = [
  { id: 'easylist', nome: 'EasyList', categoria: 'anuncios', url: 'https://easylist.to/easylist/easylist.txt' },
  { id: 'easyprivacy', nome: 'EasyPrivacy', categoria: 'privacidade', url: 'https://easylist.to/easylist/easyprivacy.txt' },
  { id: 'ublock-filtros', nome: 'uBlock Origin — filtros', categoria: 'anuncios', url: 'https://ublockorigin.github.io/uAssets/filters/filters.txt' },
  { id: 'ublock-privacidade', nome: 'uBlock Origin — privacidade', categoria: 'privacidade', url: 'https://ublockorigin.github.io/uAssets/filters/privacy.txt' },
  { id: 'ublock-malware', nome: 'uBlock Origin — malware', categoria: 'seguranca', url: 'https://ublockorigin.github.io/uAssets/filters/badware.txt' },
  { id: 'adguard-base', nome: 'AdGuard — base', categoria: 'anuncios', url: 'https://filters.adtidy.org/extension/ublock/filters/2.txt' },
  { id: 'adguard-rastreamento', nome: 'AdGuard — rastreamento', categoria: 'privacidade', url: 'https://filters.adtidy.org/extension/ublock/filters/3.txt' },
];
const REMOTAS_META = 'remotas-meta';
const REMOTAS_INTERVALO_MIN = 360;

function remotaChave(id) { return 'remota:' + id; }

// Dominios que uma regra ||dominio^ bloqueia (usado para decidir popups de terceiros).
function hostsDeCondicoes(condicoes) {
  const hosts = [];
  for (const c of condicoes) {
    const m = /^\|\|([a-z0-9.-]+)[\^\/*]?/.exec(c.urlFilter || '');
    if (m && /^[a-z0-9.-]+$/.test(m[1]) && m[1].includes('.')) hosts.push(m[1]);
  }
  return hosts;
}

async function remotasMeta() {
  const o = await chrome.storage.local.get(REMOTAS_META);
  return o[REMOTAS_META] || {};
}

// Baixa as listas vencidas (ETag/If-Modified-Since). Erro de rede mantem a versao anterior.
async function atualizarRemotas({ forcar = false, agora = Date.now() } = {}) {
  const meta = await remotasMeta();
  const resultados = [];
  for (const item of REMOTAS_CATALOGO) {
    const m = meta[item.id] || { ativa: true };
    if (m.ativa === false) { resultados.push({ id: item.id, status: 'desligada' }); continue; }
    const vencida = !m.ultimaAtualizacao || agora - m.ultimaAtualizacao >= REMOTAS_INTERVALO_MIN * 60000;
    if (!forcar && !vencida) { resultados.push({ id: item.id, status: 'em-dia' }); continue; }
    try {
      const headers = {};
      if (m.etag) headers['If-None-Match'] = m.etag;
      if (m.modificado) headers['If-Modified-Since'] = m.modificado;
      const r = await fetch(item.url, { headers, cache: 'no-store' });
      if (r.status === 304 && m.regras) {
        meta[item.id] = { ...m, ultimaAtualizacao: agora, erro: '' };
        resultados.push({ id: item.id, status: 'inalterada' });
        continue;
      }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const texto = await r.text();
      const an = FILTROS.analisar(texto);
      const total = an.bloqueio.length + an.excecao.length;
      if (!total) throw new Error('lista sem regras de rede');
      await chrome.storage.local.set({ [remotaChave(item.id)]: { bloqueio: an.bloqueio, excecao: an.excecao, hosts: hostsDeCondicoes(an.bloqueio) } });
      meta[item.id] = { ativa: true, etag: r.headers.get('etag') || '', modificado: r.headers.get('last-modified') || '',
        ultimaAtualizacao: agora, regras: total, erro: '' };
      resultados.push({ id: item.id, status: 'atualizada', regras: total });
    } catch (e) {
      meta[item.id] = { ...m, erro: String(e && e.message || e) };
      resultados.push({ id: item.id, status: 'erro', erro: meta[item.id].erro });
    }
  }
  await chrome.storage.local.set({ [REMOTAS_META]: meta });
  return resultados;
}

// Condicoes das listas remotas ativas, prontas para o reaplicar().
async function condicoesRemotas() {
  const meta = await remotasMeta();
  const chaves = REMOTAS_CATALOGO.filter((i) => (meta[i.id] || {}).ativa !== false).map((i) => remotaChave(i.id));
  const obj = chaves.length ? await chrome.storage.local.get(chaves) : {};
  const bloqueio = []; const excecao = []; const hosts = new Set();
  for (const k of chaves) {
    const l = obj[k];
    if (!l) continue;
    bloqueio.push(...l.bloqueio); excecao.push(...l.excecao);
    for (const h of l.hosts || []) hosts.add(h);
  }
  return { bloqueio, excecao, hosts };
}

// Lista para a pagina de opcoes.
async function remotasResumo() {
  const meta = await remotasMeta();
  return REMOTAS_CATALOGO.map((i) => {
    const m = meta[i.id] || {};
    return { id: i.id, nome: i.nome, categoria: i.categoria, url: i.url, ativa: m.ativa !== false,
      regras: m.regras || 0, ultimaAtualizacao: m.ultimaAtualizacao || null, erro: m.erro || '' };
  });
}

async function remotasDefinirAtiva(id, ativa) {
  const meta = await remotasMeta();
  meta[id] = { ...(meta[id] || {}), ativa: !!ativa };
  await chrome.storage.local.set({ [REMOTAS_META]: meta });
  if (!ativa) await chrome.storage.local.remove(remotaChave(id));
}

if (typeof module !== 'undefined') module.exports = { REMOTAS_CATALOGO, hostsDeCondicoes, atualizarRemotas, condicoesRemotas };
