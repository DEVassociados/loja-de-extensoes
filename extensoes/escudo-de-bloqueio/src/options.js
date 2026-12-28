// Painel de controle do Escudo de bloqueio v3.
// Todas as acoes passam por ESCUDO.falar (window.__escudoV3 quando o navegador roda o motor,
// chrome.runtime.sendMessage no Chrome/Edge).
const $ = (id) => document.getElementById(id);
const falar = ESCUDO.falar;

const TITULOS = {
  visao: ['Visão geral', 'Controle o bloqueio de anúncios, rastreadores e popups em um só lugar.'],
  auto: ['Listas automáticas', 'Listas curadas de uBlock Origin, EasyList/AdBlock, AdGuard e Fanboy, atualizadas sem esforço.'],
  popups: ['Popup Blocker (strict)', 'Você decide, a cada tentativa, se um popup abre ou é bloqueado.'],
  sites: ['Exceções por site', 'Libere anúncios ou ocultação em sites específicos sem desligar o Escudo.'],
  regras: ['Regras e seletor', 'Oculte elementos e escreva filtros próprios no formato ABP/AdGuard.'],
  importadas: ['Listas importadas', 'Adicione listas próprias além do catálogo automático.'],
  padrao: ['Regras padrão', 'Listas embutidas e seletores de ocultação que acompanham o Escudo.'],
  backup: ['Backup e diagnóstico', 'Salve sua configuração e inspecione o motor de filtros.'],
};

function ligarChave(el, ligado) {
  el.classList.toggle('on', !!ligado);
  el.setAttribute('aria-checked', String(!!ligado));
}
function chave(titulo, ligado, aoMudar, detalhe, eCodigo) {
  const linha = document.createElement('div');
  linha.className = 'linha';
  const info = document.createElement('div');
  info.className = 'info';
  const strong = document.createElement('strong');
  strong.textContent = titulo;
  if (eCodigo) strong.className = 'sel';
  const small = document.createElement('small');
  small.textContent = detalhe || '';
  info.append(strong, small);
  const b = document.createElement('button');
  b.className = 'chave';
  b.setAttribute('role', 'switch');
  b.setAttribute('aria-label', titulo);
  b.innerHTML = '<span></span>';
  ligarChave(b, ligado);
  b.addEventListener('click', async () => {
    b.disabled = true;
    try { await aoMudar(!b.classList.contains('on')); }
    catch (e) { avisarErro(e.message); }
    b.disabled = false;
  });
  linha.append(info, b);
  return linha;
}
function linhaSimples(titulo, detalhe, botoes) {
  const linha = document.createElement('div');
  linha.className = 'linha';
  const info = document.createElement('div');
  info.className = 'info';
  const strong = document.createElement('strong');
  strong.textContent = titulo;
  const small = document.createElement('small');
  small.textContent = detalhe || '';
  info.append(strong, small);
  const acoes = document.createElement('div');
  acoes.className = 'acoes';
  for (const bt of botoes) acoes.appendChild(bt);
  linha.append(info, acoes);
  return linha;
}
function botao(texto, classe, aoClicar) {
  const b = document.createElement('button');
  b.textContent = texto;
  if (classe) b.className = classe;
  b.addEventListener('click', aoClicar);
  return b;
}
function vazio(alvo, texto) { alvo.innerHTML = '<p class="vazio"></p>'; alvo.firstChild.textContent = texto; }
function nums(n) { return Number(n || 0).toLocaleString('pt-BR'); }
function quando(ts) {
  if (!ts) return 'nunca';
  const d = new Date(ts);
  return isNaN(d.getTime()) ? 'nunca' : d.toLocaleString('pt-BR');
}
function avisarErro(msg) {
  const el = $('aviso');
  el.className = 'banner aviso';
  el.style.display = '';
  el.innerHTML = '<strong>Atenção</strong>';
  el.appendChild(document.createTextNode(String(msg || 'Erro desconhecido.')));
}
function limparAviso() { $('aviso').style.display = 'none'; }

