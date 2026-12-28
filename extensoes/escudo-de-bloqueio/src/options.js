// Configuracoes do Escudo: estado geral, sites com excecao, regras criadas pelo seletor,
// regras padrao (listas e ocultacao), listas importadas e filtros personalizados.
const $ = (id) => document.getElementById(id);

const falar = ESCUDO.falar;

function ligarChave(chave, ligado) {
  chave.classList.toggle('on', !!ligado);
  chave.setAttribute('aria-checked', String(!!ligado));
}

function listaDeSites(alvo, sites, rotulo, reativar) {
  alvo.innerHTML = '';
  if (!sites.length) { alvo.innerHTML = '<p class="vazio">Nenhum site.</p>'; return; }
  for (const site of sites) {
    const linha = document.createElement('div');
    linha.className = 'linha';
    const info = document.createElement('div');
    const nome = document.createElement('strong');
    nome.textContent = site;
    const sub = document.createElement('small');
    sub.textContent = rotulo;
    info.append(nome, sub);
    const botao = document.createElement('button');
    botao.className = 'secundario';
    botao.textContent = 'Reativar';
    botao.addEventListener('click', () => reativar(site));
    linha.append(info, botao);
    alvo.appendChild(linha);
  }
}

async function atualizarGeral() {
  try {
    const e = await falar('estado');
    ligarChave($('ativo'), e.ativo);
    $('regras').textContent = `${e.personalizadas} regra(s) de bloqueio personalizadas. Lista embutida ativa.`;
    listaDeSites($('lista-rede'), e.sitesDesativados, 'Bloqueio de anúncios desativado', async (site) => {
      await falar('site', { host: site, desativado: false });
      atualizarGeral();
    });
    listaDeSites($('lista-cosmetico'), e.sitesSemCosmetico, 'Ocultação de elementos desativada', async (site) => {
      await falar('cosmetico', { host: site, desativado: false });
      atualizarGeral();
    });
    renderizarListas(e.listas || []);
  } catch (err) {
    $('regras').textContent = err.message;
  }
}

// ---- Filtros personalizados (texto completo, modo avancado)
async function carregarPersonalizadas() {
  try {
    $('personalizadas').value = (await falar('personalizadas.ler')).texto || '';
  } catch (err) {
    $('estado-personalizadas').textContent = err.message;
  }
}

async function salvarPersonalizadas() {
  const botao = $('salvar');
  botao.disabled = true;
  $('estado-personalizadas').textContent = 'Aplicando…';
  try {
    const r = await falar('personalizadas.salvar', { texto: $('personalizadas').value });
    const ign = r.ignoradas ? ` ${r.ignoradas} linha(s) ignorada(s) por formato não suportado.` : '';
    $('estado-personalizadas').textContent = `Aplicado. ${r.regras} regra(s) ativas.${ign}`;
    atualizarGeral();
    carregarRegrasPessoais();
  } catch (err) {
    $('estado-personalizadas').textContent = err.message;
  } finally {
    botao.disabled = false;
  }
}

$('ativo').addEventListener('click', async () => {
  const ligado = $('ativo').classList.contains('on');
  try { await falar('ativo', { ativo: !ligado }); } catch (err) { $('regras').textContent = err.message; }
  atualizarGeral();
});
$('salvar').addEventListener('click', salvarPersonalizadas);

// ---- Regras criadas pelo seletor (site##seletor): editar, remover e adicionar
let regrasTexto = [];        // todas as linhas do texto de personalizadas, na ordem
let novaRegraSeq = 0;

function ehRegraPessoal(linha) {
  const t = linha.trim();
  return t.includes('##') && !t.startsWith('!');
}

function validarRegraPessoal(texto) {
  if (!texto) return 'Digite a regra.';
  const i = texto.indexOf('##');
  if (i < 1) return 'Use o formato site##seletor (ex.: exemplo.com##.anuncio).';
  const sel = texto.slice(i + 2).trim();
  if (!sel) return 'Informe o seletor depois de ##.';
  if (/[{}<>]/.test(sel)) return 'O seletor não pode conter { } < >.';
  try { document.createDocumentFragment().querySelector(sel); }
  catch { return 'Seletor CSS inválido.'; }
  return '';
}

