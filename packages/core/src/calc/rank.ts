// Mass opportunity ranking ("Oportunidades"): score market items by FLIP profit —
// instant buy in one city, instant sell (against the best live bid) in another.
// No new business rules here: price conventions (unitPrice/livePrice) and taxes
// live in calc/craft.ts. This module only adds batch specifics: universe selection,
// chunked price fetching (AODP throttle + Cloudflare subrequest limits) and scoring.
import type { ItemIndexEntry, MarketPrice } from '../types';
import { ITEMS } from '../items';
import { unitPrice, livePrice, RISKY_SELL_CITIES } from './craft';
import { fetchPrices, MAIN_CITIES, type AodpServer } from '../api';

export interface RankOptions {
  server: AodpServer;
  minTier?: number; // default 4
  maxTier?: number; // default 6
  enchants?: number[]; // default [0]
  categories?: string[]; // keep only these cats (default: all)
  excludeCategories?: string[];
  matchItem?: (item: ItemIndexEntry) => boolean; // predicado extra sobre o item (AND com os filtros acima)
  maxItems?: number; // universe cap in deterministic order (default 1200)
  quality?: number | 'all'; // item quality to scan (1-5, or 'all' = 1-5 com uma entrada por (item, qualidade); default 1)
  cities?: string[]; // scanned cities (default MAIN_CITIES)
  sellCity?: string | 'best'; // sale target; 'best' = max instant-sell across cities (default 'Black Market')
  sellScope?: 'safe' | 'all' | 'risky'; // cidades candidatas: safe = sem Caerleon/BM; all = tudo; risky = só Caerleon/BM na venda (default 'safe')
  salesTaxPct?: number; // default 8
  setupFeePct?: number; // default 2.5
  chunkSize?: number; // item ids per price request (default 200)
  concurrency?: number; // parallel chunk fetches (default 4; keep small for AODP)
  ttlMs?: number; // price cache TTL (default 90s)
  topN?: number; // entries returned (default 100)
  sortBy?: 'profitPct' | 'profit'; // ranking order (default 'profitPct'; 'profit' = net profit absolute)
}

export interface RankEntry {
  itemId: string;
  en: string;
  pt: string;
  tier: number;
  ench: number;
  cat: string;
  quality: number; // qualidade escaneada desta entrada (o scan 'all' gera uma por qualidade com preço vivo)
  buyCity: string;
  buyPrice: number; // instant buy (sell_price_min) at buyCity
  sellCity: string;
  salePrice: number; // instant sale (buy_price_max) at sellCity
  netPrice: number; // after taxes
  profit: number; // per unit
  profitPct: number; // profit / buyPrice
  scannedAt: number | null; // epoch ms do lance de venda usado (frescor do preço do item)
}

export type RankSortBy = 'profitPct' | 'profit';

/** Ranking order: '%' (default, margin) or 'profit' (net profit absolute). */
export function rankComparator(sortBy: RankSortBy = 'profitPct'): (a: RankEntry, b: RankEntry) => number {
  return sortBy === 'profit'
    ? (a, b) => b.profit - a.profit || b.profitPct - a.profitPct || a.itemId.localeCompare(b.itemId)
    : (a, b) => b.profitPct - a.profitPct || b.profit - a.profit || a.itemId.localeCompare(b.itemId);
}

export interface RankResult {
  universeSize: number; // items matching filters, before cap
  scanned: number; // items scored
  chunks: number; // price requests made
  entries: RankEntry[];
  paramsOk: {
    quality: number | 'all';
    sellCity: string;
    sellScope: 'safe' | 'all' | 'risky';
    salesTaxPct: number;
    setupFeePct: number;
    cities: string[];
  };
}

/** Items that can be scored, in deterministic order (tier asc, then id). Any market item qualifies — flips don't need a recipe. */
export function rankUniverse(opts: Pick<RankOptions, 'minTier' | 'maxTier' | 'enchants' | 'categories' | 'excludeCategories' | 'matchItem' | 'maxItems'> = {}): ItemIndexEntry[] {
  const minTier = opts.minTier ?? 4;
  const maxTier = opts.maxTier ?? 6;
  const enchants = new Set(opts.enchants?.length ? opts.enchants : [0]);
  const cats = opts.categories?.length ? new Set(opts.categories) : null;
  const excl = new Set(opts.excludeCategories ?? []);
  const universe = ITEMS.filter(
    (i) =>
      i.tier >= minTier &&
      i.tier <= maxTier &&
      enchants.has(i.ench) &&
      (!cats || cats.has(i.cat)) &&
      !excl.has(i.cat) &&
      (!opts.matchItem || opts.matchItem(i)),
  ).sort((a, b) => a.tier - b.tier || a.id.localeCompare(b.id));
  return universe.slice(0, opts.maxItems ?? 1200);
}