// ---- Navegacao por abas
let paginaAtual = 'visao';
function mostrarPagina(id) {
  if (!TITULOS[id]) return;
  paginaAtual = id;
  for (const b of $('nav').querySelectorAll('button')) b.classList.toggle('ativo', b.dataset.pagina === id);
  for (const s of document.querySelectorAll('section.pagina')) s.classList.toggle('visivel', s.dataset.pagina === id);
  $('titulo').textContent = TITULOS[id][0];
  $('subtitulo').textContent = TITULOS[id][1];
  if (location.hash !== '#' + id) history.replaceState(null, '', '#' + id);
}
$('nav').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-pagina]');
  if (b) mostrarPagina(b.dataset.pagina);
});
window.addEventListener('hashchange', () => { if (TITULOS[location.hash.slice(1)]) mostrarPagina(location.hash.slice(1)); });

// ---- Visao geral
async function carregarVisao() {
  const [e, est] = await Promise.all([falar('estado'), falar('estatisticas')]);
  ligarChave($('ativo'), e.ativo);
  $('ponto-estado').style.background = e.ativo ? 'var(--verde)' : 'var(--vermelho)';
  $('rodape-estado').textContent = e.ativo ? 'Escudo ativo' : 'Escudo pausado';
  $('kpi-status').textContent = e.ativo ? 'Ativo' : 'Pausado';
  $('kpi-status-det').textContent = e.auto ? (e.auto.ativo ? `Listas auto · ${e.auto.perfil}` : 'Listas automáticas off') : '—';
  $('kpi-regras').textContent = nums(est.regrasAtivas || e.regras);
  $('kpi-fontes').textContent = `${est.fontes ? est.fontes.length : e.fontes || 0} fontes de filtros`;
  $('kpi-bloqueios').textContent = nums(est.totalBloqueios || e.totalBloqueios);
  $('kpi-popups').textContent = nums((est.popupsBloqueados || 0) + (est.popupsPermitidos || 0));
  $('kpi-popups-det').textContent = `${nums(est.popupsBloqueados)} bloqueados · ${nums(est.popupsPermitidos)} permitidos`;
  $('visao-detalhe').textContent = e.ativo
    ? `${nums(est.regrasAtivas || e.regras)} regras ativas, ${nums(e.sitesDesativados.length)} exceções de site.`
    : 'Bloqueio pausado; suas regras continuam salvas.';
  if (e.auto) {
    ligarChave($('visao-auto-chave'), e.auto.ativo);
    $('nav-auto').textContent = e.auto.listas.filter((l) => l.ok).length + '/' + e.auto.listas.length;
  }
  if (e.popup) $('nav-popups').textContent = e.popup.modo === 'strict' ? 'strict' : e.popup.modo === 'auto' ? 'auto' : 'off';
  renderizarEventos(est.eventos || []);
  $('diagnostico').innerHTML = [
    `<div class="linha"><div class="info"><strong>Regras ativas</strong><small>Carregadas no motor</small></div><span class="pilula ok">${nums(est.regrasAtivas)}</span></div>`,
    `<div class="linha"><div class="info"><strong>Linhas ignoradas</strong><small>Formato não suportado (redirect, scriptlets, opções avançadas)</small></div><span class="pilula neutro">${nums(est.regrasIgnoradas)}</span></div>`,
    `<div class="linha"><div class="info"><strong>Fontes</strong><small>Arquivos de lista carregados</small></div><span class="pilula neutro">${est.fontes ? est.fontes.length : 0}</span></div>`,
    `<div class="linha"><div class="info"><strong>Listas importadas</strong><small>Adicionadas por você</small></div><span class="pilula neutro">${nums(est.listasImportadas)}</span></div>`,
    `<div class="linha"><div class="info"><strong>Sites sem bloqueio</strong><small>Exceções de rede</small></div><span class="pilula neutro">${nums(est.sitesDesativados)}</span></div>`,
  ].join('');
  if (est.fontes && est.fontes.length) {
    const d = document.createElement('small');
    d.className = 'muted';
    d.style.display = 'block';
    d.style.marginTop = '10px';
    d.textContent = est.fontes.join(' · ');
    $('diagnostico').appendChild(d);
  }
}

