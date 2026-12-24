// Anti pop-under (mundo principal da pagina): impede window.open e links target="_blank"
// que levam a redirecionadores de anuncio (ex.: /rdl/, parametros fadl/pbc/pbi/pb+var).
(function () {
  const SINAIS = [
    /\/rdl\//i,
    /[?&](fadl|pbc|pbi)=/i,
    /[?&]pb=[^&]*[?&][^]*[?&]var=/i,
    /crawlingdeductdevice\./i,
  ];
  function suspeito(url) {
    if (!url) return false;
    let texto = String(url);
    try { texto = new URL(texto, location.href).href; } catch { return false; }
    return SINAIS.some((re) => re.test(texto));
  }
  const abrirOriginal = window.open;
  window.open = function (url) {
    if (suspeito(url)) return null; // a aba nem chega a abrir
    return abrirOriginal.apply(this, arguments);
  };
  // Links que abrem em nova aba: cancela o clique antes do navegador abrir a aba.
  document.addEventListener('click', (ev) => {
    const a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
    if (!a || a.target !== '_blank') return;
    if (suspeito(a.getAttribute('href'))) {
      ev.preventDefault();
      ev.stopPropagation();
    }
  }, true);
  // Formularios/botoes que abrem nova aba com target="_blank" via JavaScript
  // ficam cobertos pelo window.open acima.
})();