function linhaRegra(id, texto) {
  const linha = document.createElement('div');
  linha.className = 'linha regra';
  linha.dataset.regra = id;
  const campo = document.createElement('input');
  campo.type = 'text';
  campo.value = texto;
  campo.spellcheck = false;
  campo.className = 'campo-regra';
  const remover = document.createElement('button');
  remover.className = 'secundario';
  remover.textContent = 'Remover';
  remover.addEventListener('click', () => linha.remove());
  linha.append(campo, remover);
  return linha;
}

function renderizarRegrasPessoais() {
  const alvo = $('regras-pessoais');
  alvo.innerHTML = '';
  const regras = regrasTexto.map((l, i) => ({ i, l })).filter((x) => ehRegraPessoal(x.l));
  if (!regras.length) {
    alvo.innerHTML = '<p class="vazio">Nenhuma regra criada ainda. Use "Ocultar um elemento desta página" no menu do Escudo, ou adicione uma abaixo.</p>';
    return;
  }
  for (const x of regras) alvo.appendChild(linhaRegra(String(x.i), x.l.trim()));
}

async function carregarRegrasPessoais() {
  try {
    const r = await falar('personalizadas.ler');
    regrasTexto = String(r.texto || '').split(/\r?\n/);
    renderizarRegrasPessoais();
  } catch (err) {
    $('regras-estado').textContent = err.message;
  }
}

$('regra-adicionar').addEventListener('click', () => {
  const campo = $('regra-nova');
  const texto = campo.value.trim();
  const erro = validarRegraPessoal(texto);
  if (erro) { $('regras-estado').textContent = erro; return; }
  const alvo = $('regras-pessoais');
  alvo.querySelector('.vazio')?.remove();
  alvo.appendChild(linhaRegra('nova-' + (++novaRegraSeq), texto));
  campo.value = '';
  $('regras-estado').textContent = 'Regra adicionada. Clique em "Salvar regras" para aplicar.';
});

$('regra-nova').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('regra-adicionar').click(); });

$('regras-salvar').addEventListener('click', async () => {
  const linhas = [...$('regras-pessoais').querySelectorAll('.regra')].map((el) => ({
    id: el.dataset.regra, texto: el.querySelector('input').value.trim(),
  }));
  for (const x of linhas) {
    const erro = validarRegraPessoal(x.texto);
    if (erro) { $('regras-estado').textContent = erro; return; }
  }
  // Regras que nao estao mais na tela foram removidas; comentarios e outras linhas sao mantidos.
  const editadas = new Map(linhas.filter((x) => !x.id.startsWith('nova-')).map((x) => [Number(x.id), x.texto]));
  const novas = linhas.filter((x) => x.id.startsWith('nova-')).map((x) => x.texto);
  const saida = [];
  regrasTexto.forEach((l, i) => {
    if (!ehRegraPessoal(l)) { saida.push(l); return; }
    if (editadas.has(i)) saida.push(editadas.get(i));
  });
  saida.push(...novas);
  const texto = saida.join('\n').replace(/\s+$/, '') + '\n';
  const botao = $('regras-salvar');
  botao.disabled = true;
  $('regras-estado').textContent = 'Aplicando…';
  try {
    const r = await falar('personalizadas.salvar', { texto });
    $('regras-estado').textContent = `Regras salvas. ${r.regras} regra(s) de bloqueio ativas. Recarregue as páginas para ver as mudanças.`;
    $('personalizadas').value = texto;
    regrasTexto = texto.split(/\r?\n/);
    renderizarRegrasPessoais();
    atualizarGeral();
  } catch (err) {
    $('regras-estado').textContent = err.message;
  } finally {
    botao.disabled = false;
  }
});

// ---- Regras padrao: listas de bloqueio e seletores de ocultacao (so no Contas Web)
let cosmeticoPadrao = [];