function renderizarEventos(eventos) {
  const alvo = $('eventos');
  alvo.innerHTML = '';
  if (!eventos.length) { vazio(alvo, 'Nenhum evento registrado ainda.'); return; }
  const rotulos = {
    bloqueio: ['Bloqueio', 'erro'], 'popup-bloqueado': ['Popup bloqueado', 'aviso'],
    'popup-permitido': ['Popup permitido', 'ok'],
  };
  for (const ev of eventos.slice(0, 60)) {
    const [nome, cor] = rotulos[ev.tipo] || [ev.tipo, 'neutro'];
    const l = document.createElement('div');
    l.className = 'linha';
    const info = document.createElement('div');
    info.className = 'info';
    const strong = document.createElement('strong');
    strong.textContent = nome;
    const sub = document.createElement('small');
    sub.className = 'sel';
    sub.textContent = ev.url || ev.destino || ev.origem || '';
    const tempo = document.createElement('small');
    tempo.textContent = quando(ev.ts);
    info.append(strong, sub, tempo);
    const pil = document.createElement('span');
    pil.className = 'pilula ' + cor;
    pil.textContent = ev.regra ? String(ev.regra).slice(0, 32) : (ev.motivo || '');
    l.append(info, pil);
    alvo.appendChild(l);
  }
}

$('ativo').addEventListener('click', async () => {
  await falar('ativo', { ativo: !$('ativo').classList.contains('on') });
  await recarregarTudo();
});
$('visao-auto-chave').addEventListener('click', async () => {
  await falar('auto.configurar', { ativo: !$('visao-auto-chave').classList.contains('on') });
  await recarregarTudo();
});
$('testar-btn').addEventListener('click', async () => {
  const url = $('testar-url').value.trim();
  if (!url) { $('testar-resultado').textContent = 'Informe uma URL.'; return; }
  try {
    const r = await falar('testarUrl', { url });
    $('testar-resultado').textContent = r.decisao === 'bloquear'
      ? `🚫 BLOQUEADO por: ${r.regra}` : (r.decisao === 'permitir' ? `✅ LIBERADO por exceção: ${r.regra}` : '✅ Não bloqueado pelas regras do Escudo.');
  } catch (e) { $('testar-resultado').textContent = e.message; }
});
$('testar-url').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('testar-btn').click(); });
$('abrir-popup').addEventListener('click', () => {
  if (chrome && chrome.action && chrome.action.openPopup) chrome.action.openPopup();
  else if (chrome && chrome.browserAction && chrome.browserAction.openPopup) chrome.browserAction.openPopup();
  else avisarErro('Clique no ícone do Escudo na barra de extensões para abrir o popup.');
});

