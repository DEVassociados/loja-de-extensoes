// Popup: interruptor geral, controles do site atual e Popup Blocker.
const $ = (id) => document.getElementById(id);

const falar = ESCUDO.falar;

function hostDe(url) {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? u.hostname.toLowerCase().replace(/^www\./, '') : '';
  } catch { return ''; }
}

function marcar(chave, ligado, bloqueada) {
  chave.classList.toggle('on', !!ligado);
  chave.setAttribute('aria-checked', String(!!ligado));
  chave.disabled = !!bloqueada;
}

const MODOS = {
  strict: 'Avisa antes de abrir cada popup',
  auto: 'Bloqueia redirecionadores de anúncio',
  desligado: 'Não interfere nos popups',
};

// Procura a aba que o usuario esta vendo: a ativa da janela atual, depois a da janela focada.
async function abaDoSite() {
  const consultas = [
    { active: true, currentWindow: true },
    { active: true, lastFocusedWindow: true },
  ];
  if (chrome.tabs && typeof chrome.tabs.query === 'function') {
    for (const q of consultas) {
      try {
        const abas = (await chrome.tabs.query(q)) || [];
        const aba = abas.find((t) => hostDe(t.url || ''));
        if (aba) return aba;
      } catch { /* sem resposta */ }
    }
  }
  return null;
}

let atual = null;

// Navegadores sem declarativeNetRequest (ex.: Electron) nao conseguem bloquear anuncios.
function navegadorSuportado() {
  if (ESCUDO.autonomo) return true;
  return !!(chrome.declarativeNetRequest && typeof chrome.declarativeNetRequest.getDynamicRules === 'function')
    && !/Electron/i.test(navigator.userAgent);
}

function fmt(n) {
  return Number(n || 0).toLocaleString('pt-BR');
}

function marcarModo(modo, bloqueado) {
  document.querySelectorAll('#popup-modo button').forEach((b) => {
    const sel = b.dataset.modo === modo;
    b.classList.toggle('on', sel);
    b.setAttribute('aria-checked', String(sel));
    b.disabled = !!bloqueado;
  });
  $('popup-modo-label').textContent = MODOS[modo] || '';
}

async function atualizar() {
  if (!navegadorSuportado()) {
    $('status-escudo').textContent = 'Navegador sem suporte';
    $('situacao').textContent = 'Este navegador não permite bloqueio por extensão. Use Chrome, Edge ou Brave.';
    marcar($('ativo'), false, true);
    marcar($('rede'), false, true);
    marcar($('cosmetico'), false, true);
    return;
  }
  try {
    const s = await falar('estado');
    marcar($('ativo'), s.ativo, false);
    $('status-escudo').textContent = s.ativo ? 'Ativo' : 'Desligado';
    $('mini-regras').textContent = fmt(s.regras);
    if (s.popup) {
      $('mini-popups').textContent = fmt(s.popup.bloqueadosTotal);
      marcarModo(s.popup.modo, !s.ativo);
    }
    const aba = await abaDoSite();
    const host = aba ? hostDe(aba.url || '') : '';
    $('host').textContent = host || 'nenhum site nesta aba';
    if (!host) {
      atual = null;
      $('mini-paginas').textContent = '–';
      marcar($('rede'), false, true);
      marcar($('cosmetico'), false, true);
      $('situacao').textContent = s.ativo
        ? 'Abra um site (ex.: youtube.com) para controlar os bloqueios dele.'
        : 'Escudo desligado.';
      return;
    }
    const p = await falar('pagina', { host, tabId: aba.id });
    atual = { host, tabId: aba.id, desativado: p.desativado, cosmetico: p.cosmetico };
    $('mini-paginas').textContent = fmt(p.bloqueios);
    marcar($('rede'), !p.desativado && s.ativo, !s.ativo);
    marcar($('cosmetico'), !p.cosmetico && s.ativo, !s.ativo);
    $('picker').disabled = !s.ativo;
    if (!s.ativo) $('situacao').textContent = 'Escudo desligado.';
    else if (p.desativado) $('situacao').textContent = 'Bloqueio desativado neste site.';
    else $('situacao').textContent = `${fmt(p.bloqueios)} ${p.bloqueios === 1 ? 'bloqueio' : 'bloqueios'} nesta página`;
  } catch (e) {
    $('situacao').textContent = 'Erro: ' + e.message;
    marcar($('rede'), false, true);
    marcar($('cosmetico'), false, true);
  }
}

async function alternar(campo) {
  try {
    if (campo === 'ativo') {
      const ligado = $('ativo').classList.contains('on');
      await falar('ativo', { ativo: !ligado });
    } else if (!atual) {
      return;
    } else if (campo === 'rede') {
      await falar('site', { host: atual.host, desativado: !atual.desativado });
    } else {
      await falar('cosmetico', { host: atual.host, desativado: !atual.cosmetico });
      $('situacao').textContent = 'Recarregue a página para aplicar a ocultação.';
    }
  } catch (e) {
    $('situacao').textContent = e.message;
  }
  atualizar();
}

// Abre as configuracoes numa secao especifica (ex.: "regras" para as regras de ocultacao).
async function abrirConfig(secao) {
  const hash = secao ? '#' + secao : '';
  if (chrome.tabs && chrome.tabs.create) {
    chrome.tabs.create({ url: chrome.runtime.getURL('options.html' + hash) });
  } else {
    chrome.runtime.openOptionsPage();
  }
}

$('ativo').addEventListener('click', () => alternar('ativo'));
$('rede').addEventListener('click', () => alternar('rede'));
$('cosmetico').addEventListener('click', () => alternar('cosmetico'));
$('picker').addEventListener('click', async () => {
  if (!atual) { $('situacao').textContent = 'Abra um site para selecionar um elemento.'; return; }
  try {
    await falar('picker', { tabId: atual.tabId });
    window.close();
  } catch (e) {
    $('situacao').textContent = e.message;
  }
});
$('editar').addEventListener('click', () => abrirConfig('regras'));
document.querySelectorAll('#popup-modo button').forEach((b) => {
  b.addEventListener('click', async () => {
    try {
      await falar('popup.configurar', { modo: b.dataset.modo });
      await atualizar();
    } catch (e) { $('situacao').textContent = e.message; }
  });
});
$('abrir-config').addEventListener('click', (ev) => {
  ev.preventDefault();
  abrirConfig('');
});
window.addEventListener('cw-extensao-atualizada', () => { atualizar(); });
atualizar();