export interface RankGroup {
  key: string;
  cats: string[];
  // cat sozinha não separa recurso de insumo de alquimia (ambas em 'crafting'),
  // então grupos com idPattern refinam por padrão de ID do jogo.
  idPattern?: RegExp;
}

// Recurso bruto ou refinado, com ou sem encantamento: T4_ORE, T6_PLANKS_LEVEL3@3, T8_METALBAR...
const RESOURCE_ID = /^T\d+_(ORE|WOOD|FIBER|HIDE|ROCK|METALBAR|PLANKS|CLOTH|LEATHER|STONEBLOCK)(_LEVEL\d+)?(@\d+)?$/;
// Insumos de alquimia/cozinha que o dump classifica em 'crafting': extratos, molhos, peixe.
const CRAFTING_CONSUMABLE_ID = /^T\d+_(ALCHEMY|FISH|SEAWEED)/;

/** Grupos do filtro de categoria do scan de oportunidades (chips da UI / param `groups` de /api/rank). */
export const RANK_GROUPS: readonly RankGroup[] = [
  { key: 'weapons', cats: ['weapons'] },
  { key: 'armor', cats: ['armors', 'head', 'shoes', 'offhands'] },
  { key: 'accessory', cats: ['bags', 'capes'] },
  { key: 'resource', cats: ['crafting', 'resource'], idPattern: RESOURCE_ID },
  { key: 'tool', cats: ['gathering'] },
  { key: 'consumable', cats: ['consumables', 'crafting'], idPattern: CRAFTING_CONSUMABLE_ID },
  { key: 'artefact', cats: ['artefacts'] },
  { key: 'mount', cats: ['mounts'] },
  { key: 'magical', cats: ['magical'] },
  { key: 'other', cats: ['other'] },
];

/** Predicado OR dos grupos selecionados; sem grupos = undefined (tudo passa). */
export function rankGroupPredicate(keys: string[]): ((item: ItemIndexEntry) => boolean) | undefined {
  const selected = RANK_GROUPS.filter((g) => keys.includes(g.key));
  if (!selected.length) return undefined;
  return (item) =>
    selected.some((g) => g.cats.includes(item.cat) && (!g.idPattern || g.idPattern.test(item.id)));
}

/**
 * Score ONE item against its price rows: best instant-buy city → best instant-sell
 * city (never the same city — that spread is the tax, not a flip). Exported pure so
 * tests can feed fictional prices with known results.
 */
export function scoreFlipItem(
  item: ItemIndexEntry,
  prices: MarketPrice[],
  opts: { quality: number } & Required<Pick<RankOptions, 'sellCity' | 'sellScope' | 'salesTaxPct' | 'setupFeePct'>>,
): RankEntry | null {
  const rows = prices.filter((p) => p.item_id === item.id && p.quality === opts.quality && livePrice(p));
  // Escopo de cidades (mesmo espírito de safeBuyCities/RISKY_SELL_CITIES dos
  // demais painéis): 'safe' tira Caerleon/Black Market dos DOIS lados; 'all'
  // libera tudo (BM nunca compra — mercado só paga itens); 'risky' restringe a
  // venda a Caerleon/BM e libera a compra. Cidade de venda explícita vale
  // sempre — escolher é optar; o escopo governa só o lado da compra.
  const risky = new Set<string>(RISKY_SELL_CITIES);
  let best: { buy: MarketPrice; sell: MarketPrice; buyPrice: number; salePrice: number } | null = null;
  for (const sell of rows) {
    if (opts.sellCity !== 'best' && sell.city !== opts.sellCity) continue;
    if (opts.sellCity === 'best' && opts.sellScope === 'safe' && risky.has(sell.city)) continue;
    if (opts.sellCity === 'best' && opts.sellScope === 'risky' && !risky.has(sell.city)) continue;
    const salePrice = unitPrice(sell, 'instant', 'sell');
    if (salePrice <= 0) continue;
    for (const buy of rows) {
      if (buy.city === sell.city) continue;
      if (buy.city === 'Black Market') continue;
      if (opts.sellScope === 'safe' && buy.city === 'Caerleon') continue;
      const buyPrice = unitPrice(buy, 'instant', 'buy');
      if (buyPrice <= 0) continue;
      if (!best || salePrice - buyPrice > best.salePrice - best.buyPrice) best = { buy, sell, buyPrice, salePrice };
    }
  }
  if (!best) return null;

  const netPrice = best.salePrice * (1 - opts.salesTaxPct / 100) * (1 - opts.setupFeePct / 100);
  // frescor = data do lance exato usado na venda ('0000' do dump = sentinela velha → null)
  const parsed = Date.parse(best.sell.buy_price_max_date + 'Z');
  return {
    itemId: item.id, en: item.en, pt: item.pt,
    tier: item.tier, ench: item.ench, cat: item.cat,
    quality: opts.quality,
    buyCity: best.buy.city, buyPrice: best.buyPrice,
    sellCity: best.sell.city, salePrice: best.salePrice,
    netPrice,
    profit: netPrice - best.buyPrice,
    profitPct: (netPrice - best.buyPrice) / best.buyPrice,
    scannedAt: Number.isFinite(parsed) ? parsed : null,
  };
}

