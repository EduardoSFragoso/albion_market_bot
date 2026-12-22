// NOTE: editing THIS file forces wrangler dev to rebuild; changing only packages/core
// (accessed via node_modules symlinks) does not trip the watcher in local dev.

// Pages Functions: /api/* — shared backend for the site and the Discord bot.
// Proxies the Albion Online Data Project API with caching and JSON contracts.
// Region: env AODP_SERVER sets the default (west) | east | europe; any request
// can override it with ?server= (allowlist-validated), which is how the site
// toggle and the bot /config panel pick the region per user/page view.
import {
  fetchPrices, fetchHistory, fetchGold, searchItems, getItem, getRecipe, expandRecipeTree, recipeOptions,
  calcCraft, calcRefining, calcBestFlip, cheapestCityFor, rankOpportunities, compareEnchants, enchantFamilyIds, MAIN_CITIES,
  RANK_GROUPS, rankGroupPredicate,
  bestSellCity, safeBuyCities, calcJournal, journalPriceIds, getJournalType,
  planTransmute, calcTransmute, calcFoundry, foundryPriceIds, getFoundryItem,
  calcFaction, factionPriceIds,
} from '@albion/core';
import {
  isMarketItemId, isSearchQueryValid, MAX_LOCATIONS, MAX_PRICE_ITEMS,
  parseCommaList, parseQualities,
} from '../../api-validation';

interface Env {
  AODP_SERVER?: string;
  API_LIMITER?: Fetcher;
}

