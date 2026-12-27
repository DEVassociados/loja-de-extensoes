// Logica pura da extensao Limpeza de dados (sem acesso ao navegador).
// Usada pela interface (painel.js) e testavel com Node.

const OPCOES_LIMPEZA = [
  { id: 'cache', titulo: 'Cache', desc: 'Arquivos temporários de todos os sites. Não desloga das contas.' },
  { id: 'cookies', titulo: 'Cookies', desc: 'Você sai das contas nos sites escolhidos.', confirma: true },
  { id: 'localstorage', titulo: 'LocalStorage e SessionStorage', desc: 'Preferências guardadas pelos sites.' },
  { id: 'indexdb', titulo: 'IndexedDB', desc: 'Bancos de dados locais dos sites.' },
  { id: 'serviceworkers', titulo: 'Service workers', desc: 'Código de fundo dos sites.' },
  { id: 'cachestorage', titulo: 'Cache de páginas offline', desc: 'Páginas salvas para uso offline.' },
];

// Tipos de dados da API browsingData do Chrome para os ids usados pela interface.
const TIPOS_CHROME = {
  cache: 'cache', cookies: 'cookies', localstorage: 'localStorage',
  indexdb: 'indexedDB', serviceworkers: 'serviceWorkers', cachestorage: 'cacheStorage',
};
function tiposDeDados(ids) {
  const r = {};
  for (const id of (Array.isArray(ids) ? ids : [])) if (TIPOS_CHROME[id]) r[TIPOS_CHROME[id]] = true;
  return r;
}

// Aceita "youtube.com", "https://www.youtube.com/watch?v=1" etc. Devolve o host ou null.
function normalizarHost(valor) {
  const s = String(valor || '').trim().toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/[\/?#].*$/, '');
  return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(s) ? s : null;
}

// Monta o pedido enviado ao navegador. Devolve { erro } se algo estiver errado.
function montarPedido(escopo, host, tipos) {
  const validos = new Set(OPCOES_LIMPEZA.map((o) => o.id));
  const lista = (Array.isArray(tipos) ? tipos : []).filter((t) => validos.has(t));
  if (!lista.length) return { erro: 'Escolha ao menos um tipo de dado.' };
  if (escopo === 'site') {
    const h = normalizarHost(host);
    if (!h) return { erro: 'Informe um site válido (ex.: youtube.com).' };
    // O cache do navegador e global: nao e apagado por site.
    const usados = lista.filter((t) => t !== 'cache');
    if (!usados.length) return { erro: 'O cache é apagado para todos os sites. Use "Todos os sites" para limpá-lo.' };
    return { escopo: 'site', host: h, tipos: usados, ignorados: usados.length < lista.length ? ['cache'] : [] };
  }
  if (escopo === 'todos') return { escopo: 'todos', host: null, tipos: lista, ignorados: [] };
  return { erro: 'Escopo inválido.' };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { OPCOES_LIMPEZA, normalizarHost, montarPedido, tiposDeDados };
}
