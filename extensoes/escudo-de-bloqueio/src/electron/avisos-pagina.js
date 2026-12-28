// Aviso do Popup Blocker (strict) injetado DENTRO da pagina que tentou abrir o popup.
// Roda no mundo isolado do Electron (contextIsolation): o site nao acessa estas funcoes
// e o aviso fica num shadow DOM fechado, invisivel para scripts da pagina.
// Recebe a lista de avisos da main ('cw-escudo-avisos') e devolve a decisao
// ('cw-escudo-aviso-decidir'). A main valida a pagina de origem e o id do aviso.
const { ipcRenderer } = require('electron');

const ID_HOST = 'cw-escudo-popups';
const CSS = [
  '.pilha{position:fixed;top:12px;right:12px;z-index:2147483647;width:360px;max-height:calc(100vh - 24px);overflow-y:auto;display:flex;flex-direction:column;gap:8px;pointer-events:none;font:13px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;color:#f5f5fa;box-sizing:border-box}',
  '.card{pointer-events:auto;box-sizing:border-box;background:#14141a;border:1px solid #32323f;border-radius:12px;padding:11px 13px;box-shadow:0 10px 30px rgba(0,0,0,.45)}',
  '.topo{display:flex;align-items:center;gap:9px;margin-bottom:4px}',
  '.logo{width:28px;height:28px;flex:0 0 28px;border-radius:9px;display:grid;place-items:center;font-size:14px;background:radial-gradient(circle at 32% 28%,#ffc08d,#ff7139 72%)}',
  '.titulo{flex:1;min-width:0;font-weight:700;font-size:13.5px}',
  '.contador{background:#ff7139;color:#14141a;font-weight:800;font-size:11.5px;border-radius:999px;padding:1px 8px;white-space:nowrap}',
  '.fechar{background:none;border:0;color:#a6a6b8;font-size:17px;line-height:1;cursor:pointer;padding:0 3px}',
  '.fechar:hover{color:#fff;background:none}',
  '.motivo{color:#ff9a6a;font-size:12px;font-weight:600;margin:4px 0 0}',
  '.rot{color:#a6a6b8;font-size:10.5px;text-transform:uppercase;letter-spacing:.5px;margin-top:8px}',
  '.caixa{background:#1b1b23;border:1px solid #32323f;border-radius:8px;padding:6px 8px;font:11px Consolas,monospace;word-break:break-all;max-height:44px;overflow:auto;margin-top:3px}',
  '.botoes{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:10px}',
  '.sec{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:6px}',
  'button{font:inherit;cursor:pointer;border-radius:8px;padding:7px 8px;border:1px solid #32323f;background:#282833;color:#f5f5fa;font-size:12px}',
  'button:hover{background:#363643}',
  'button.permitir{background:#3fb950;border-color:#3fb950;color:#0d1a10;font-weight:700}',
  'button.permitir:hover{background:#56d466}',
  'button.bloquear{background:#f85149;border-color:#f85149;color:#fff;font-weight:700}',
  'button.bloquear:hover{background:#ff6b63}',
  '.sec button{font-size:11px;padding:6px 7px}'
].join('');

let hospedeiro = null;
let raiz = null;

function garantirRaiz() {
  if (hospedeiro && hospedeiro.isConnected && raiz) return raiz;
  const alvo = document.body || document.documentElement;
  if (!alvo) return null;
  hospedeiro = document.createElement('div');
  hospedeiro.id = ID_HOST;
  raiz = hospedeiro.attachShadow({ mode: 'closed' });
  try {
    const folha = new CSSStyleSheet();
    folha.replaceSync(CSS);
    raiz.adoptedStyleSheets = [folha];
  } catch {}
  alvo.appendChild(hospedeiro);
  return raiz;
}

function el(tag, cls, texto) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (texto !== undefined) e.textContent = texto;
  return e;
}

function decidir(acao, id, lembrar) {
  ipcRenderer.send('cw-escudo-aviso-decidir', { id, acao, lembrar: !!lembrar });
}

function renderizar(itens) {
  if (!itens.length) {
    if (hospedeiro) hospedeiro.remove();
    hospedeiro = null;
    raiz = null;
    return;
  }
  const r = garantirRaiz();
  if (!r) return;
  while (r.firstChild) r.removeChild(r.firstChild);

  const pilha = el('div', 'pilha');
  r.appendChild(pilha);

  for (const it of itens) {
    const card = el('div', 'card');

    const topo = el('div', 'topo');
    topo.appendChild(el('span', 'logo', '\u{1F6E1}'));
    topo.appendChild(el('div', 'titulo', 'O Escudo bloqueou um popup'));
    if (it.contador > 1) {
      const c = el('span', 'contador', '\u00D7' + it.contador);
      c.title = 'Este link tentou abrir ' + it.contador + ' vezes';
      topo.appendChild(c);
    }
    const x = el('button', 'fechar', '\u2715');
    x.title = 'Fechar (ignorar por enquanto)';
    x.onclick = () => decidir('fechar', it.id);
    topo.appendChild(x);
    card.appendChild(topo);

    card.appendChild(el('div', 'motivo', it.motivo || 'Um site tentou abrir uma nova página'));
    card.appendChild(el('div', 'rot', 'Site de origem'));
    card.appendChild(el('div', 'caixa', it.origem || '(origem desconhecida)'));
    card.appendChild(el('div', 'rot', 'Endereço do popup'));
    card.appendChild(el('div', 'caixa', it.destino || ''));

    const botoes = el('div', 'botoes');
    const b1 = el('button', 'permitir', '\u2713 Permitir uma vez');
    b1.onclick = () => decidir('permitir', it.id, false);
    const b2 = el('button', 'bloquear', '\u2715 Bloquear uma vez');
    b2.onclick = () => decidir('bloquear', it.id, false);
    botoes.appendChild(b1);
    botoes.appendChild(b2);
    card.appendChild(botoes);

    const sec = el('div', 'sec');
    const s1 = el('button', '', 'Permitir sempre este site');
    s1.onclick = () => decidir('permitir', it.id, true);
    const s2 = el('button', '', 'Bloquear sempre este site');
    s2.onclick = () => decidir('bloquear', it.id, true);
    sec.appendChild(s1);
    sec.appendChild(s2);
    card.appendChild(sec);

    pilha.appendChild(card);
  }
}

ipcRenderer.on('cw-escudo-avisos', (_e, p) => {
  renderizar((p && Array.isArray(p.itens)) ? p.itens : []);
});
