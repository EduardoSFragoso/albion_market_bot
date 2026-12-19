import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';

const routePath = process.env.API_ROUTE_UNDER_TEST
  ? process.env.API_ROUTE_UNDER_TEST
  : fileURLToPath(new URL('../functions/api/[[route]].ts', import.meta.url));
const validationUrl = new URL('../api-validation.ts', import.meta.url).href;
const coreStub = `
export const MAIN_CITIES = ['Thetford', 'Fort Sterling', 'Lymhurst', 'Bridgewatch', 'Martlock', 'Caerleon', 'Brecilien', 'Black Market'];
export async function fetchPrices(server, ids) { globalThis.__aodpCalls++; globalThis.__aodpServer = server; globalThis.__aodpPriceIds = ids; return []; }
export async function fetchHistory() { globalThis.__aodpCalls++; return []; }
export function searchItems() { return []; }
export function getItem(id) { return id === 'T4_BAG' ? { id, en: 'Bag', pt: 'Bolsa', tier: 4, ench: 0, cat: 'bag', craftable: 1 } : undefined; }
export function getRecipe(id) {
  if (id === 'T4_BAG') return { resources: [{ id: 'T4_CLOTH', count: 1 }], alternatives: [{ resources: [{ id: 'T4_LEATHER', count: 1 }], amount: 1, silver: 0 }], amount: 1, silver: 0 };
  if (id === 'T4_BAG@1') return { resources: [{ id: 'T4_RUNE', count: 1 }], alternatives: [{ resources: [{ id: 'T4_SOUL', count: 1 }], amount: 1, silver: 0 }], amount: 1, silver: 0 };
  return undefined;
}
export function recipeOptions(recipe) { return [{ resources: recipe.resources, amount: recipe.amount, silver: recipe.silver }, ...(recipe.alternatives ?? [])]; }
export function expandRecipeTree(id) { return id === 'T4_BAG' ? [{ id: 'T4_CLOTH', count: 1, en: 'Fine Cloth', pt: 'Tecido Fino', ench: 0, components: [{ id: 'T3_CLOTH', count: 1, en: 'Simple Cloth', pt: 'Tecido Simples', ench: 0, components: [] }] }] : []; }
export function calcCraft(args) { return { ok: true, profit: 1, totalCost: args.buyCity === 'Caerleon' ? 10 : 100 }; }
export function calcRefining(args) { return { ok: true, profit: 1, totalCost: args.buyCity === 'Caerleon' ? 10 : 100 }; }
export async function fetchGold() { return []; }
export function calcBestFlip() { return undefined; }
export function cheapestCityFor() { return undefined; }
export async function rankOpportunities() { return {}; }
export const RANK_GROUPS = [{ key: 'weapons', cats: ['weapons'] }];
export function rankGroupPredicate() { return undefined; }
export function compareEnchants() { return []; }
export function enchantFamilyIds(id) { return id === 'T4_BAG' ? ['T4_BAG', 'T4_BAG@1'] : []; }
export function bestSellCity() { return undefined; }
export function safeBuyCities(cities, includeRisky) {
  const blocked = new Set(['Caerleon', 'Black Market']);
  if (includeRisky) blocked.delete('Caerleon');
  return cities.filter((c) => !blocked.has(c));
}
export function calcJournal(args) { return { ok: true, profit: 1, journalCost: args.buyCity === 'Caerleon' ? 10 : 100 }; }
export function journalPriceIds() { return []; }
export function getJournalType(key) { return { key }; }
export function planTransmute() { return undefined; }
export function calcTransmute() { return { ok: true, profit: 1 }; }
export function calcFoundry() { return { ok: true, profit: 1 }; }
export function foundryPriceIds() { return []; }
export function getFoundryItem() { return undefined; }
export function calcFaction() { return { ok: true, rows: [] }; }
export function factionPriceIds() { return []; }
`;
const coreUrl = `data:text/javascript;base64,${Buffer.from(coreStub).toString('base64')}`;
const routeSource = (await readFile(routePath, 'utf8'))
  .replace("from '@albion/core';", `from '${coreUrl}';`)
  .replace("from '../../api-validation';", `from '${validationUrl}';`);