// ---- Listas automaticas
let dadosAuto = null;
function renderizarPerfis() {
  const perfilAtual = dadosAuto.perfil;
  const alvo = $('auto-perfis');
  alvo.innerHTML = '';
  for (const [id, p] of Object.entries(dadosAuto.perfis || {})) {
    const b = document.createElement('button');
    b.className = 'modo' + (id === perfilAtual ? ' ativo' : '');
    b.innerHTML = `<strong>${p.nome}</strong><small>${p.descricao}</small>`;
    b.addEventListener('click', async () => {
      await falar('auto.configurar', { perfil: id });
      await carregarAuto();
      await carregarVisao();
    });
    alvo.appendChild(b);
  }
}
function renderizarListasAuto() {
  const termo = ($('auto-busca').value || '').trim().toLowerCase();
  const cat = $('auto-categoria').value;
  const itens = dadosAuto.listas.filter((l) =>
    (!cat || l.categoria === cat) &&
    (!termo || (l.nome + ' ' + l.fonte + ' ' + l.categoria + ' ' + l.id).toLowerCase().includes(termo)));
  $('auto-contagem').textContent = `${itens.length} de ${dadosAuto.listas.length} listas`;
  const alvo = $('auto-listas');
  alvo.innerHTML = '';
  if (!itens.length) { vazio(alvo, 'Nenhuma lista encontrada.'); return; }
  const grupos = new Map();
  for (const l of itens) {
    if (!grupos.has(l.categoria)) grupos.set(l.categoria, []);
    grupos.get(l.categoria).push(l);
  }
  for (const [categoria, lista] of grupos) {
    const h = document.createElement('div');
    h.className = 'grupo-titulo';
    h.textContent = categoria;
    alvo.appendChild(h);
    for (const l of lista) {
      const det = `${l.fonte} · ${nums(l.regras)} regras · ${(l.tamanho / 1024).toFixed(0)} KB · atualizada ${quando(l.atualizadaEm)}`
        + (l.erro ? ` · ⚠ ${l.erro}` : '');
      const linha = chave(l.nome, !dadosAuto.desligadas.includes(l.id), async (ligado) => {
        await falar('auto.listaAtiva', { id: l.id, ativa: ligado });
        await carregarAuto();
        await carregarVisao();
      }, det);
      const acoes = linha.querySelector('.acoes');
      if (l.ok) {
        acoes.prepend(botao('Atualizar', 'secundario', async () => {
          $('auto-estado').textContent = `Atualizando ${l.nome}…`;
          try {
            await falar('auto.atualizar', { ids: [l.id], forcar: true });
            $('auto-estado').textContent = `${l.nome} atualizada.`;
            await carregarAuto(); await carregarVisao();
          } catch (e) { $('auto-estado').textContent = e.message; }
        }));
      }
      if (l.pesada) {
        const pil = document.createElement('span');
        pil.className = 'pilula aviso';
        pil.textContent = 'pesada';
        acoes.prepend(pil);
      }
      alvo.appendChild(linha);
    }
  }
}

async function carregarAuto() {
  const e = await falar('auto.estado');
  // A API devolve "desativadas" (lista de ids desligados); compatibilidade com "ativas".
  dadosAuto = { ...e, desligadas: e.desativadas || (e.listas || []).filter((l) => !l.ativa).map((l) => l.id) };
  ligarChave($('auto-ativo'), e.ativo);
  $('auto-intervalo').value = String(e.intervaloHoras || 6);
  $('auto-ultima').textContent = `Última verificação: ${quando(e.ultimaAtualizacao)} · ${e.listas.filter((l) => l.ok).length} listas em cache`;
  renderizarPerfis();
  renderizarListasAuto();
}

$('auto-ativo').addEventListener('click', async () => {
  await falar('auto.configurar', { ativo: !$('auto-ativo').classList.contains('on') });
  await carregarAuto(); await carregarVisao();
});
$('auto-intervalo').addEventListener('change', async () => {
  await falar('auto.configurar', { intervaloHoras: Number($('auto-intervalo').value) });
  $('auto-estado').textContent = 'Frequência atualizada.';
});
$('auto-busca').addEventListener('input', renderizarListasAuto);
$('auto-categoria').addEventListener('change', renderizarListasAuto);
async function executarAtualizacao(forcar) {
  const b = $('auto-atualizar');
  b.disabled = true;
  $('auto-estado').textContent = 'Baixando e aplicando listas…';
  try {
    const r = await falar('auto.atualizar', { forcar: !!forcar });
    $('auto-estado').textContent = r && r.ignorado
      ? r.motivo
      : `Concluído: ${nums(r.ok)} verificadas, ${nums(r.mudou)} atualizadas` + (r.falhas ? `, ${r.falhas} falharam` : '') + '.';
    await carregarAuto(); await carregarVisao();
  } catch (e) { $('auto-estado').textContent = e.message; }
  finally { b.disabled = false; }
}
$('auto-atualizar').addEventListener('click', () => executarAtualizacao(false));
$('auto-forcar').addEventListener('click', () => executarAtualizacao(true));
$('auto-restaurar').addEventListener('click', async () => {
  await falar('auto.restaurar');
  $('auto-estado').textContent = 'Seleção padrão restaurada.';
  await carregarAuto(); await carregarVisao();
});
$('atualizar-tudo').addEventListener('click', async () => {
  mostrarPagina('auto');
  await executarAtualizacao(false);
});

