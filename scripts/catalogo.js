#!/usr/bin/env node
// Junta as entradas geradas por scripts/build.js (dist/entrada-*.json) no catalogo.json.
// Cada extensão tem uma entrada: a versão mais recente publicada.

const fs = require('fs');
const path = require('path');

const RAIZ = path.resolve(__dirname, '..');
const SAIDA = path.join(RAIZ, 'dist');
const CATALOGO = path.join(RAIZ, 'catalogo.json');

const existente = fs.existsSync(CATALOGO) ? JSON.parse(fs.readFileSync(CATALOGO, 'utf8')) : [];
const mapa = new Map(existente.map((e) => [e.id, e]));

const arquivos = fs.existsSync(SAIDA) ? fs.readdirSync(SAIDA).filter((n) => /^entrada-.+\.json$/.test(n)) : [];
for (const nome of arquivos) {
  const entrada = JSON.parse(fs.readFileSync(path.join(SAIDA, nome), 'utf8'));
  // Não rebaixa: só troca a entrada se a versão nova for maior (semver simples).
  const atual = mapa.get(entrada.id);
  if (atual && cmp(atual.versao, entrada.versao) > 0) {
    console.log(`mantido ${entrada.id} ${atual.versao} (publicado ${entrada.versao} é mais antigo)`);
    continue;
  }
  mapa.set(entrada.id, entrada);
  console.log(`atualizado ${entrada.id} -> ${entrada.versao}`);
}

function cmp(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
}

// Remove o campo "tag" (uso interno) e ordena por nome.
const saida = [...mapa.values()]
  .map(({ tag, ...resto }) => resto)
  .sort((x, y) => x.nome.localeCompare(y.nome, 'pt-BR'));
fs.writeFileSync(CATALOGO, JSON.stringify(saida, null, 2) + '\n');
console.log(`catalogo.json com ${saida.length} extensão(ões).`);
