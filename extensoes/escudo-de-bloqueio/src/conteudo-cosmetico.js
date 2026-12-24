// Oculta anuncios visiveis na pagina. Roda no inicio da pagina e aplica uma folha de estilo.
(async () => {
  const host = location.hostname.replace(/^www\./, '').toLowerCase();
  if (!host) return;
  let resposta;
  try {
    resposta = await chrome.runtime.sendMessage({ tipo: 'cosmetico-pedido', host });
  } catch { return; }
  if (!resposta || !resposta.ativo || resposta.desligadoNoSite) return;

  let base = [];
  try {
    base = await (await fetch(chrome.runtime.getURL('dados/cosmetico.json'))).json();
  } catch { /* sem lista base */ }

  const pessoais = (resposta.personais || [])
    .filter((p) => !p.dominios.length || p.dominios.some((d) => host === d || host.endsWith('.' + d)))
    .map((p) => p.sel);

  // Cada seletor e validado sozinho: um seletor invalido nao pode derrubar os outros.
  const validos = [...new Set([...base, ...pessoais])].filter((s) => {
    try { return CSS.supports(`selector(${s})`); } catch { return false; }
  });
  if (!validos.length) return;

  const estilo = document.createElement('style');
  estilo.id = 'escudo-cosmetico';
  estilo.textContent = validos.map((s) => `${s}{display:none!important}`).join('\n');
  (document.head || document.documentElement).appendChild(estilo);
})();