// absent/empty param -> default. (Number(null)+Number('') = 0, so guard explicitly.)
const num = (v: string | null, d: number) => {
  if (v === null || v.trim() === '') return d;
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const parseLocations = (v: string | null) =>
  parseCommaList(v, MAX_LOCATIONS, (location) => (MAIN_CITIES as readonly string[]).includes(location));
const isMainCity = (city: string) => (MAIN_CITIES as readonly string[]).includes(city);

// Regiões do AODP (hosts oficiais): west=Américas, europe=Europa, east=Ásia.
const AODP_SERVERS = ['west', 'east', 'europe'] as const;
type AodpServer = (typeof AODP_SERVERS)[number];
const isAodpServer = (v: string): v is AodpServer => (AODP_SERVERS as readonly string[]).includes(v);

// buyCity ausente: elege a cidade mais barata entre as candidatas rodando o
// próprio cálculo por cidade (preços já buscados, custo zero em subrequests).
// Prefere resultados completos (ok) com menor total; sem nenhum ok, devolve a
// primeira candidata para o resultado carregar o aviso de preço ausente.
function resolveBuyCity<T extends { ok: boolean }>(
  candidates: readonly string[],
  calc: (city: string) => T,
  total: (r: T) => number,
): { city: string; result: T } {
  let chosen: { city: string; result: T } | null = null;
  for (const city of candidates) {
    const result = calc(city);
    if (!chosen || (result.ok && (!chosen.result.ok || total(result) < total(chosen.result)))) {
      chosen = { city, result };
    }
  }
  return chosen!;
}

export const onRequest: PagesFunction<Env> = async ({ request, env }) => {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api/, '') || '/';

  // Cabeçalhos de segurança em TODAS as respostas da API: o _headers do Pages
  // NÃO se aplica a Pages Functions (doc do Cloudflare), então vão aqui, num
  // único objeto Espalhado no json() e no gateError() — nenhuma resposta (200,
  // 400, 404, 429, 502, 503) fica de fora. Não adiciona CORS novo.
  const securityHeaders = {
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
    'referrer-policy': 'no-referrer',
    'cross-origin-resource-policy': 'same-origin',
  };
  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'access-control-allow-origin': '*',
        'cache-control': status >= 400 ? 'no-store' : 'public, s-maxage=60, stale-while-revalidate=300',
        ...securityHeaders,
      },
    });
  const bad = (msg: string, status = 400) => json({ error: msg }, status);

  // Região default do deploy (AODP_SERVER), overridável por request (?server=).
  const serverParam = url.searchParams.get('server');
  if (serverParam !== null && !isAodpServer(serverParam)) return bad('invalid server');
  const server = (serverParam ?? env.AODP_SERVER ?? 'west') as AodpServer;
  if (!isAodpServer(server)) return bad('invalid server');
  const gateError = (status: 429 | 503, message: string) =>
    new Response(JSON.stringify({ error: message }), {
      status,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'access-control-allow-origin': '*',
        'cache-control': 'no-store',
        ...(status === 429 ? { 'retry-after': '60' } : {}),
        ...securityHeaders,
      },
    });

  try {
    const clientIp = request.headers.get('CF-Connecting-IP')?.trim();
    if (!clientIp || !env.API_LIMITER) return gateError(503, 'rate limiter unavailable');

    let limitResponse: Response;
    try {
      limitResponse = await env.API_LIMITER.fetch('https://api-limiter.internal/check', {
        method: 'POST',
        headers: {
          'x-albion-client-ip': clientIp,
          'x-albion-route-class': path === '/rank' ? 'rank' : 'standard',
        },
      });
    } catch {
      return gateError(503, 'rate limiter unavailable');
    }
    if (limitResponse.status === 429) return gateError(429, 'rate limit exceeded');
    if (!limitResponse.ok) return gateError(503, 'rate limiter unavailable');

    if (path === '/') {
      return json({
        service: 'albion-market-api',
        server,
        endpoints: ['/api/search', '/api/prices', '/api/craft', '/api/refine', '/api/flip', '/api/history', '/api/rank', '/api/enchant', '/api/gold', '/api/journals', '/api/transmute', '/api/foundry', '/api/faction'],
      });
    }

    // Comprar pronto vs. craftar, por nível de encantamento (use o id base ou qualquer @n/LEVELn).
    if (path === '/enchant') {
      const itemParam = url.searchParams.get('item') ?? '';
      const baseId = itemParam.replace(/@\d+$/, '');
      if (!baseId || !getItem(baseId)) return bad('unknown item', 404);
      const buyMode = url.searchParams.get('buyMode') === 'order' ? 'order' : 'instant';
      const rrr = clamp(num(url.searchParams.get('rrr'), 0.152), 0, 0.6);

      const family = enchantFamilyIds(baseId);
      const ids = new Set<string>(family);
      for (const fid of family) {
        const recipe = getRecipe(fid);
        if (!recipe) continue;
        for (const option of recipeOptions(recipe)) {
          for (const r of option.resources) ids.add(r.id);
        }
      }
      const prices = await fetchPrices(server, [...ids], { locations: [...MAIN_CITIES], qualities: [1] });
      const rows = compareEnchants(baseId, prices, { buyMode, rrr });
      // Rows include the base and enchanted recipe materials for the web panel.
      return json({ server, baseId, rows });
    }

    if (path === '/search') {
      const q = url.searchParams.get('q') ?? '';
      if (!isSearchQueryValid(q)) return bad('query too long');
      const localeParam = url.searchParams.get('locale');
      if (localeParam !== null && localeParam !== 'pt' && localeParam !== 'en') return bad('invalid locale');
      const locale = (localeParam ?? 'en') as 'pt' | 'en';
      const limit = clamp(num(url.searchParams.get('limit'), 12), 1, 30);
      if (!q.trim()) return json({ results: [] });
      return json({ results: searchItems(q, { locale, limit }) });
    }

    if (path === '/gold') {
      // padrão 8 dias: cobre a janela semanal da aba do ouro
      const days = clamp(num(url.searchParams.get('days'), 8), 1, 31);
      const prices = await fetchGold(server, days);
      return json({ server, prices });
    }

    if (path === '/prices') {
      const items = parseCommaList(url.searchParams.get('items'), MAX_PRICE_ITEMS, isMarketItemId);
      if (items === null) return bad('invalid items');
      if (!items.length) return bad('missing items');
      const locations = parseLocations(url.searchParams.get('locations'));
      if (locations === null) return bad('invalid locations');
      const qualities = parseQualities(url.searchParams.get('qualities'));
      if (qualities === null) return bad('invalid qualities');
      const prices = await fetchPrices(server, items, { locations, qualities: qualities.length ? qualities : [1] });
      return json({ server, prices });
    }

    if (path === '/craft') {
      const itemId = url.searchParams.get('item') ?? '';
      const item = getItem(itemId);
      const recipe = getRecipe(itemId);
      if (!item) return bad('unknown item', 404);
      if (!recipe) return json({ item, recipe: null, error: 'no-recipe' });

      const buyCityParam = url.searchParams.get('buyCity') || 'Caerleon';
      // buyCity aceita 'best' (eleição da cidade com menor custo total de
      // materiais; Caerleon/Black Market ficam fora salvo risky=1) ou qualquer
      // MAIN_CITIES. sellCity aceita 'best' (melhor cidade de venda; mesmo
      // check de risco) ou qualquer MAIN_CITIES.
      const sellCityParam = url.searchParams.get('sellCity') || 'Black Market';
      const sellCityBest = sellCityParam === 'best';
      if (!sellCityBest && !isMainCity(sellCityParam)) return bad('invalid city');
      const risky = url.searchParams.get('risky') === '1';
      if (buyCityParam !== 'best' && !isMainCity(buyCityParam)) return bad('invalid city');
      const buyMode = url.searchParams.get('buyMode') === 'order' ? 'order' : 'instant';
      // sellMode: como o crafter se desfaz do output — 'instant' (vende para
      // buy orders, padrão histórico) ou 'order' (coloca sell order).
      const sellMode = url.searchParams.get('sellMode') === 'order' ? 'order' : 'instant';
      const salesTaxPct = clamp(num(url.searchParams.get('salesTax'), 8), 0, 25);
      const setupFeePct = clamp(num(url.searchParams.get('setupFee'), 2.5), 0, 10);
      const rrr = clamp(num(url.searchParams.get('rrr'), 0.152), 0, 0.6);

      const ids = [...new Set([...recipeOptions(recipe).flatMap((option) => option.resources.map((r) => r.id)), itemId])];
      // 5 qualidades: insumos só existem em q1, mas o OUTPUT pode ter preço
      // vivo apenas em qualidade maior — sem isso o fallback de qualidade do
      // calcCraft/bestSellCity fica morto ("no safe sell city" com preço existente).
      const prices = await fetchPrices(server, ids, { locations: [...MAIN_CITIES], qualities: [1, 2, 3, 4, 5] });
      const sellCity = sellCityBest
        ? bestSellCity(prices, [itemId], sellMode, { includeRisky: risky })?.city ?? null
        : sellCityParam;
      if (!sellCity) return bad('no safe sell city with price');
      const buyCandidates = buyCityParam === 'best' ? safeBuyCities([...MAIN_CITIES], risky) : [buyCityParam];
      const { city: buyCity, result } = resolveBuyCity(
        buyCandidates,
        (city) => calcCraft({ itemId, recipe, prices, buyCity: city, sellCity, settings: { rrr, buyMode, sellMode, salesTaxPct, setupFeePct } }),
        (r) => r.totalCost,
      );
      const selectedRecipe = result.selectedRecipe ?? recipe;
      const displayRecipe = {
        ...selectedRecipe,
        resources: expandRecipeTree(itemId, 4, selectedRecipe),
      };
      if (!result.ok) return json({ server, item, recipe: displayRecipe, result });
      const cheapest = cheapestCityFor(selectedRecipe, prices, buyMode);
      return json({ server, item, recipe: displayRecipe, buyCity, sellCity, result, cheapest });
    }

    if (path === '/refine') {
      const itemId = url.searchParams.get('item') ?? '';
      const item = getItem(itemId);
      const recipe = getRecipe(itemId);
      if (!item || !/^T[2-8]_(?:PLANKS|CLOTH|STONEBLOCK|LEATHER|METALBAR)(?:_LEVEL[1-4]@[1-4])?$/.test(itemId)) {
        return bad('unknown refining item', 404);
      }
      if (!recipe) return json({ server, item, recipe: null, error: 'no-recipe' });

      const buyCityParam = url.searchParams.get('buyCity') || 'Caerleon';
      const sellCityParam = url.searchParams.get('sellCity') || 'Black Market';
      const sellCityBest = sellCityParam === 'best';
      const refineCity = url.searchParams.get('refineCity') || 'Thetford';
      if (buyCityParam !== 'best' && !isMainCity(buyCityParam)) return bad('invalid city');
      if (!isMainCity(refineCity)) return bad('invalid city');
      if (!sellCityBest && !isMainCity(sellCityParam)) return bad('invalid city');
      const risky = url.searchParams.get('risky') === '1';
      const buyMode = url.searchParams.get('buyMode') === 'order' ? 'order' : 'instant';
      const salesTaxPct = clamp(num(url.searchParams.get('salesTax'), 8), 0, 25);
      const setupFeePct = clamp(num(url.searchParams.get('setupFee'), 2.5), 0, 10);
      const rrr = clamp(num(url.searchParams.get('rrr'), 0.152), 0, 0.6);
      const stationFeePerAction = clamp(num(url.searchParams.get('stationFee'), 0), 0, 1_000_000_000);
      const ids = [...new Set([...recipeOptions(recipe).flatMap((option) => option.resources.map((r) => r.id)), itemId])];
      const prices = await fetchPrices(server, ids, { locations: [...MAIN_CITIES], qualities: [1] });
      const sellCity = sellCityBest
        ? bestSellCity(prices, [itemId], 'instant', { includeRisky: risky })?.city ?? null
        : sellCityParam;
      if (!sellCity) return bad('no safe sell city with price');
      const buyCandidates = buyCityParam === 'best' ? safeBuyCities([...MAIN_CITIES], risky) : [buyCityParam];
      const { city: buyCity, result } = resolveBuyCity(
        buyCandidates,
        (city) => calcRefining({
          itemId, recipe, prices, buyCity: city, sellCity,
          settings: { rrr, buyMode, salesTaxPct, setupFeePct }, stationFeePerAction,
        }),
        (r) => r.totalCost,
      );
      const selectedRecipe = result.selectedRecipe ?? recipe;
      const displayRecipe = { ...selectedRecipe, resources: expandRecipeTree(itemId, 4, selectedRecipe) };
      if (!result.ok) return json({ server, item, recipe: displayRecipe, result });
      const cheapest = cheapestCityFor(selectedRecipe, prices, buyMode);
      return json({ server, item, recipe: displayRecipe, buyCity, sellCity, refineCity, result, cheapest });
    }

    if (path === '/flip') {
      const itemId = url.searchParams.get('item') ?? '';
      if (!itemId) return bad('missing item');
      if (!isMarketItemId(itemId)) return bad('invalid item');
      const salesTaxPct = clamp(num(url.searchParams.get('salesTax'), 8), 0, 25);
      const setupFeePct = clamp(num(url.searchParams.get('setupFee'), 2.5), 0, 10);
      const prices = await fetchPrices(server, [itemId], { locations: [...MAIN_CITIES], qualities: [1] });
      const best = calcBestFlip({ prices, settings: { salesTaxPct, setupFeePct } });
      return json({ server, item: itemId, prices, best });
    }

    if (path === '/rank') {
      // Mass scan of the market universe (flip: instant buy → instant sell).
      // Chunk count is bounded by maxItems + chunkSize: free Workers/Pages allow
      // ~50 subrequests — maxItems 1200 @ chunk 200 = ~6 chunks, safe.
      const tierMin = clamp(num(url.searchParams.get('tierMin'), 4), 1, 8);
      const tierMax = clamp(num(url.searchParams.get('tierMax'), 6), tierMin, 8);
      const enchantParams = parseCommaList(url.searchParams.get('enchants'), 4, (value) => /^[0-3]$/.test(value));
      if (enchantParams === null) return bad('invalid enchants');
      // grupos do filtro de categoria (chips da UI) — classificação vive no core
      const groupParams = parseCommaList(url.searchParams.get('groups'), RANK_GROUPS.length, (value) => RANK_GROUPS.some((g) => g.key === value));
      if (groupParams === null) return bad('invalid groups');
      const enchants = enchantParams.map(Number);
      const maxItems = clamp(num(url.searchParams.get('maxItems'), 1200), 1, 1500);
      // quality 1-5 ou 'all' (1-5 num scan só — o site filtra qualidade no cliente)
      const qualityParam = url.searchParams.get('quality') || '1';
      const quality: number | 'all' = qualityParam === 'all' ? 'all' : clamp(num(qualityParam, 1), 1, 5);
      const sellCity = url.searchParams.get('sellCity') || 'Black Market';
      if (sellCity !== 'best' && !isMainCity(sellCity)) return bad('invalid sell city');
      // escopo de cidades do flip: safe = sem Caerleon/BM; all = tudo;
      // risky = venda só em Caerleon/BM (o bot usa sellCity explícita + safe)
      const sellScopeParam = url.searchParams.get('sellScope') || 'safe';
      if (sellScopeParam !== 'safe' && sellScopeParam !== 'all' && sellScopeParam !== 'risky') return bad('invalid sellScope');
      const sellScope = sellScopeParam;
      const salesTaxPct = clamp(num(url.searchParams.get('salesTax'), 8), 0, 25);
      const setupFeePct = clamp(num(url.searchParams.get('setupFee'), 2.5), 0, 10);
      // topN alto: o site ordena/filtra categoria e qualidade NO CLIENTE sobre
      // o resultado completo — cortar no servidor quebraria os chips de categoria
      const topN = clamp(num(url.searchParams.get('topN'), 100), 1, 2000);
      const sortBy = url.searchParams.get('sort') === 'profit' ? ('profit' as const) : ('profitPct' as const);
      const result = await rankOpportunities({
        server, minTier: tierMin, maxTier: tierMax,
        enchants: enchants.length ? enchants : undefined,
        matchItem: rankGroupPredicate(groupParams),
        excludeCategories: ['furniture', 'vanity', 'farming'],
        maxItems, quality, sellCity, sellScope, salesTaxPct, setupFeePct, topN, sortBy,
      });
      return json(result);
    }

    if (path === '/journals') {
      // Lucro de diário de trabalhador: mesmas regras do JournalsPanel (lootlist
      // do dump, custo mercado x NPC, venda do journal cheio). sellCity aceita 'best'.
      const typeKey = url.searchParams.get('type') || 'wood';
      if (!getJournalType(typeKey)) return bad('invalid journal type');
      const tier = clamp(num(url.searchParams.get('tier'), 4), 2, 8);
      const yieldPct = clamp(num(url.searchParams.get('yield'), 100), 1, 400);
      // buyCity ausente = a API elege a cidade mais barata do diário vazio.
      const buyCityParam = url.searchParams.get('buyCity');
      const sellCityParam = url.searchParams.get('sellCity') || 'best';
      const sellCityBest = sellCityParam === 'best';
      if ((buyCityParam && !isMainCity(buyCityParam)) || (!sellCityBest && !isMainCity(sellCityParam))) return bad('invalid city');
      const risky = url.searchParams.get('risky') === '1';
      const buyMode = url.searchParams.get('buyMode') === 'order' ? 'order' : 'instant';
      const sellMode = url.searchParams.get('sellMode') === 'instant' ? 'instant' : 'order';
      const salesTaxPct = clamp(num(url.searchParams.get('salesTax'), 8), 0, 25);
      const setupFeePct = clamp(num(url.searchParams.get('setupFee'), 2.5), 0, 10);

      const ids = journalPriceIds(getJournalType(typeKey)!, tier);
      const prices = await fetchPrices(server, ids, { locations: [...MAIN_CITIES], qualities: [1] });
      const fullId = ids[1]; // [empty, full, ...loot] — ver journalPriceIds
      const sellCity = sellCityBest
        ? bestSellCity(prices, [fullId], sellMode, { includeRisky: risky })?.city ?? null
        : sellCityParam;
      if (!sellCity) return bad('no safe sell city with price');
      // eleição da cidade de compra usa o mesmo check de risco da venda:
      // Caerleon/Black Market fora salvo risky=1 (safeBuyCities).
      const buyCandidates = buyCityParam ? [buyCityParam] : safeBuyCities([...MAIN_CITIES], risky);
      const { city: buyCity, result } = resolveBuyCity(
        buyCandidates,
        (city) => calcJournal({
          typeKey, tier, yieldPct, buyCity: city, sellCity, buyMode, sellMode,
          salesTaxPct, setupFeePct, prices,
        }),
        (r) => r.journalCost,
      );
      return json({ server, type: typeKey, tier, buyCity, sellCity, result });
    }

    if (path === '/transmute') {
      // Transmutação de recursos: caminho mais barato por Dijkstra (mesma regra
      // do TransmutePanel); taxa da estação do dono em prata por 100 de nutrição
      // (o número que o jogo mostra — o core converte por itemvalue do output).
      const resourceParam = url.searchParams.get('resource') || 'ore';
      const RESOURCES = ['fiber', 'wood', 'hide', 'ore', 'stone'] as const;
      if (!(RESOURCES as readonly string[]).includes(resourceParam)) return bad('invalid resource');
      const fromTier = clamp(num(url.searchParams.get('fromTier'), 5), 4, 8);
      const toTier = clamp(num(url.searchParams.get('toTier'), 6), 4, 8);
      const fromEnch = clamp(num(url.searchParams.get('fromEnch'), 0), 0, 4);
      const toEnch = clamp(num(url.searchParams.get('toEnch'), 0), 0, 4);
      const quantity = clamp(num(url.searchParams.get('quantity'), 100), 1, 1_000_000);
      const stationFee = clamp(num(url.searchParams.get('stationFee'), 0), 0, 1_000_000);
      // buyCity ausente = a API elege a cidade mais barata do recurso de origem.
      const buyCityParam = url.searchParams.get('buyCity');
      const sellCityParam = url.searchParams.get('sellCity') || 'best';
      const sellCityBest = sellCityParam === 'best';
      if ((buyCityParam && !isMainCity(buyCityParam)) || (!sellCityBest && !isMainCity(sellCityParam))) return bad('invalid city');
      const risky = url.searchParams.get('risky') === '1';
      const buyMode = url.searchParams.get('buyMode') === 'order' ? 'order' : 'instant';
      const sellMode = url.searchParams.get('sellMode') === 'instant' ? 'instant' : 'order';
      const salesTaxPct = clamp(num(url.searchParams.get('salesTax'), 8), 0, 25);
      const setupFeePct = clamp(num(url.searchParams.get('setupFee'), 2.5), 0, 10);

      const plan = planTransmute(resourceParam as (typeof RESOURCES)[number], fromTier, fromEnch, toTier, toEnch);
      const prices = await fetchPrices(server, [plan.sourceId, plan.targetId], { locations: [...MAIN_CITIES], qualities: [1] });
      const sellCity = sellCityBest
        ? bestSellCity(prices, [plan.targetId], sellMode, { includeRisky: risky })?.city ?? null
        : sellCityParam;
      if (!sellCity) return bad('no safe sell city with price');
      // eleição da cidade de compra usa o mesmo check de risco da venda:
      // Caerleon/Black Market fora salvo risky=1 (safeBuyCities).
      const buyCandidates = buyCityParam ? [buyCityParam] : safeBuyCities([...MAIN_CITIES], risky);
      const { city: buyCity, result } = resolveBuyCity(
        buyCandidates,
        (city) => calcTransmute({
          plan, quantity, buyCity: city, sellCity, buyMode, sellMode,
          salesTaxPct, setupFeePct, stationFeePer100Nutrition: stationFee, prices,
        }),
        (r) => r.totalCost,
      );
      return json({ server, plan, buyCity, sellCity, result });
    }

    if (path === '/foundry') {
      // Artifact Foundry / Antiquarian's Den / mounts de guerra (mesma regra do
      // FoundryPanel): rotas da foundry.json para o item alvo.
      const targetId = url.searchParams.get('item') ?? '';
      const quantity = clamp(num(url.searchParams.get('quantity'), 1), 1, 1_000_000);
      // buyCity ausente = a API elege a cidade mais barata entre as rotas.
      const buyCityParam = url.searchParams.get('buyCity');
      const sellCityParam = url.searchParams.get('sellCity') || 'Caerleon';
      const sellCityBest = sellCityParam === 'best';
      if ((buyCityParam && !isMainCity(buyCityParam)) || (!sellCityBest && !isMainCity(sellCityParam))) return bad('invalid city');
      const risky = url.searchParams.get('risky') === '1';
      const buyMode = url.searchParams.get('buyMode') === 'order' ? 'order' : 'instant';
      const sellMode = url.searchParams.get('sellMode') === 'instant' ? 'instant' : 'order';
      const salesTaxPct = clamp(num(url.searchParams.get('salesTax'), 8), 0, 25);
      const setupFeePct = clamp(num(url.searchParams.get('setupFee'), 2.5), 0, 10);
      if (!getItem(targetId) || !getFoundryItem(targetId)) return bad('unknown foundry item', 404);

      const prices = await fetchPrices(server, foundryPriceIds(targetId), { locations: [...MAIN_CITIES], qualities: [1] });
      const sellCity = sellCityBest
        ? bestSellCity(prices, [targetId], sellMode, { includeRisky: risky })?.city ?? null
        : sellCityParam;
      if (!sellCity) return bad('no safe sell city with price');
      // eleição da cidade de compra usa o mesmo check de risco da venda:
      // Caerleon/Black Market fora salvo risky=1 (safeBuyCities).
      const buyCandidates = buyCityParam ? [buyCityParam] : safeBuyCities([...MAIN_CITIES], risky);
      const { city: buyCity, result } = resolveBuyCity(
        buyCandidates,
        (city) => calcFoundry({
          targetId, quantity, buyCity: city, sellCity, buyMode, sellMode, salesTaxPct, setupFeePct, prices,
        }),
        (r) => r.bestCost,
      );
      return json({ server, item: targetId, buyCity, sellCity, result });
    }

    if (path === '/faction') {
      // Lojas de facção das cidades: valor de prata do Favor. Sem cidade — o
      // cálculo elege a melhor cidade de venda por item (bestSellCity) e a
      // referência de conversão é a Energia Sugada (150 Favor = 1 SE).
      const risky = url.searchParams.get('risky') === '1';
      const sellMode = url.searchParams.get('sellMode') === 'order' ? 'order' : 'instant';
      const salesTaxPct = clamp(num(url.searchParams.get('salesTax'), 8), 0, 25);
      const setupFeePct = clamp(num(url.searchParams.get('setupFee'), 2.5), 0, 10);
      const prices = await fetchPrices(server, factionPriceIds(), { locations: [...MAIN_CITIES], qualities: [1] });
      const result = calcFaction({ prices, sellMode, salesTaxPct, setupFeePct, includeRisky: risky });
      return json({ server, sellMode, result });
    }

    if (path === '/history') {
      const itemId = url.searchParams.get('item') ?? '';
      if (!itemId) return bad('missing item');
      if (!isMarketItemId(itemId)) return bad('invalid item');
      const days = clamp(num(url.searchParams.get('days'), 14), 1, 30);
      const ts = num(url.searchParams.get('timeScale'), 24);
      const timeScale = (ts === 1 || ts === 6 ? ts : 24) as 1 | 6 | 24;
      const locations = parseLocations(url.searchParams.get('locations'));
      if (locations === null) return bad('invalid locations');
      const qualities = parseQualities(url.searchParams.get('qualities'));
      if (qualities === null) return bad('invalid qualities');
      const history = await fetchHistory(server, [itemId], { locations, qualities: qualities.length ? qualities : [1], timeScale, days });
      return json({ server, history });
    }

    return bad(`unknown endpoint ${path}`, 404);
  } catch (err) {
    // Detalhe só no log do servidor — a mensagem do erro cru pode expor
    // caminhos/internals (CodeQL js/stack-trace-exposure).
    console.error(`/api${path} falhou:`, err);
    return json({ error: 'upstream error' }, 502);
  }
};
