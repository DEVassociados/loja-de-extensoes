// Janela de aviso: mostra o popup pendente e envia a escolha do usuario ao servico.
(async () => {
  const id = new URLSearchParams(location.search).get('id');
  const pend = (await chrome.storage.session.get('popupsPendentes')).popupsPendentes || {};
  const p = pend[id];
  if (!p) { document.getElementById('titulo').textContent = 'Popup já respondido.'; return; }
  document.getElementById('titulo').textContent = `${p.site} tentou abrir um popup`;
  document.getElementById('destino').textContent = p.url;
  const motivos = { lista: 'Destino está nas listas de bloqueio.', terceiro: 'Abrir outro site de terceiros.' };
  document.getElementById('motivo').textContent = motivos[p.motivo] || '';
  for (const b of document.querySelectorAll('button[data-acao]')) {
    b.addEventListener('click', async () => {
      await chrome.runtime.sendMessage({ tipo: 'popup-resposta', id, acao: b.dataset.acao });
      window.close();
    });
  }
})();
