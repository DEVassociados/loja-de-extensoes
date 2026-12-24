// Testa importacao de listas, limite de regras dinamicas e remocao, com um chrome simulado.
const assert = require('assert');
const fs = require('fs'); const path = require('path'); const vm = require('vm');
const raiz = path.join(__dirname, '..');
const FILTROS = require(path.join(raiz, 'filtros.js'));

const storage = { ativo: true, redeOff: [], cosmeticoOff: [], personalizadas: '', personais: [], listas: [] };
const dinamicas = new Map();
const ouvintes = [];
const chrome = {
  storage: { local: {
    async get(c) { const o = {}; for (const k of (Array.isArray(c) ? c : Object.keys(c))) if (k in storage) o[k] = storage[k]; return o; },
    async set(o) { Object.assign(storage, o); },
    async remove(k) { for (const x of (Array.isArray(k) ? k : [k])) delete storage[x]; },
  } },
  declarativeNetRequest: {
    async getDynamicRules() { return [...dinamicas.values()]; },
    async updateDynamicRules({ removeRuleIds, addRules }) {
      for (const id of removeRuleIds) dinamicas.delete(id);
      for (const r of addRules) dinamicas.set(r.id, r);
    },
    async updateEnabledRulesets() {},
    async getMatchedRules() { return { rulesMatchedInfo: [] }; },
  },
  runtime: { onMessage: { addListener: (f) => ouvintes.push(f) }, onInstalled: { addListener: (f) => f() }, onStartup: { addListener() {} } },
  tabs: { get: async () => ({ url: 'https://www.site-teste.com/pagina' }) },
  scripting: { executeScript: async () => [{ result: null }] },
};
const ctx = { chrome, console, importScripts: () => {}, FILTROS, URL, Promise, Object, Set, Map, Array, JSON, String, Number, Error, Date, Math, RegExp, assert };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(raiz, 'background.js'), 'utf8'), ctx);
const msg = (nome, args) => new Promise((resolve) => {
  for (const f of ouvintes) f({ tipo: 'escudo', nome, args: args || {} }, {}, resolve);
});

(async () => {
  // Lista no formato Pi-hole: 20 mil dominios
  const texto = Array.from({ length: 20000 }, (_, i) => `0.0.0.0 lixo-${i}.exemplo.net`).join('\n');
  let r = await msg('listas.importar', { nome: 'Teste', texto });
  assert.strictEqual(r.ok, true, r.erro);
  assert.strictEqual(r.valor.total, 20000);
  assert.strictEqual(r.valor.aplicadas, 20000);
  const bloqueios = [...dinamicas.values()].filter((x) => x.action.type === 'block');
  assert.strictEqual(bloqueios.length, 20000, 'uma regra por dominio');
  assert.strictEqual(bloqueios[0].condition.urlFilter, '||lixo-0.exemplo.net^');

  // Estado mostra a lista
  r = await msg('estado');
  assert.strictEqual(r.valor.listas.length, 1);

  // Limite do Chrome: 35 mil dominios -> so 30 mil regras no total
  const grande = Array.from({ length: 35000 }, (_, i) => `0.0.0.0 grande-${i}.exemplo.org`).join('\n');
  r = await msg('listas.importar', { nome: 'Grande', texto: grande });
  assert.strictEqual(r.valor.total, 35000);
  assert.ok(dinamicas.size <= 30000, 'nunca passa de 30 mil regras dinamicas: ' + dinamicas.size);
  assert.ok(r.valor.aplicadas < r.valor.disponiveis, 'avisa que nem tudo coube');

  // Remover a lista grande libera o espaco
  const idGrande = storage.listas.find((l) => l.nome === 'Grande').id;
  r = await msg('listas.remover', { id: idGrande });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(storage.listas.length, 1);
  assert.strictEqual([...dinamicas.values()].filter((x) => x.action.type === 'block').length, 20000);

  // Texto sem dominios: erro claro
  r = await msg('listas.importar', { nome: 'vazia', texto: '# so comentario' });
  assert.strictEqual(r.ok, false); assert.match(r.erro, /Nenhum domínio/);

  // Exportar: formato hosts, uma secao por lista
  r = await msg('listas.exportar');
  assert.strictEqual(r.ok, true);
  assert.ok(r.valor.texto.startsWith('# Lista: Teste'));
  assert.ok(r.valor.texto.includes('0.0.0.0 lixo-0.exemplo.net'));
  assert.strictEqual(r.valor.listas, 1);
  console.log('LISTAS DA EXTENSAO OK (inclui exportar)');
})().catch((e) => { console.error('FALHA:', e.message); process.exit(1); });
