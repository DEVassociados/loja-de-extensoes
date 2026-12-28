// Ponte entre a interface (popup e configuracoes) e o motor desta extensao.
// 1) Dentro de um navegador que roda o motor da extensao: window.__escudoV3 (preload proprio).
// 2) Chrome/Edge: mensagens ao service worker (background.js).
const ESCUDO = (function () {
  const autonomo = typeof window.__escudoV3 === 'function';
  function falar(nome, args) {
    if (autonomo) {
      return Promise.resolve().then(() => window.__escudoV3(nome, args || {}));
    }
    return chrome.runtime.sendMessage({ tipo: 'escudo', nome, args: args || {} }).then((r) => {
      if (!r || !r.ok) throw new Error((r && r.erro) || 'Sem resposta do escudo.');
      return r.valor;
    }, () => {
      throw new Error('O serviço da extensão não respondeu. Recarregue a extensão em chrome://extensions.');
    });
  }
  return { falar, autonomo };
})();
