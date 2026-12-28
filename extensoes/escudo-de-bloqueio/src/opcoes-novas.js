// Secoes novas da pagina de opcoes: listas remotas e controle de popups por site.
(() => {
  const $ = (id) => document.getElementById(id);
  const falar = ESCUDO.falar;

  const rotuloData = (t) => (t ? new Date(t).toLocaleString('pt-BR') : 'nunca');

  function linhaLista(item) {
    const linha = document.createElement('div');
    linha.className = 'linha';
    const info = document.createElement('div');
    const nome = document.createElement('strong');
    nome.textContent = item.nome;
    const sub = document.createElement('small');
    sub.textContent = `${item.categoria} · ${item.regras} regras · atualizada: ${rotuloData(item.ultimaAtualizacao)}`;
    info.append(nome, sub);
    const chave = document.createElement('button');
    chave.className = 'chave' + (item.ativa ? ' on' : '');
    chave.setAttribute('role', 'switch');
    chave.setAttribute('aria-checked', String(!!item.ativa));
    chave.setAttribute('aria-label', item.nome);
    chave.innerHTML = '<span></span>';
    chave.addEventListener('click', async () => {
      try { await falar('listas.ativar', { id: item.id, ativa: !item.ativa }); } catch (e) { alert(e.message); }
      carregarListas();
    });
    linha.append(info, chave);
    return linha;
  }

  async function carregarListas() {
    try {
      const itens = await falar('listas.remotas');
      const ativas = itens.filter((i) => i.ativa).length;
      const regras = itens.filter((i) => i.ativa).reduce((n, i) => n + (i.regras || 0), 0);
      $('listas-resumo').textContent = `${ativas} de ${itens.length} listas ativas · ${regras} regras`;
      const alvo = $('listas-itens');
      alvo.innerHTML = '';
      for (const item of itens) alvo.appendChild(linhaLista(item));
    } catch (e) {
      $('listas-resumo').textContent = 'Não foi possível ler as listas: ' + e.message;
    }
  }

  $('listas-atualizar').addEventListener('click', async () => {
    $('listas-resumo').textContent = 'Atualizando…';
    try { await falar('listas.atualizar'); } catch (e) { alert(e.message); }
    carregarListas();
  });

  function linhaPopup(regra) {
    const linha = document.createElement('div');
    linha.className = 'linha';
    const info = document.createElement('div');
    const nome = document.createElement('strong');
    nome.textContent = regra.site;
    const sub = document.createElement('small');
    sub.textContent = regra.acao === 'permitir' ? 'Permitido: abre sem perguntar' : 'Bloqueado: nunca abre';
    info.append(nome, sub);
    const acoes = document.createElement('div');
    acoes.className = 'acoes';
    const trocar = document.createElement('select');
    trocar.innerHTML = '<option value="permitir">Permitir</option><option value="bloquear">Bloquear</option><option value="padrao">Perguntar</option>';
    trocar.value = regra.acao;
    trocar.addEventListener('change', async () => { await falar('popups.definir', { site: regra.site, acao: trocar.value }); carregarPopups(); });
    const remover = document.createElement('button');
    remover.className = 'secundario';
    remover.textContent = 'Remover';
    remover.addEventListener('click', async () => { await falar('popups.definir', { site: regra.site, acao: 'padrao' }); carregarPopups(); });
    acoes.append(trocar, remover);
    linha.append(info, acoes);
    return linha;
  }

  async function carregarPopups() {
    try {
      const { modo, regras } = await falar('popups.listar');
      $('popups-modo').value = modo;
      const alvo = $('popups-itens');
      alvo.innerHTML = '';
      if (!regras.length) alvo.innerHTML = '<p class="vazio">Nenhum site com regra. Os sites seguem o modo escolhido acima.</p>';
      for (const r of regras) alvo.appendChild(linhaPopup(r));
    } catch (e) {
      $('popups-itens').innerHTML = `<p class="vazio">Não foi possível ler: ${e.message}</p>`;
    }
  }

  $('popups-modo').addEventListener('change', async () => {
    await falar('popups.modo', { modo: $('popups-modo').value });
  });

  $('popup-adicionar').addEventListener('click', async () => {
    const site = $('popup-site').value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
    if (!site) return;
    await falar('popups.definir', { site, acao: $('popup-acao').value });
    $('popup-site').value = '';
    carregarPopups();
  });

  carregarListas();
  carregarPopups();
})();