// TypeScript 7 não expõe mais ts.ModuleKind/ts.transpileModule; os arquivos
// usados aqui só têm sintaxe de tipos apagáveis, então node:module faz o
// trabalho nativo (mode 'strip' — a única mode disponível a partir do Node 26).
const compiledRoute = stripTypeScriptTypes(routeSource, { mode: 'strip' });
const routeUrl = `data:text/javascript;base64,${Buffer.from(compiledRoute).toString('base64')}`;
globalThis.__aodpCalls = 0;
const { onRequest } = await import(routeUrl);

function context(path, limiterFetch, headers = {}) {
  return {
    request: new Request(`https://site.example${path}`, { headers }),
    env: {
      AODP_SERVER: 'west',
      API_LIMITER: { fetch: limiterFetch },
    },
  };
}

test('bloqueia antes do AODP e não deixa a resposta 429 entrar em cache', async () => {
  let limiterCalls = 0;
  globalThis.__aodpCalls = 0;

  const response = await onRequest(context(
    '/api/prices?items=T7_RATE_LIMIT_TEST',
    async () => {
      limiterCalls++;
      return new Response(null, { status: 429 });
    },
    {
      'CF-Connecting-IP': '203.0.113.8',
      'X-Forwarded-For': '198.51.100.22',
    },
  ));

  assert.equal(response.status, 429);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.equal(response.headers.get('retry-after'), '60');
  assert.equal(limiterCalls, 1);
  assert.equal(globalThis.__aodpCalls, 0);
});

test('passa ao limitador o IP da Cloudflare e ignora X-Forwarded-For', async () => {
  let limiterRequest;
  const response = await onRequest(context(
    '/api/search?q=bag',
    async (input, init) => {
      limiterRequest = new Request(input, init);
      return new Response(null, { status: 204 });
    },
    {
      'CF-Connecting-IP': '203.0.113.8',
      'X-Forwarded-For': '198.51.100.22',
    },
  ));

  assert.equal(limiterRequest.headers.get('x-albion-client-ip'), '203.0.113.8');
  assert.equal(limiterRequest.headers.get('x-albion-route-class'), 'standard');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'public, s-maxage=60, stale-while-revalidate=300');
});

test('atribui classe pesada ao rank', async () => {
  let limiterRequest;
  await onRequest(context('/api/rank?maxItems=1', async (input, init) => {
    limiterRequest = new Request(input, init);
    return new Response(null, { status: 204 });
  }, { 'CF-Connecting-IP': '203.0.113.8' }));

  assert.equal(limiterRequest.headers.get('x-albion-route-class'), 'rank');
});

test('falha fechada sem IP confiável ou se o limitador estiver indisponível', async () => {
  let limiterCalls = 0;
  const missingIp = await onRequest(context('/api/search?q=bag', async () => {
    limiterCalls++;
    return new Response(null, { status: 204 });
  }));
  const unavailable = await onRequest(context('/api/search?q=bag', async () => {
    throw new Error('internal service unavailable');
  }, { 'CF-Connecting-IP': '203.0.113.8' }));

  assert.equal(missingIp.status, 503);
  assert.equal(missingIp.headers.get('cache-control'), 'no-store');
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.headers.get('cache-control'), 'no-store');
  assert.equal(limiterCalls, 0);
});

test('rejeita cidades desconhecidas em craft e rank', async () => {
  const headers = { 'CF-Connecting-IP': '203.0.113.8' };
  const allow = async () => new Response(null, { status: 204 });
  const invalidBuyCity = await onRequest(context('/api/craft?item=T4_BAG&buyCity=Unknown', allow, headers));
  const invalidSellCity = await onRequest(context('/api/craft?item=T4_BAG&sellCity=Unknown', allow, headers));
  const invalidRankCity = await onRequest(context('/api/rank?sellCity=Unknown', allow, headers));

  assert.equal(invalidBuyCity.status, 400);
  assert.equal(invalidSellCity.status, 400);
  assert.equal(invalidRankCity.status, 400);
});