// ---- Popup Blocker
function renderizarPopups(p) {
  for (const b of $('popup-modos').querySelectorAll('button')) b.classList.toggle('ativo', b.dataset.modo === p.modo);
  const regras = $('popup-regras');
  regras.innerHTML = '';
  const permitidos = p.permitidos || [];
  const bloqueados = p.bloqueados || [];
  if (!permitidos.length && !bloqueados.length) vazio(regras, 'Nenhuma regra de site. Use "Permitir" ou "Bloquear" para lembrar sua decisão.');
  for (const d of permitidos) regras.appendChild(linhaSimples(d, 'Popups permitidos neste site', [
    botao('Remover', 'secundario', async () => { await falar('popup.site', { dominio: d, acao: 'remover' }); carregarPopups(); }),
  ]));
  for (const d of bloqueados) regras.appendChild(linhaSimples(d, 'Popups bloqueados neste site', [
    botao('Remover', 'secundario', async () => { await falar('popup.site', { dominio: d, acao: 'remover' }); carregarPopups(); }),
  ]));
  const hist = $('popup-historico');
  hist.innerHTML = '';
  const evs = p.eventos || [];
  if (!evs.length) vazio(hist, 'Nenhum popup registrado ainda.');
  for (const ev of evs) {
    hist.appendChild(linhaSimples(ev.origem ? new URL(ev.origem).hostname : 'Site',
      `${ev.destino || ''}\n${quando(ev.ts)}`, []));
  }
}
async function carregarPopups() {
  const p = await falar('popup.estado');
  renderizarPopups(p);
}
$('popup-modos').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-modo]');
  if (!b) return;
  await falar('popup.configurar', { modo: b.dataset.modo });
  await carregarPopups(); await carregarVisao();
});
function acaoPopup(acao) {
  const campo = $('popup-dominio');
  const d = campo.value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  if (!d || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(d)) { avisarErro('Informe um domínio válido (ex.: exemplo.com).'); return; }
  falar('popup.site', { dominio: d, acao }).then(() => { campo.value = ''; limparAviso(); carregarPopups(); }, (e) => avisarErro(e.message));
}
$('popup-permitir').addEventListener('click', () => acaoPopup('permitir'));
$('popup-bloquear').addEventListener('click', () => acaoPopup('bloquear'));

// ---- Excecoes por site
function listaDeSites(alvo, sites, rotulo, reativar) {
  alvo.innerHTML = '';
  if (!sites.length) { vazio(alvo, 'Nenhum site.'); return; }
  for (const site of sites) {
    alvo.appendChild(linhaSimples(site, rotulo, [
      botao('Reativar', 'secundario', async () => { await reativar(site); await recarregarTudo(); }),
    ]));
  }
}
function adicionarSite(campo, api, chave) {
  const v = campo.value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  if (!v || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(v)) { avisarErro('Informe um domínio válido (ex.: exemplo.com).'); return; }
  falar(api, { host: v, [chave]: true }).then(() => { campo.value = ''; limparAviso(); recarregarTudo(); }, (e) => avisarErro(e.message));
}
$('site-rede-adicionar').addEventListener('click', () => adicionarSite($('site-rede-novo'), 'site', 'desativado'));
$('site-cosmetico-adicionar').addEventListener('click', () => adicionarSite($('site-cosmetico-novo'), 'cosmetico', 'desativado'));

