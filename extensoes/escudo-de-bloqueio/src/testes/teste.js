// Testes da extensao com um "chrome" simulado: valida regras, estado e mensagens.
const assert = require('assert');
const iguais = (a, b, m) => assert.strictEqual(JSON.stringify(a), JSON.stringify(b), m);
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const raiz = path.join(__dirname, '..');
const FILTROS = require(path.join(raiz, 'filtros.js'));

// ---------- 1) Regras estaticas: formato aceito pelo declarativeNetRequest ----------
const TIPOS = new Set(['main_frame','sub_frame','stylesheet','script','image','font','object','xmlhttprequest','ping','csp_report','media','websocket','webtransport','webbundle','other']);
const CAMPOS = new Set(['urlFilter','regexFilter','resourceTypes','domainType','requestDomains','excludedRequestDomains','initiatorDomains','excludedInitiatorDomains','domains','excludedDomains','isUrlFilterCaseSensitive']);
const regras = JSON.parse(fs.readFileSync(path.join(raiz, 'regras/anuncios.json'), 'utf8'));
assert.ok(regras.length > 1000, 'regras estaticas carregadas');
const ids = new Set();
for (const r of regras) {
  assert.ok(!ids.has(r.id), 'id unico'); ids.add(r.id);
  assert.ok(['block','allow'].includes(r.action.type));
  for (const k of Object.keys(r.condition)) assert.ok(CAMPOS.has(k), `campo invalido ${k}`);
  assert.ok(typeof r.condition.urlFilter === 'string' && r.condition.urlFilter.length > 2);
  for (const t of r.condition.resourceTypes || []) assert.ok(TIPOS.has(t), `tipo invalido ${t}`);
}
assert.ok(regras.length <= 30000, 'limite do ruleset');

// ---------- 2) Analisador de regras do usuario ----------
const a = FILTROS.analisar([
  '! comentario',
  '||exemplo.com^',
  '||rastreador.net^$script,third-party',
  '@@||site-bom.com^',
  'noticias.com##.anuncio-topo',
  '##.banner',
  '||pagina.com^$popup', // opcao nao suportada -> ignorada
  'linha qualquer invalida',
].join('\n'));
assert.strictEqual(a.bloqueio.length, 2);
iguais(a.bloqueio[1].resourceTypes, ['script']);
assert.strictEqual(a.bloqueio[1].domainType, 'thirdParty');
assert.strictEqual(a.excecao.length, 1);
iguais(a.cosmetico, [{ dominios: ['noticias.com'], sel: '.anuncio-topo' }, { dominios: [], sel: '.banner' }]);
assert.strictEqual(a.ignoradas, 2);
// Seguranca: nada de "<script>" ou chaves em seletores; host invalido nao entra
assert.strictEqual(FILTROS.analisar('x.com##<script>').cosmetico.length, 0);
assert.strictEqual(FILTROS.analisar('||a b^').bloqueio.length, 0);

// ---------- 3) Servico (background) com chrome simulado ----------
function criarChrome(inicial) {
  const storage = { ...inicial };
  const dinamicas = new Map();
  const chamadas = { updateDynamicRules: [], updateEnabledRulesets: [] };
  const ouvintes = [];
  const chrome = {
    storage: { local: {
      async get(chaves) {
        const out = {};
        for (const k of (Array.isArray(chaves) ? chaves : Object.keys(chaves))) if (k in storage) out[k] = storage[k];
        return out;
      },
      async set(obj) { Object.assign(storage, obj); },
    } },
    declarativeNetRequest: {
      async getDynamicRules() { return [...dinamicas.values()]; },
      async updateDynamicRules({ removeRuleIds, addRules }) {
        chamadas.updateDynamicRules.push({ removeRuleIds: [...removeRuleIds], addRules: [...addRules] });
        for (const id of removeRuleIds) dinamicas.delete(id);
        for (const r of addRules) { assert.ok(!dinamicas.has(r.id), 'id dinamico repetido'); dinamicas.set(r.id, r); }
      },
      async updateEnabledRulesets(x) { chamadas.updateEnabledRulesets.push(x); },
      async getMatchedRules() { return { rulesMatchedInfo: [{}, {}, {}] }; },
    },
    runtime: {
      onMessage: { addListener: (f) => ouvintes.push(f) },
      onInstalled: { addListener: (f) => f() },
      onStartup: { addListener() {} },
    },
  };
  return { chrome, storage, dinamicas, chamadas, ouvintes };
}

async function rodarServico(ambiente) {
  const codigo = fs.readFileSync(path.join(raiz, 'background.js'), 'utf8');
  const ctx = { chrome: ambiente.chrome, console, importScripts: () => {}, FILTROS, URL, Promise, Object, Set, Map, Array, JSON, String, Number, Error, assert: require('assert') };
  vm.createContext(ctx);
  // importScripts ja foi suprimido; FILTROS vem do ambiente
  vm.runInContext(codigo, ctx);
  return ctx;
}

