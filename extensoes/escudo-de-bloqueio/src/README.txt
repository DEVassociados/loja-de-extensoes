Escudo de bloqueio 3.2.1 (independente)

Esta pasta é a extensão completa. Ela não depende de nenhum arquivo do navegador
e pode ser atualizada sozinha, sem recompilar o Contas Web Navegador.

Funciona em:
- Contas Web Navegador (versão com suporte a plugins de extensões). O navegador
  encontra o motor pelo campo "electron_main" do manifest.json e o carrega
  automaticamente. Não há nada a configurar no navegador.
- Chrome e Edge (pelo painel de extensões, modo desenvolvedor ou pela loja).

Estrutura:
- manifest.json   versão, permissões, regras de rede e campo "electron_main".
- background.js   service worker (Chrome/Edge): regras dinâmicas e listas.
- popup.html/js   painel rápido: site atual, interruptor geral, popup blocker.
- options.html/js painel de configurações (listas, regras por site, testes).
- transporte.js   escolhe o caminho de comunicação (motor do navegador ou
                  service worker do Chrome/Edge).
- electron/       motor para o navegador: bloqueio de rede, avisos de popup,
                  listas automáticas e ponte com as páginas da extensão.
                  Exporta criarPlugin(), que o navegador chama ao iniciar.
- electron/listas/  listas de filtros embutidas (atualizadas automaticamente).
- regras/         regras declarativas do Chrome/Edge (declarativeNetRequest).
- picker.js       seletor de elementos (usado pelo popup e pelo motor).
- conteudo-*.js   scripts de página (pop-under, cosmético e YouTube).

Atualizações: troque os arquivos desta pasta (ou gere um novo ZIP) e reinicie o
navegador. Nenhuma alteração no navegador é necessária.