// ---- Regras criadas pelo seletor
let regrasTexto = [];
let novaRegraSeq = 0;
function ehRegraPessoal(linha) { const t = linha.trim(); return t.includes('##') && !t.startsWith('!'); }
function validarRegraPessoal(texto) {
  if (!texto) return 'Digite a regra.';
  const i = texto.indexOf('##');
  if (i < 1) return 'Use o formato site##seletor (ex.: exemplo.com##.anuncio).';
  const sel = texto.slice(i + 2).trim();
  if (!sel) return 'Informe o seletor depois de ##.';
  if (/[{}<>]/.test(sel)) return 'O seletor não pode conter { } < >.';
  try { document.createDocumentFragment().querySelector(sel); } catch { return 'Seletor CSS inválido.'; }
  return '';
}
function linhaRegra(id, texto) {
  const l = document.createElement('div');
  l.className = 'linha regra';
  l.dataset.regra = id;
  const campo = document.createElement('input');
  campo.type = 'text'; campo.value = texto; campo.spellcheck = false; campo.className = 'campo-regra';
  const remover = botao('Remover', 'secundario', () => l.remove());
  l.append(campo, remover);
  return l;
}
function renderizarRegrasPessoais() {
  const alvo = $('regras-pessoais');
  alvo.innerHTML = '';
  const regras = regrasTexto.map((l, i) => ({ i, l })).filter((x) => ehRegraPessoal(x.l));
  if (!regras.length) { vazio(alvo, 'Nenhuma regra criada ainda. Use "Selecionar elemento para ocultar" no popup ou adicione uma abaixo.'); return; }
  for (const x of regras) alvo.appendChild(linhaRegra(String(x.i), x.l.trim()));
}
async function carregarRegrasPessoais() {
  const r = await falar('personalizadas.ler');
  regrasTexto = String(r.texto || '').split(/\r?\n/);
  $('personalizadas').value = regrasTexto.join('\n');
  renderizarRegrasPessoais();
}
$('regra-adicionar').addEventListener('click', () => {
  const campo = $('regra-nova');
  const texto = campo.value.trim();
  const erro = validarRegraPessoal(texto);
  if (erro) { $('regras-estado').textContent = erro; return; }
  $('regras-pessoais').querySelector('.vazio')?.remove();
  $('regras-pessoais').appendChild(linhaRegra('nova-' + (++novaRegraSeq), texto));
  campo.value = '';
  $('regras-estado').textContent = 'Regra adicionada. Clique em "Salvar e aplicar".';
});
$('regra-nova').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('regra-adicionar').click(); });
$('regra-salvar').addEventListener('click', async () => {
  const linhas = [...$('regras-pessoais').querySelectorAll('.regra')].map((el) => ({
    id: el.dataset.regra, texto: el.querySelector('input').value.trim(),
  }));
  for (const x of linhas) {
    const erro = validarRegraPessoal(x.texto);
    if (erro) { $('regras-estado').textContent = erro; return; }
  }
  const editadas = new Map(linhas.filter((x) => !x.id.startsWith('nova-')).map((x) => [Number(x.id), x.texto]));
  const novas = linhas.filter((x) => x.id.startsWith('nova-')).map((x) => x.texto);
  const saida = [];
  regrasTexto.forEach((l, i) => {
    if (!ehRegraPessoal(l)) { saida.push(l); return; }
    if (editadas.has(i)) saida.push(editadas.get(i));
  });
  saida.push(...novas);
  await salvarPersonalizadas(saida.join('\n').replace(/\s+$/, '') + '\n');
  $('regras-estado').textContent = 'Regras salvas e aplicadas. Recarregue as páginas para ver a ocultação.';
});
async function salvarPersonalizadas(texto) {
  const r = await falar('personalizadas.salvar', { texto });
  $('estado-personalizadas').textContent = `Aplicado. ${nums(r.regras)} regra(s) ativas.` + (r.ignoradas ? ` ${nums(r.ignoradas)} ignorada(s).` : '');
  await carregarRegrasPessoais();
  await carregarVisao();
}
$('salvar').addEventListener('click', async () => {
  $('salvar').disabled = true;
  $('estado-personalizadas').textContent = 'Aplicando…';
  try { await salvarPersonalizadas($('personalizadas').value); }
  catch (e) { $('estado-personalizadas').textContent = e.message; }
  finally { $('salvar').disabled = false; }
});