test('craft expõe receitas dos componentes para a interface', async () => {
  globalThis.__aodpPriceIds = [];
  const response = await onRequest(context('/api/craft?item=T4_BAG', async () => new Response(null, { status: 204 }), {
    'CF-Connecting-IP': '203.0.113.8',
  }));
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.recipe.resources[0].components[0].id, 'T3_CLOTH');
  assert.ok(globalThis.__aodpPriceIds.includes('T4_LEATHER'), 'consulta preços de todas as alternativas de craft');
});

test('encantamento consulta os ingredientes de todas as alternativas', async () => {
  globalThis.__aodpPriceIds = [];
  const response = await onRequest(context('/api/enchant?item=T4_BAG', async () => new Response(null, { status: 204 }), {
    'CF-Connecting-IP': '203.0.113.8',
  }));
  assert.equal(response.status, 200);
  assert.ok(globalThis.__aodpPriceIds.includes('T4_LEATHER'));
  assert.ok(globalThis.__aodpPriceIds.includes('T4_SOUL'));
});

test('server= override escolhe a região do AODP por request', async () => {
  const allow = async () => new Response(null, { status: 204 });
  const headers = { 'CF-Connecting-IP': '203.0.113.8' };
  globalThis.__aodpServer = undefined;

  const east = await onRequest(context('/api/prices?items=T4_BAG&qualities=1&server=east', allow, headers));
  const eastBody = await east.json();
  assert.equal(east.status, 200);
  assert.equal(eastBody.server, 'east');
  assert.equal(globalThis.__aodpServer, 'east');

  const west = await onRequest(context('/api/prices?items=T4_BAG&qualities=1', allow, headers));
  const westBody = await west.json();
  assert.equal(westBody.server, 'west'); // default do env quando o parâmetro falta
  assert.equal(globalThis.__aodpServer, 'west');
});

test('server desconhecido é rejeitado com allowlist, sem tocar o AODP', async () => {
  globalThis.__aodpCalls = 0;
  const response = await onRequest(context('/api/prices?items=T4_BAG&server=south', async () => new Response(null, { status: 204 }), {
    'CF-Connecting-IP': '203.0.113.8',
  }));
  const body = await response.json();
  assert.equal(response.status, 400);
  assert.equal(body.error, 'invalid server');
  assert.equal(globalThis.__aodpCalls, 0);
});

test('craft com buyCity=best elege a cidade mais barata fora das zonas de risco', async () => {
  const allow = async () => new Response(null, { status: 204 });
  const headers = { 'CF-Connecting-IP': '203.0.113.8' };

  // Stub: Caerleon tem o menor totalCost (10) — mas fica fora do check de risco
  const safe = await onRequest(context('/api/craft?item=T4_BAG&buyCity=best', allow, headers));
  const safeBody = await safe.json();
  assert.equal(safe.status, 200);
  assert.notEqual(safeBody.buyCity, 'Caerleon');
  assert.equal(safeBody.buyCity, 'Thetford'); // primeira candidata segura

  const risky = await onRequest(context('/api/craft?item=T4_BAG&buyCity=best&risky=1', allow, headers));
  const riskyBody = await risky.json();
  assert.equal(risky.status, 200);
  assert.equal(riskyBody.buyCity, 'Caerleon'); // risky=1 readmite Caerleon
});

test('journals elege a cidade de compra com o mesmo check de risco', async () => {
  const allow = async () => new Response(null, { status: 204 });
  const headers = { 'CF-Connecting-IP': '203.0.113.8' };

  const safe = await onRequest(context('/api/journals?type=wood&tier=4&yield=100&sellCity=Thetford', allow, headers));
  const safeBody = await safe.json();
  assert.equal(safe.status, 200);
  assert.equal(safeBody.buyCity, 'Thetford'); // Caerleon (10) excluído sem risky
});
