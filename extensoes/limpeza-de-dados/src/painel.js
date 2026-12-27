// Interface da extensao Limpeza de dados (popup ou pagina de opcoes).
// A limpeza usa chrome.browsingData.remove, liberada pela permissao "browsingData" do manifest.
(function () {
  const lista = document.getElementById('opcoes');
  const campoSite = document.getElementById('site');
  const resultado = document.getElementById('resultado');
  const botoesEscopo = document.querySelectorAll('[data-escopo]');
  let escopo = 'site';
  let pendente = null; // botao aguardando segundo clique (acoes destrutivas)

  function mostrar(tipo, texto) {
    resultado.className = 'resultado' + (tipo ? ' ' + tipo : '');
    resultado.textContent = texto;
  }

  async function executar(tipos) {
    const pedido = montarPedido(escopo, campoSite.value, tipos);
    if (pedido.erro) { mostrar('erro', pedido.erro); return; }
    if (!chrome.browsingData || !chrome.browsingData.remove) {
      mostrar('erro', 'Este navegador não permite limpar dados por extensão.');
      return;
    }
    const opcoes = pedido.escopo === 'site'
      ? { origins: ['https://' + pedido.host], since: 0 }
      : { since: 0 };
    mostrar('', 'Limpando…');
    try {
      await chrome.browsingData.remove(opcoes, tiposDeDados(pedido.tipos));
      const nota = pedido.ignorados && pedido.ignorados.length ? ' (o cache não é apagado por site)' : '';
      mostrar('ok', `✓ Limpo agora em ${pedido.escopo === 'site' ? pedido.host : 'todos os sites'}${nota}`);
    } catch (e) {
      mostrar('erro', `Não foi possível: ${(e && e.message) || e}`);
    }
  }

  function desenharOpcoes() {
    lista.innerHTML = '';
    const todas = OPCOES_LIMPEZA.map((o) => ({ id: o.id, titulo: o.titulo, desc: o.desc, confirma: !!o.confirma, tipos: [o.id] }));
    todas.push({
      id: 'todos', titulo: 'Limpar tudo',
      desc: 'Cache, cookies e armazenamento de todos os sites. Você sairá de todas as contas.',
      confirma: true, tipos: OPCOES_LIMPEZA.map((o) => o.id),
    });
    for (const op of todas) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'opcao';
      b.dataset.id = op.id;
      const t = document.createElement('strong'); t.textContent = op.titulo;
      const d = document.createElement('small'); d.textContent = op.desc;
      b.append(t, d);
      b.addEventListener('click', () => acionar(b, op));
      lista.appendChild(b);
    }
  }

  // Acao com confirmacao em dois cliques (funciona sem caixas de dialogo).
  function acionar(botao, op) {
    if (op.confirma && pendente !== botao) {
      if (pendente) pendente.classList.remove('confirmar');
      pendente = botao;
      botao.classList.add('confirmar');
      mostrar('aviso', `Clique de novo em "${op.titulo}" para confirmar.`);
      return;
    }
    if (pendente) { pendente.classList.remove('confirmar'); pendente = null; }
    executar(op.tipos);
  }

  botoesEscopo.forEach((b) => b.addEventListener('click', () => {
    escopo = b.dataset.escopo;
    botoesEscopo.forEach((x) => x.classList.toggle('ativo', x === b));
    campoSite.disabled = escopo === 'todos';
    mostrar('', '');
  }));

  // Preenche o site com a aba ativa do navegador (quando houver).
  try {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const url = tabs && tabs[0] && tabs[0].url;
      try { if (url && !campoSite.value) campoSite.value = new URL(url).hostname; } catch (e) { /* aba sem site */ }
    });
  } catch (e) { /* sem API de abas */ }

  desenharOpcoes();
})();
