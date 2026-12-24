# Loja de extensões — DEVassociados

Um repositório, uma pasta por extensão, um release por versão.

```
loja-de-extensoes/
├── extensoes/
│   └── escudo-de-bloqueio/        <- uma pasta por extensão
│       ├── extension.json         <- id, nome, descrição, versão, publicador
│       ├── CHANGELOG.md           <- o que mudou em cada versão
│       └── src/                   <- o código da extensão (manifest.json na raiz)
├── scripts/
│   ├── build.js                   <- gera o .zip de uma extensão
│   └── catalogo.js                <- atualiza o catalogo.json
├── catalogo.json                  <- lido pelo navegador (gerado, não editar à mão)
└── .github/workflows/publicar.yml <- publica o release quando a tag é criada
```

## Como nomear as versões

Cada versão é uma **tag** com o formato `<id>-v<versão>`:

- `escudo-de-bloqueio-v2.3.1`
- `escudo-de-bloqueio-v2.4.0`

Cada tag vira um release com o arquivo `escudo-de-bloqueio-2.3.1.zip`. Assim, todas as extensões ficam no mesmo repositório, e a página de releases mostra o histórico de cada uma.

## Como publicar uma nova versão

1. Altere o código em `extensoes/<id>/src/`.
2. Atualize a versão em **dois lugares** e mantenha os dois iguais:
   - `extensoes/<id>/extension.json` (campo `versao`)
   - `extensoes/<id>/src/manifest.json` (campo `version`)
3. Registre a mudança em `extensoes/<id>/CHANGELOG.md`.
4. Faça commit, crie a tag e envie:

```
git add .
git commit -m "escudo-de-bloqueio 2.3.1"
git tag escudo-de-bloqueio-v2.3.1
git push origin main escudo-de-bloqueio-v2.3.1
```

O GitHub Actions gera o `.zip`, cria o release e atualiza o `catalogo.json` na `main`. O build recusa a publicação se as versões não baterem ou se a tag não corresponder à versão.

## Como adicionar uma extensão nova

1. Crie `extensoes/<novo-id>/` com `extension.json`, `CHANGELOG.md` e `src/`.
2. O campo `id` precisa ser igual ao nome da pasta.
3. Rode `npm run build -- --id <novo-id>` para testar localmente.
4. Crie a tag `<novo-id>-v<versão>` e envie, como acima.

## Testar localmente

```
npm install
npm run build                 # gera dist/ para todas as extensões
npm run build -- --id escudo-de-bloqueio
npm run catalogo              # junta as entradas no catalogo.json
```

## Campos de `extension.json`

| Campo | Obrigatório | Descrição |
|---|---|---|
| `id` | sim | Igual ao nome da pasta. Só letras minúsculas, números e hífens. |
| `nome` | sim | Nome exibido na loja. |
| `descricao` | sim | Uma frase sobre o que a extensão faz. |
| `versao` | sim | Versão `X.Y.Z`, igual ao `manifest.json`. |
| `publicador` | não | Quem publica (aparece na loja). |
| `excluir` | não | Nomes na raiz de `src/` que não entram no pacote, por exemplo `["testes"]`. |

## Antes de publicar pela primeira vez

- Confirme o nome do repositório em `config.json` (`owner` e `repo`). As URLs dos pacotes são montadas a partir dele.
- Na primeira execução, o `catalogo.json` pode ser criado com `[]` para que o `catalogo.js` o preencha.
