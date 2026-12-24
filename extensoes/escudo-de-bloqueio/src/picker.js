// Seletor de elementos: destaca o elemento sob o mouse. O clique devolve um seletor CSS
// (ou null, se cancelar com Esc). Roda na pagina; o resultado e salvo como regra do site.
window.__escudoPicker = function () {
  return new Promise((resolve) => {
    if (window.__escudoPickerAtivo) { resolve(null); return; }
    window.__escudoPickerAtivo = true;
    const destaque = document.createElement('div');
    destaque.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483647;border:2px solid #ff7a1a;background:rgba(255,122,26,.18);box-sizing:border-box;';
    const aviso = document.createElement('div');
    aviso.textContent = 'Clique no elemento para ocultar. Esc cancela.';
    aviso.style.cssText = 'position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#1d1d22;color:#fff;padding:6px 12px;border-radius:8px;font:13px sans-serif;';
    document.documentElement.append(destaque, aviso);
    document.documentElement.style.cursor = 'crosshair';
    let alvo = null;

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
          const irmaos = [...atual.parentElement.children].indexOf(atual) + 1;
          parte += `:nth-child(${irmaos})`;
        }
        partes.unshift(parte);
        const s = partes.join(' > ');
        if (document.querySelectorAll(s).length <= 3 && document.querySelector(s) === el) return s;
      }
      const completo = partes.join(' > ');
      return completo && document.querySelector(completo) === el ? completo : null;
    }

    const mover = (ev) => {
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      if (!el || el === destaque || el === aviso) return;
      alvo = el;
      const r = el.getBoundingClientRect();
      Object.assign(destaque.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    };
    const limpar = () => {
      document.removeEventListener('mousemove', mover, true);
      document.removeEventListener('click', clicar, true);
      document.removeEventListener('keydown', tecla, true);
      destaque.remove(); aviso.remove();
      document.documentElement.style.cursor = '';
      window.__escudoPickerAtivo = false;
    };
    const clicar = (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      const sel = seletorDe(alvo);
      const valido = sel && !/[{}<>]/.test(sel) ? sel : null;
      limpar();
      // Oculta na hora (como um conta-gotas); a regra fica salva para as proximas visitas.
      if (valido) {
        const estilo = document.createElement('style');
        estilo.textContent = valido + '{display:none!important}';
        (document.head || document.documentElement).appendChild(estilo);
      }
      resolve(valido);
    };
    const tecla = (ev) => { if (ev.key === 'Escape') { limpar(); resolve(null); } };
    document.addEventListener('mousemove', mover, true);
    document.addEventListener('click', clicar, true);
    document.addEventListener('keydown', tecla, true);
  });
};