function linhaPadrao(titulo, detalhe, ligado, aoMudar, eSeletor) {
  const linha = document.createElement('div');
  linha.className = 'linha';
  const info = document.createElement('div');
  const nome = document.createElement('strong');
  nome.textContent = titulo;
  if (eSeletor) nome.className = 'sel';
  const sub = document.createElement('small');
  sub.textContent = detalhe;
  info.append(nome, sub);
  const chave = document.createElement('button');
  chave.className = 'chave';
  chave.setAttribute('role', 'switch');
  chave.setAttribute('aria-label', titulo);
  chave.innerHTML = '<span></span>';
  ligarChave(chave, ligado);
  chave.addEventListener('click', async () => {
    chave.disabled = true;
    try { await aoMudar(!chave.classList.contains('on')); }
    catch (err) { $('padrao-estado').textContent = err.message; }
    chave.disabled = false;
    carregarPadrao(false);
  });
  linha.append(info, chave);
  return linha;
}

function renderizarCosmeticoPadrao() {
  const alvo = $('padrao-cosmetico');
  const termo = ($('padrao-busca').value || '').trim().toLowerCase();
  const itens = cosmeticoPadrao.filter((x) => !termo || x.sel.toLowerCase().includes(termo));
  alvo.innerHTML = '';
  if (!itens.length) { alvo.innerHTML = '<p class="vazio">Nenhum seletor encontrado.</p>'; return; }
  for (const x of itens) {
    alvo.appendChild(linhaPadrao(x.sel, x.ativa ? 'Ligada' : 'Desligada', x.ativa,
      (ativa) => falar('padrao.regraAtiva', { linha: x.linha, ativa }), true));
  }
}

async function carregarPadrao(mostrarEstado = true) {
  if (!ESCUDO.contasWeb) {
    $('padrao-listas').innerHTML = '<p class="vazio">As regras padrão são as incluídas na própria extensão. As listas públicas (uBlock, AdGuard, EasyList) aparecem na seção Listas de bloqueio.</p>';
    $('padrao-cosmetico').innerHTML = '';
    $('padrao-estado').textContent = '';
    return;
  }
  try {
    const listas = await falar('padrao.listas');
    const alvoListas = $('padrao-listas');
    alvoListas.innerHTML = '';
    for (const l of listas) {
      alvoListas.appendChild(linhaPadrao(l.arquivo.replace(/\.txt$/i, ''),
        `${Number(l.regras).toLocaleString('pt-BR')} regras`, l.ativa,
        (ativa) => falar('padrao.listaAtiva', { arquivo: l.arquivo, ativa }), false));
    }
    cosmeticoPadrao = await falar('padrao.cosmetico');
    renderizarCosmeticoPadrao();
    if (mostrarEstado) $('padrao-estado').textContent = '';
  } catch (err) {
    $('padrao-estado').textContent = err.message;
  }
}

$('padrao-busca').addEventListener('input', renderizarCosmeticoPadrao);

$('padrao-restaurar').addEventListener('click', async () => {
  try {
    await falar('padrao.restaurar');
    $('padrao-estado').textContent = 'Regras padrão restauradas.';
    carregarPadrao(false);
    atualizarGeral();
  } catch (err) {
    $('padrao-estado').textContent = err.message;
  }
});

// ---- Listas de bloqueio importadas
function renderizarListas(listas) {
  const alvo = $('lista-itens');
  alvo.innerHTML = '';
  if (!listas.length) { alvo.innerHTML = '<p class="vazio">Nenhuma lista importada.</p>'; return; }
  for (const l of listas) {
    const linha = document.createElement('div');
    linha.className = 'linha';
    const info = document.createElement('div');
    const nome = document.createElement('strong');
    nome.textContent = l.nome;
    const sub = document.createElement('small');
    sub.textContent = `${Number(l.total).toLocaleString('pt-BR')} domínios`;
    info.append(nome, sub);
    const botao = document.createElement('button');
    botao.className = 'secundario';
    botao.textContent = 'Remover';
    botao.addEventListener('click', async () => {
      try { await falar('listas.remover', { id: l.id }); } catch (err) { $('lista-estado').textContent = err.message; }
      atualizarGeral();
    });
    linha.append(info, botao);
    alvo.appendChild(linha);
  }
}

