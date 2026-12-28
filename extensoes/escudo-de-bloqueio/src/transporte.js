// Ponte entre a interface (popup e configuracoes) e o servico de fundo (background.js).
// Comunicacao so por mensagens da propria extensao (chrome.runtime.sendMessage).
const ESCUDO = (function () {
  function falar(nome, args) {
    return chrome.runtime.sendMessage({ tipo: 'escudo', nome, args: args || {} }).then((r) => {
      if (!r || !r.ok) throw new Error((r && r.erro) || 'Sem resposta do escudo.');
      return r.valor;
    }, () => {
      throw new Error('O serviço da extensão não respondeu. Recarregue a extensão em chrome://extensions.');
    });
  }
  return { falar };
})();
