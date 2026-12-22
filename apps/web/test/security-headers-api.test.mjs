// Teste da Function REAL de /api/* com os cabeçalhos de segurança.
// Mesmapattern do api-rate-limit.test.mjs: a Function é carregada do fonte .ts
// (types stripados com node:module) com ONLY o @albion/core stubado; o
// api-validation real é importado. Cobre JSON 200, 400, 404, 429, 502 e 503 —
// nenhum caminho pode ficar sem os 4 cabeçalhos novos; sucessos mantêm o cache
// antigo e erros usam no-store, sem mudar os demais cabeçalhos.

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
export async function fetchPrices(server, ids) { if (globalThis.__aodpFail) throw new Error('upstream simulated'); globalThis.__aodpCalls++; globalThis.__aodpServer = server; globalThis.__aodpPriceIds = ids; return []; }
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
export function planTransmute() { return { sourceId: 'T4_ORE', targetId: 'T4_ORE@1' }; }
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
const compiledRoute = stripTypeScriptTypes(routeSource, { mode: 'strip' });
const routeUrl = `data:text/javascript;base64,${Buffer.from(compiledRoute).toString('base64')}`;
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

const SECURITY = {
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
  'cross-origin-resource-policy': 'same-origin',
};
const CACHE_JSON = 'public, s-maxage=60, stale-while-revalidate=300';
const CACHE_NO_STORE = 'no-store';

async function assertSecurity(response, expectedCache) {
  for (const [name, value] of Object.entries(SECURITY)) {
    assert.equal(response.headers.get(name), value, `cabeçalho ${name} em ${response.status}`);
  }
  assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(response.headers.get('access-control-allow-origin'), '*');
  assert.equal(response.headers.get('cache-control'), expectedCache);
}

const allow = async () => new Response(null, { status: 204 });
const ipHeaders = { 'CF-Connecting-IP': '203.0.113.8' };

test('JSON 200 (raiz, search, prices, craft, rank) leva os 4 cabeçalhos e mantém os antigos', async () => {
  const paths = [
    '/api/',
    '/api/search?q=bag',
    '/api/prices?items=T4_BAG',
    '/api/craft?item=T4_BAG',
    '/api/rank?maxItems=1',
  ];
  for (const path of paths) {
    const response = await onRequest(context(path, allow, ipHeaders));
    assert.equal(response.status, 200, `${path} deveria ser 200`);
    await assertSecurity(response, CACHE_JSON);
  }
});

test('transmute também leva os 4 cabeçalhos e mantém o cache de sucesso', async () => {
  const response = await onRequest(context('/api/transmute?resource=ore&fromTier=5&toTier=6&buyCity=Thetford&sellCity=Thetford', allow, ipHeaders));
  assert.equal(response.status, 200);
  for (const [name, value] of Object.entries(SECURITY)) {
    assert.equal(response.headers.get(name), value, `cabeçalho ${name} no transmute`);
  }
  assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(response.headers.get('cache-control'), CACHE_JSON);
});

test('404 de rota desconhecida leva os cabeçalhos e no-store', async () => {
  const response = await onRequest(context('/api/rota-inexistente', allow, ipHeaders));
  assert.equal(response.status, 404);
  await assertSecurity(response, CACHE_NO_STORE);
});

test('400 de parâmetro inválido leva os cabeçalhos e no-store', async () => {
  const response = await onRequest(context('/api/craft?item=T4_BAG&buyCity=Unknown', allow, ipHeaders));
  assert.equal(response.status, 400);
  await assertSecurity(response, CACHE_NO_STORE);
});

test('502 de upstream leva os cabeçalhos e no-store', async () => {
  globalThis.__aodpFail = true;
  try {
    const response = await onRequest(context('/api/prices?items=T4_BAG', allow, ipHeaders));
    assert.equal(response.status, 502);
    await assertSecurity(response, CACHE_NO_STORE);
  } finally {
    globalThis.__aodpFail = false;
  }
});

test('429 do limitador leva os cabeçalhos e mantém retry-after e no-store', async () => {
  const limited = async () => new Response(null, { status: 429 });
  const response = await onRequest(context('/api/search?q=bag', limited, ipHeaders));
  assert.equal(response.status, 429);
  await assertSecurity(response, CACHE_NO_STORE);
  assert.equal(response.headers.get('retry-after'), '60');
});

test('503 sem limitador e com limitador fora do ar levam os cabeçalhos', async () => {
  const semLimitador = await onRequest({
    request: new Request('https://site.example/api/search?q=bag', { headers: ipHeaders }),
    env: { AODP_SERVER: 'west' },
  });
  assert.equal(semLimitador.status, 503);
  await assertSecurity(semLimitador, CACHE_NO_STORE);

  const quebrada = async () => {
    throw new Error('internal service unavailable');
  };
  const foraDoAr = await onRequest(context('/api/search?q=bag', quebrada, ipHeaders));
  assert.equal(foraDoAr.status, 503);
  await assertSecurity(foraDoAr, CACHE_NO_STORE);
});