function mensagem(ouvintes, msg, tabId) {
  return new Promise((resolve) => {
    for (const f of ouvintes) f(msg, { tab: tabId != null ? { id: tabId } : undefined }, resolve);
  });
}

(async () => {
  const amb = criarChrome({ ativo: true, redeOff: [], cosmeticoOff: [], personalizadas: '||exemplo.com^\n', personais: [] });
  await rodarServico(amb);
  await new Promise((r) => setTimeout(r, 20)); // deixa a aplicacao inicial terminar
  const ouvintes = amb.ouvintes;

  // Estado inicial aplica a regra do usuario
  let r = await mensagem(ouvintes, { tipo: 'escudo', nome: 'estado' });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.valor.ativo, true);
  assert.ok([...amb.dinamicas.values()].some((x) => x.action.type === 'block' && x.condition.urlFilter === '||exemplo.com^'));

  // Desativar bloqueio num site: gera allowAllRequests e para de contar a regra?
  r = await mensagem(ouvintes, { tipo: 'escudo', nome: 'site', args: { host: 'WWW.Noticias.com', desativado: true } });
  assert.strictEqual(r.ok, true);
  const permitir = [...amb.dinamicas.values()].find((x) => x.action.type === 'allowAllRequests');
  assert.ok(permitir, 'allowAllRequests criado');
  iguais(permitir.condition.requestDomains, ['noticias.com']);
  assert.ok(permitir.priority > 1, 'prioridade acima dos bloqueios');
  iguais(amb.storage.redeOff, ['noticias.com']);

  // Pagina: estado do site e contagem por aba
  r = await mensagem(ouvintes, { tipo: 'escudo', nome: 'pagina', args: { host: 'noticias.com', tabId: 7 } }, 7);
  assert.strictEqual(r.valor.desativado, true); assert.strictEqual(r.valor.bloqueios, 3);

  // Reativar o site remove a regra de permissao
  await mensagem(ouvintes, { tipo: 'escudo', nome: 'site', args: { host: 'noticias.com', desativado: false } });
  assert.ok(![...amb.dinamicas.values()].some((x) => x.action.type === 'allowAllRequests'));

  // Escudo desligado: regras dinamicas somem e o conjunto estatico e desligado
  await mensagem(ouvintes, { tipo: 'escudo', nome: 'ativo', args: { ativo: false } });
  assert.strictEqual(amb.dinamicas.size, 0, 'nenhuma regra dinamica com o escudo desligado');
  const ultimo = amb.chamadas.updateEnabledRulesets.at(-1);
  iguais(ultimo.disableRulesetIds, ['anuncios', 'popunder', 'essenciais']);

  // Ligar de novo
  await mensagem(ouvintes, { tipo: 'escudo', nome: 'ativo', args: { ativo: true } });
  assert.ok(amb.dinamicas.size >= 1);
  iguais(amb.chamadas.updateEnabledRulesets.at(-1).enableRulesetIds, ['anuncios', 'popunder', 'essenciais']);

  // Salvar personalizadas: troca as regras antigas (remove as ids anteriores)
  r = await mensagem(ouvintes, { tipo: 'escudo', nome: 'personalizadas.salvar', args: { texto: '||outro.com^\n@@||ok.com^\nsite.com##.x' } });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.valor.regras, 2);
  assert.ok([...amb.dinamicas.values()].some((x) => x.condition.urlFilter === '||outro.com^'));
  assert.ok(!([...amb.dinamicas.values()].some((x) => x.condition.urlFilter === '||exemplo.com^')));
  iguais(amb.storage.personais, [{ dominios: ['site.com'], sel: '.x' }]);

  // Entrada invalida
  r = await mensagem(ouvintes, { tipo: 'escudo', nome: 'site', args: { host: '||x^', desativado: true } });
  assert.strictEqual(r.ok, false); assert.match(r.erro, /inválido/);
  r = await mensagem(ouvintes, { tipo: 'escudo', nome: 'nada' });
  assert.strictEqual(r.ok, false); assert.match(r.erro, /desconhecida/);

  // Pedido de cosmeticos da pagina
  r = await mensagem(ouvintes, { tipo: 'cosmetico-pedido', host: 'site.com' });
  assert.strictEqual(r.ativo, true); assert.strictEqual(r.personais.length, 1);

  console.log('TODOS OS TESTES PASSARAM');
  console.log(`regras estaticas validadas: ${regras.length}`);
})().catch((e) => { console.error('FALHA:', e.message); process.exit(1); });
