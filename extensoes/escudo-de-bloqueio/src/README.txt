Escudo de bloqueio 2.0.0 (Chrome, Edge e Brave)
===============================================

O que faz
- Bloqueia anuncios e rastreadores com 1.589 regras extraidas de listas de filtros abertas.
- Oculta anuncios visiveis na pagina (110 seletores de base).
- Bloqueio desativado por site, pelo popup. A lista de sites fica nas configuracoes.
- Filtros personalizados (formato ABP), aplicados ao clicar em "Salvar e aplicar".
- Escudo ligado/desligado pelas configuracoes.
- YouTube: remove blocos de anuncio das respostas do player (melhor esforco).

Como instalar
1. Extraia este .zip em uma pasta.
2. Abra chrome://extensions (Edge: edge://extensions).
3. Ative "Modo do desenvolvedor" e clique em "Carregar sem compactação".
4. Escolha a pasta extraida.
Observacao: o Chrome nao instala um .zip direto; ele exige a pasta extraida
(ou um pacote assinado pela Chrome Web Store).

Limites conhecidos
- Este pacote roda em navegadores com extensoes MV3 e declarativeNetRequest (Chrome, Edge, Brave).
  Nao roda no navegador Electron do projeto: ele nao implementa essa API.
- Ocultacao de elementos: mudancas no popup valem ao recarregar a pagina.
- Contador de bloqueios usa a API do Chrome e mostra o que foi bloqueado na aba.
- Anuncios de video do YouTube dependem da estrutura atual do player; podem voltar quando o YouTube mudar.
- Regras de listas de filtros que dependem de scripts ou reescrita de resposta nao sao aplicadas.
- Listas nao sao atualizadas sozinhas: para atualizar, substitua regras/anuncios.json.

Testes
- testes/teste.js valida as regras, o analisador e o servico com um chrome simulado.
  Rode: node testes/teste.js

Versão 2.3.1
- Configurações: editar, remover e adicionar regras de ocultação criadas pelo seletor.
- Configurações: ligar/desligar listas padrão de bloqueio e seletores padrão de ocultação, com busca e "Restaurar padrões".
- Configurações: importar listas por link também no Contas Web (o download é feito pelo navegador).
- Configurações: corrigido o carregamento inicial (os dados não apareciam ao abrir a página).
- Nas regras padrão, o Contas Web usa os arquivos de listas do próprio navegador. O Chrome mantém o comportamento anterior.

Plug-in no Contas Web
- O motor do Escudo para o Contas Web fica dentro desta extensão, na pasta electron/ (listas, seletor e motor).
- Basta instalar a extensão no Contas Web: o Escudo passa a funcionar sem arquivos extras no navegador.
- Após instalar, reinicie o navegador para o Escudo começar a bloquear em todas as abas.

Versão 2.3.2
- Motor do Contas Web: regras $popup das listas agora valem para popups e abas novas (antes eram ignoradas). Novo metodo bloquearPopup().

Versão 2.3.3
- Lista popups-sites.txt: bloqueia popups de terceiros abertos pelo animefire.one (anuncios de clique).

Versão 2.3.4
- Popups de terceiros bloqueados em todos os sites (listas/popups.txt), com excecoes para logins e pagamentos.

Versão 2.3.5
- Listas remotas: uBlock Origin, AdGuard, EasyList e EasyPrivacy baixadas e atualizadas sozinhas (a cada 6 h, so o que venceu). Ligar/desligar por lista.
- Motor expõe listasRemotas(), definirListaRemota(), atualizarListasRemotas() e listaBloqueiaPopup().

Versão 2.3.6
- Página de opções: seção Listas de bloqueio (ligar/desligar, atualizar agora) e seção Popups (modo e regras por site).

Versão 2.4.0 (extensão independente)
- Listas públicas (uBlock Origin, AdGuard, EasyList, EasyPrivacy) baixadas e atualizadas pela própria extensão (a cada 6 h, com ETag). Ligar/desligar por lista.
- Popups: decide por site (regras, listas, modo) e pergunta em janela própria: abrir uma vez, sempre permitir ou bloquear.
- Página de opções com as novas seções. Sem dependência do navegador.
