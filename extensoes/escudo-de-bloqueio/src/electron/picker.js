// Seletor de elementos do Escudo.
// Passe o mouse para destacar um elemento e clique nele para marca-lo. Depois do clique,
// aparecem os botoes "Ocultar" e "Cancelar". Clicar em outro elemento troca a escolha.
// Esc cancela a qualquer momento. Devolve o seletor CSS escolhido, ou null se cancelou.
window.__escudoPicker = function () {
  return new Promise((resolve) => {
    if (window.__escudoPickerAtivo) { resolve(null); return; }
    window.__escudoPickerAtivo = true;

    let alvo = null;       // elemento sob o mouse
    let escolhido = null;  // elemento marcado com o clique (congelado)

    const destaque = document.createElement('div');
    destaque.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483647;border:2px solid #ff7a1a;background:rgba(255,122,26,.18);box-sizing:border-box;display:none;';

    const aviso = document.createElement('div');
    aviso.textContent = 'Passe o mouse e clique no elemento. Esc cancela.';
    aviso.style.cssText = 'position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#1d1d22;color:#fff;padding:6px 12px;border-radius:8px;font:13px sans-serif;';

    const barra = document.createElement('div');
    barra.style.cssText = 'position:fixed;bottom:16px;left:50%;transform:translateX(-50%);z-index:2147483647;display:none;align-items:center;gap:8px;background:#1d1d22;color:#fff;padding:8px 10px;border-radius:10px;font:13px sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.35);';
    const legenda = document.createElement('span');
    legenda.textContent = 'Ocultar este elemento?';
    const botao = (rotulo, fundo, borda) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = rotulo;
      b.style.cssText = `cursor:pointer;border-radius:7px;padding:6px 12px;font:13px sans-serif;color:#fff;background:${fundo};border:1px solid ${borda};`;
      return b;
    };
    const btnCancelar = botao('Cancelar', 'transparent', '#555');
    const btnOcultar = botao('Ocultar', '#ff7a1a', '#ff7a1a');
    barra.append(legenda, btnCancelar, btnOcultar);

    document.documentElement.append(destaque, aviso, barra);
    document.documentElement.style.cursor = 'crosshair';

    function seletorDe(el) {
      if (!el || el === document.documentElement || el === document.body) return null;
      const partes = [];
      let atual = el;
      for (let nivel = 0; atual && atual !== document.documentElement && nivel < 5; nivel++, atual = atual.parentElement) {
        let parte = atual.tagName.toLowerCase();
        if (atual.id && !/^\d/.test(atual.id)) {
          parte = '#' + CSS.escape(atual.id);
          partes.unshift(parte);
          const s = partes.join(' > ');
          if (document.querySelectorAll(s).length <= 3 && document.querySelector(s) === el) return s;
          continue;
        }
        const classes = [...atual.classList].filter((c) => /^[a-zA-Z_-][\w-]*$/.test(c)).slice(0, 2);
        if (classes.length) parte += '.' + classes.map((c) => CSS.escape(c)).join('.');
        if (atual.parentElement) {
          const irmao = [...atual.parentElement.children].indexOf(atual) + 1;
          parte += `:nth-child(${irmao})`;
        }
        partes.unshift(parte);
        const s = partes.join(' > ');
        if (document.querySelectorAll(s).length <= 3 && document.querySelector(s) === el) return s;
      }
      const completo = partes.join(' > ');
      return completo && document.querySelector(completo) === el ? completo : null;
    }

    const eDaInterface = (el) => !el || el === destaque || el === aviso || el === barra || barra.contains(el);

    function destacar(el) {
      const r = el.getBoundingClientRect();
      Object.assign(destaque.style, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    }

    const mover = (ev) => {
      if (escolhido) return;
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      if (eDaInterface(el)) return;
      alvo = el;
      destacar(el);
    };

    const clicar = (ev) => {
      if (barra.contains(ev.target)) return;   // os botoes tratam o proprio clique
      ev.preventDefault();
      ev.stopPropagation();
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      if (eDaInterface(el)) return;
      escolhido = el;
      alvo = el;
      destacar(el);
      barra.style.display = 'flex';
      aviso.textContent = 'Elemento marcado. Confirme abaixo ou clique em outro elemento. Esc cancela.';
    };

    function limpar() {
      document.removeEventListener('mousemove', mover, true);
      document.removeEventListener('click', clicar, true);
      document.removeEventListener('keydown', tecla, true);
      destaque.remove(); aviso.remove(); barra.remove();
      document.documentElement.style.cursor = '';
      window.__escudoPickerAtivo = false;
    }

    function cancelar() {
      limpar();
      resolve(null);
    }

    function ocultar() {
      const sel = seletorDe(escolhido);
      const valido = sel && !/[{}<>]/.test(sel) ? sel : null;
      if (!valido) {
        aviso.textContent = 'Não foi possível criar uma regra para este elemento. Escolha outro.';
        return;
      }
      limpar();
      // Oculta na hora; a regra fica salva para as proximas visitas.
      const estilo = document.createElement('style');
      estilo.textContent = valido + '{display:none!important}';
      (document.head || document.documentElement).appendChild(estilo);
      resolve(valido);
    }

    const tecla = (ev) => {
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); cancelar(); }
    };

    btnCancelar.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); cancelar(); });
    btnOcultar.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); ocultar(); });

    document.addEventListener('mousemove', mover, true);
    document.addEventListener('click', clicar, true);
    document.addEventListener('keydown', tecla, true);
  });
};
