// Ponte entre a interface (popup e configuracoes) e o servico do escudo.
// No Contas Web a API vem do navegador (window.__cwEscudo, nomes "escudo.*").
// No Chrome/Edge ela vem do servico de fundo (background.js) por mensagens.
const ESCUDO = (function () {
  const contasWeb = typeof window.__cwEscudo === 'function';
  function falar(nome, args) {
    if (contasWeb) {
      return Promise.resolve().then(() => window.__cwEscudo('escudo.' + nome, args || {}));
    }
    return chrome.runtime.sendMessage({ tipo: 'escudo', nome, args: args || {} }).then((r) => {
      if (!r || !r.ok) throw new Error((r && r.erro) || 'Sem resposta do escudo.');
      return r.valor;
    }, () => {
      throw new Error('O serviço da extensão não respondeu. Recarregue a extensão em chrome://extensions.');
    });
  }
  return { falar, contasWeb };
})();