function mensagemImportada(r) {
  const extra = r.disponiveis !== undefined && r.aplicadas !== undefined && r.aplicadas < r.disponiveis
    ? ` Aplicados ${r.aplicadas.toLocaleString('pt-BR')} de ${r.disponiveis.toLocaleString('pt-BR')} (limite do navegador).`
    : '';
  return `Importado: ${Number(r.total).toLocaleString('pt-BR')} domínios.${extra}`;
}

async function importarTexto(nome, texto, lote) {
  if (!lote) $('lista-estado').textContent = 'Importando…';
  try {
    const r = await falar('listas.importar', { nome: nome || 'Lista', texto });
    if (!lote) $('lista-estado').textContent = mensagemImportada(r);
  } catch (err) {
    $('lista-estado').textContent = err.message;
  }
  if (!lote) atualizarGeral();
}

$('lista-arquivo').addEventListener('change', async (ev) => {
  const arquivos = [...(ev.target.files || [])];
  ev.target.value = '';
  for (let i = 0; i < arquivos.length; i++) {
    const arq = arquivos[i];
    const texto = await arq.text();
    const nome = arquivos.length > 1 || !$('lista-nome').value ? arq.name.replace(/\.txt$/i, '') : $('lista-nome').value;
    $('lista-estado').textContent = `Importando arquivo ${i + 1} de ${arquivos.length}…`;
    await importarTexto(nome, texto, true);
  }
  $('lista-nome').value = '';
  $('lista-estado').textContent = arquivos.length ? `Concluído: ${arquivos.length} arquivo(s).` : $('lista-estado').textContent;
  atualizarGeral();
});

// Varios links de uma vez: um por linha, importados em sequencia.
// No Contas Web o download acontece no processo principal (sem as restricoes de CORS da pagina).
$('lista-buscar').addEventListener('click', async () => {
  const linhas = $('lista-urls').value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!linhas.length) { $('lista-estado').textContent = 'Cole pelo menos um endereço.'; return; }
  const invalidos = linhas.filter((l) => !/^https?:\/\//i.test(l));
  if (invalidos.length) { $('lista-estado').textContent = 'Endereço inválido (use http:// ou https://): ' + invalidos[0]; return; }
  let ok = 0; const falhas = [];
  for (let i = 0; i < linhas.length; i++) {
    const endereco = linhas[i];
    $('lista-estado').textContent = `Baixando ${i + 1} de ${linhas.length}…`;
    try {
      if (ESCUDO.contasWeb) {
        await falar('listas.baixar', { url: endereco });
      } else {
        const resposta = await fetch(endereco);
        if (!resposta.ok) throw new Error('erro ' + resposta.status);
        const texto = await resposta.text();
        const nome = decodeURIComponent(endereco.split('/').pop() || 'Lista').replace(/\.txt$/i, '') || 'Lista';
        await falar('listas.importar', { nome, texto });
      }
      ok++;
    } catch (err) {
      falhas.push(endereco + ' (' + err.message + ')');
    }
  }
  $('lista-urls').value = falhas.join('\n');
  $('lista-estado').textContent = `Importados ${ok} de ${linhas.length}.` + (falhas.length ? ' Falharam (ficaram na caixa acima): ' + falhas.length : '');
  atualizarGeral();
});

// Exporta todas as listas importadas em formato hosts (0.0.0.0 dominio).
$('lista-exportar').addEventListener('click', async () => {
  try {
    const r = await falar('listas.exportar');
    if (!r.listas) { $('lista-estado').textContent = 'Não há listas para exportar.'; return; }
    const blob = new Blob([r.texto], { type: 'text/plain;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'listas-de-bloqueio.txt';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    $('lista-estado').textContent = `Exportado: ${r.listas} lista(s).`;
  } catch (err) {
    $('lista-estado').textContent = 'Não consegui exportar: ' + err.message;
  }
});

// ---- Inicio: carrega tudo ao abrir a pagina
atualizarGeral();
carregarPersonalizadas();
carregarRegrasPessoais();
carregarPadrao();