/** Scores the fetched price rows (grouped by item id) against the universe — pure, offline-testable. One entry per (item, qualidade) com preço vivo; 'all' varre 1-5. */
export function scoreFlipUniverse(
  universe: ItemIndexEntry[],
  byId: Map<string, MarketPrice[]>,
  opts: { quality: number | 'all' } & Required<Pick<RankOptions, 'sellCity' | 'sellScope' | 'salesTaxPct' | 'setupFeePct'>>,
): RankEntry[] {
  const qualityList = opts.quality === 'all' ? [1, 2, 3, 4, 5] : [opts.quality];
  const scored: RankEntry[] = [];
  for (const item of universe) {
    for (const q of qualityList) {
      const entry = scoreFlipItem(item, byId.get(item.id) ?? [], {
        quality: q, sellCity: opts.sellCity, sellScope: opts.sellScope, salesTaxPct: opts.salesTaxPct, setupFeePct: opts.setupFeePct,
      });
      if (entry) scored.push(entry);
    }
  }
  return scored;
}

export async function rankOpportunities(opts: RankOptions): Promise<RankResult> {
  const cities = opts.cities?.length ? opts.cities : [...MAIN_CITIES];
  const quality = opts.quality ?? 1;
  // 'all' busca as 5 qualidades numa tacada só (mesmos chunks, resposta maior)
  const qualityList = quality === 'all' ? [1, 2, 3, 4, 5] : [quality];
  const sellCity = opts.sellCity ?? 'Black Market';
  const sellScope = opts.sellScope ?? 'safe';
  const salesTaxPct = opts.salesTaxPct ?? 8;
  const setupFeePct = opts.setupFeePct ?? 2.5;
  const chunkSize = Math.max(1, opts.chunkSize ?? 200);
  const concurrency = Math.max(1, opts.concurrency ?? 4);
  const topN = Math.max(1, opts.topN ?? 100);

  const universe = rankUniverse(opts);
  const ids = universe.map((i) => i.id);

  const chunksCount = Math.ceil(ids.length / chunkSize);
  const byId = new Map<string, MarketPrice[]>();
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < chunksCount) {
      const idx = next++;
      const c = ids.slice(idx * chunkSize, (idx + 1) * chunkSize);
      for (const p of await fetchPrices(opts.server, c, { locations: cities, qualities: qualityList, ttlMs: opts.ttlMs })) {
        const arr = byId.get(p.item_id);
        if (arr) arr.push(p);
        else byId.set(p.item_id, [p]);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, chunksCount) }, worker));

  const scored = scoreFlipUniverse(universe, byId, { quality, sellCity, sellScope, salesTaxPct, setupFeePct });
  // 'profit' ranking needs the FULL universe sorted, before the topN slice —
  // a top-100 by % misses high-absolute-profit items with expensive prices.
  scored.sort(rankComparator(opts.sortBy));

  return {
    universeSize: universe.length,
    scanned: scored.length,
    chunks: chunksCount,
    entries: scored.slice(0, topN),
    paramsOk: { quality, sellCity, sellScope, salesTaxPct, setupFeePct, cities },  };
}
