#!/usr/bin/env node
// Gera o pacote .zip de uma extensão e um arquivo de entrada para o catálogo.
//
//   node scripts/build.js                       -> todas as extensões
//   node scripts/build.js --id escudo-de-bloqueio
//   node scripts/build.js --id escudo-de-bloqueio --tag escudo-de-bloqueio-v2.3.1
//
// Saídas em dist/:
//   <id>-<versao>.zip          o pacote que vai para o release
//   entrada-<id>.json          dados da versão, usados por scripts/catalogo.js

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const AdmZip = require('adm-zip');

const RAIZ = path.resolve(__dirname, '..');
const config = JSON.parse(fs.readFileSync(path.join(RAIZ, 'config.json'), 'utf8'));
const PASTA_EXT = path.join(RAIZ, 'extensoes');
const SAIDA = path.join(RAIZ, config.saida || 'dist');

function opcao(nome) {
  const i = process.argv.indexOf(nome);
  return i > -1 ? process.argv[i + 1] : null;
}

function lerJson(arquivo) {
  return JSON.parse(fs.readFileSync(arquivo, 'utf8'));
}

// Lista os arquivos de uma pasta, ignorando os nomes do campo "excluir" no primeiro nível.
function coletar(base, excluir, atual = base, lista = []) {
  for (const item of fs.readdirSync(atual, { withFileTypes: true })) {
    const abs = path.join(atual, item.name);
    const rel = path.relative(base, abs).split(path.sep).join('/');
    if (atual === base && excluir.includes(item.name)) continue;
    if (item.isDirectory()) coletar(base, excluir, abs, lista);
    else lista.push({ abs, rel });
  }
  return lista;
}

function construir(id) {
  const pasta = path.join(PASTA_EXT, id);
  const meta = lerJson(path.join(pasta, 'extension.json'));
  const src = path.join(pasta, 'src');

  // Validações: pasta, id e versão precisam bater entre extension.json e manifest.json.
  if (meta.id !== id) throw new Error(`${id}: extension.json tem id "${meta.id}" (deve ser igual ao nome da pasta).`);
  if (!/^\d+\.\d+\.\d+$/.test(meta.versao)) throw new Error(`${id}: versão "${meta.versao}" fora do padrão X.Y.Z.`);
  const manifesto = lerJson(path.join(src, 'manifest.json'));
  if (manifesto.version !== meta.versao) {
    throw new Error(`${id}: versão diverge (extension.json ${meta.versao} x manifest.json ${manifesto.version}).`);
  }

  const zip = new AdmZip();
  for (const f of coletar(src, meta.excluir || [])) {
    const dir = path.posix.dirname(f.rel);
    zip.addLocalFile(f.abs, dir === '.' ? '' : dir);
  }

  fs.mkdirSync(SAIDA, { recursive: true });
  const nomeArquivo = `${id}-${meta.versao}.zip`;
  const caminho = path.join(SAIDA, nomeArquivo);
  zip.writeZip(caminho);

  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(caminho)).digest('hex');
  const tag = `${id}-v${meta.versao}`;
  const entrada = {
    id,
    nome: meta.nome,
    descricao: meta.descricao,
    descricaoLonga: meta.descricaoLonga || meta.descricao,
    categoria: meta.categoria || 'Outros',
    versao: meta.versao,
    publicador: meta.publicador || '',
    idLoja: '',
    loja: '',
    arquivo: `https://github.com/${config.owner}/${config.repo}/releases/download/${tag}/${nomeArquivo}`,
    sha256,
    tag,
  };
  fs.writeFileSync(path.join(SAIDA, `entrada-${id}.json`), JSON.stringify(entrada, null, 2) + '\n');
  return { entrada, caminho };
}

function main() {
  const id = opcao('--id');
  const tagEsperada = opcao('--tag');
  const ids = id ? [id] : fs.readdirSync(PASTA_EXT, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);

  for (const i of ids) {
    const { entrada, caminho } = construir(i);
    if (tagEsperada && tagEsperada !== entrada.tag) {
      throw new Error(`A tag ${tagEsperada} não corresponde à versão do pacote (${entrada.tag}).`);
    }
    console.log(`ok  ${entrada.tag}  ${path.relative(RAIZ, caminho)}  sha256=${entrada.sha256.slice(0, 12)}…`);
  }
}

try { main(); } catch (e) { console.error('erro:', e.message); process.exit(1); }