// ---- Listas importadas
function renderizarListas(listas) {
  const alvo = $('lista-itens');
  alvo.innerHTML = '';
  if (!listas.length) { vazio(alvo, 'Nenhuma lista importada.'); return; }
  for (const l of listas) {
    alvo.appendChild(linhaSimples(l.nome, `${nums(l.total)} domínios`, [
      botao('Remover', 'secundario', async () => {
        await falar('listas.remover', { id: l.id });
        await recarregarTudo();
      }),
    ]));
  }
}
async function importarTexto(nome, texto) {
  const r = await falar('listas.importar', { nome: nome || 'Lista', texto });
  $('lista-estado').textContent = `Importado: ${nums(r.total)} domínios.` + (r.aplicadas !== undefined && r.aplicadas < r.disponiveis
    ? ` Aplicados ${nums(r.aplicadas)} de ${nums(r.disponiveis)} (limite do navegador).` : '');
  await recarregarTudo();
}
$('lista-arquivo').addEventListener('change', async (ev) => {
  const arquivos = [...(ev.target.files || [])];
  ev.target.value = '';
  for (let i = 0; i < arquivos.length; i++) {
    const arq = arquivos[i];
    $('lista-estado').textContent = `Importando ${i + 1} de ${arquivos.length}…`;
    try {
      const nome = arquivos.length > 1 || !$('lista-nome').value ? arq.name.replace(/\.txt$/i, '') : $('lista-nome').value;
      await importarTexto(nome, await arq.text());
    } catch (e) { $('lista-estado').textContent = `${arq.name}: ${e.message}`; }
  }
  $('lista-nome').value = '';
});
$('lista-buscar').addEventListener('click', async () => {
  const linhas = $('lista-urls').value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!linhas.length) { $('lista-estado').textContent = 'Cole pelo menos um endereço.'; return; }
  const invalidos = linhas.filter((l) => !/^https?:\/\//i.test(l));
  if (invalidos.length) { $('lista-estado').textContent = 'Endereço inválido: ' + invalidos[0]; return; }
  let ok = 0; const falhas = [];
  for (let i = 0; i < linhas.length; i++) {
    const url = linhas[i];
    $('lista-estado').textContent = `Baixando ${i + 1} de ${linhas.length}…`;
    try {
      if (ESCUDO.autonomo) await falar('listas.baixar', { url });
      else {
        const resp = await fetch(url);
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        const nome = decodeURIComponent(url.split('/').pop() || 'Lista').replace(/\.txt$/i, '') || 'Lista';
        await importarTexto(nome, await resp.text());
      }
      ok++;
    } catch (e) { falhas.push(url + ' (' + e.message + ')'); }
  }
  $('lista-urls').value = falhas.join('\n');
  $('lista-estado').textContent = `Importados ${ok} de ${linhas.length}.` + (falhas.length ? ` Falharam: ${falhas.length}` : '');
  await recarregarTudo();
});
$('lista-exportar').addEventListener('click', async () => {
  const r = await falar('listas.exportar');
  if (!r.listas) { $('lista-estado').textContent = 'Não há listas para exportar.'; return; }
  baixarArquivo(r.texto, 'listas-de-bloqueio.txt', 'text/plain;charset=utf-8');
  $('lista-estado').textContent = `Exportado: ${r.listas} lista(s).`;
});
function baixarArquivo(texto, nome, tipo) {
  const url = URL.createObjectURL(new Blob([texto], { type: tipo }));
  const a = document.createElement('a');
  a.href = url; a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// ---- Regras padrao
let cosmeticoPadrao = [];
function linhaPadrao(titulo, detalhe, ligado, aoMudar, eCodigo) {
  return chave(titulo, ligado, async () => { await aoMudar(); await carregarPadrao(false); }, detalhe, eCodigo);
}
function renderizarCosmeticoPadrao() {
  const alvo = $('padrao-cosmetico');
  const termo = ($('padrao-busca').value || '').trim().toLowerCase();
  const itens = cosmeticoPadrao.filter((x) => !termo || x.sel.toLowerCase().includes(termo));
  alvo.innerHTML = '';
  if (!itens.length) { vazio(alvo, 'Nenhum seletor encontrado.'); return; }
  for (const x of itens) alvo.appendChild(linhaPadrao(x.sel, x.ativa ? 'Ligada' : 'Desligada', x.ativa,
    (liga) => falar('padrao.regraAtiva', { linha: x.linha, ativa: liga }), true));
}
async function carregarPadrao(mostrarEstado = true) {
  if (!ESCUDO.autonomo) {
    $('padrao-listas').innerHTML = '<p class="vazio">Disponível no Contas Web. No Chrome/Edge, as regras padrão vêm do pacote da extensão.</p>';
    vazio($('padrao-cosmetico'), '');
    return;
  }
  const listas = await falar('padrao.listas');
  const alvo = $('padrao-listas');
  alvo.innerHTML = '';
  for (const l of listas) alvo.appendChild(linhaPadrao(l.arquivo.replace(/\.txt$/i, ''),
    `${nums(l.regras)} regras`, l.ativa,
    (liga) => falar('padrao.listaAtiva', { arquivo: l.arquivo, ativa: liga })));
  cosmeticoPadrao = await falar('padrao.cosmetico');
  renderizarCosmeticoPadrao();
  if (mostrarEstado) $('padrao-estado').textContent = '';
}
$('padrao-busca').addEventListener('input', renderizarCosmeticoPadrao);
$('padrao-restaurar').addEventListener('click', async () => {
  await falar('padrao.restaurar');
  $('padrao-estado').textContent = 'Regras padrão restauradas.';
  await carregarPadrao(false); await recarregarTudo();
});

// ---- Backup
$('backup-exportar').addEventListener('click', async () => {
  try {
    const r = await falar('configuracao.exportar');
    baixarArquivo(r.json || r.texto, 'escudo-configuracao.json', 'application/json;charset=utf-8');
    $('backup-estado').textContent = 'Configuração exportada.';
  } catch (e) { $('backup-estado').textContent = 'Não consegui exportar: ' + e.message; }
});
$('backup-importar').addEventListener('click', () => $('backup-arquivo').click());
$('backup-arquivo').addEventListener('change', async (ev) => {
  const arq = (ev.target.files || [])[0];
  ev.target.value = '';
  if (!arq) return;
  try {
    await falar('configuracao.importar', { json: await arq.text() });
    $('backup-estado').textContent = 'Configuração importada e aplicada.';
    await recarregarTudo();
  } catch (e) { $('backup-estado').textContent = 'Não consegui importar: ' + e.message; }
});

async function recarregarTudo() {
  try {
    limparAviso();
    const e = await falar('estado');
    await Promise.all([carregarVisao(), carregarAuto(), carregarPopups(), carregarRegrasPessoais(), carregarPadrao(), falar('estatisticas')]);
    listaDeSites($('lista-rede'), e.sitesDesativados, 'Bloqueio de anúncios desativado',
      (site) => falar('site', { host: site, desativado: false }));
    listaDeSites($('lista-cosmetico'), e.sitesSemCosmetico, 'Ocultação de elementos desativada',
      (site) => falar('cosmetico', { host: site, desativado: false }));
    renderizarListas(e.listas || []);
  } catch (err) { avisarErro(err.message); }
}

mostrarPagina(TITULOS[location.hash.slice(1)] ? location.hash.slice(1) : 'visao');
recarregarTudo();
