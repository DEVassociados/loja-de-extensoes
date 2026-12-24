// YouTube (mundo principal da pagina): remove os blocos de anuncio das respostas do player.
// Mesma ideia do json-prune usado em listas de filtros: os campos adPlacements, playerAds e adSlots somem antes do
// player ler a resposta. Melhor esforco: o YouTube muda o player com frequencia.
(function () {
  const CAMPOS = ['adPlacements', 'playerAds', 'adSlots'];
  function limpar(obj) {
    if (!obj || typeof obj !== 'object') return obj;
    for (const c of CAMPOS) if (c in obj) delete obj[c];
    if (obj.playerResponse && typeof obj.playerResponse === 'object') limpar(obj.playerResponse);
    return obj;
  }

  const parseOriginal = JSON.parse;
  JSON.parse = function (texto, reviver) {
    const obj = parseOriginal.call(this, texto, reviver);
    try { if (obj && typeof obj === 'object') limpar(obj); } catch { /* nunca quebrar a pagina */ }
    return obj;
  };

  const jsonOriginal = Response.prototype.json;
  Response.prototype.json = function () {
    return jsonOriginal.call(this).then((obj) => {
      try { limpar(obj); } catch { /* ignora */ }
      return obj;
    });
  };

  let valor;
  try {
    Object.defineProperty(window, 'ytInitialPlayerResponse', {
      configurable: true,
      get() { return valor; },
      set(v) { try { limpar(v); } catch { /* ignora */ } valor = v; },
    });
  } catch { /* a pagina ja definiu a propriedade */ }
})();
