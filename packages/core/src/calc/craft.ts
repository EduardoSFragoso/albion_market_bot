// Craft cost & profit calculator.
// Conventions:
//   - Instant buy  -> pay the cheapest offer  (sell_price_min)
//   - Buy order fill -> fill the highest bid  (buy_price_max)
//   - Instant sell -> match the highest bid   (buy_price_max)
//   - Sell order   -> match the cheapest offer(sell_price_min)
//   - Resource Return Rate (RRR) reduces average inputs per craft over many crafts.
import type { Recipe, MarketPrice } from '../types';
import { getRecipe, recipeOptions } from '../items';

export type PriceMode = 'instant' | 'order';

export interface CraftSettings {
  rrr: number; // 0..0.5, e.g. 0.152 base, 0.248 bonus city, 0.435 Caerleon
  buyMode: PriceMode; // how the crafter acquires materials
  sellMode?: PriceMode; // how the crafter disposes of the output (default 'instant' = sell to buy orders)
  salesTaxPct: number; // 8 base / 4 premium
  setupFeePct: number; // 2.5 base / 1.5 premium
  returnRateOnByproducts?: boolean; // legacy, unused
}

export const RRR_PRESETS = {
  base: 0.152,
  bonusCity: 0.248,
  caerleon: 0.435,
} as const;

/** Applies Albion's +59 production bonus from Focus to a base resource return rate. */
export function resourceReturnRateWithFocus(rrr: number): number {
  if (!Number.isFinite(rrr) || rrr < 0 || rrr >= 1) throw new RangeError('invalid resource return rate');
  const productionBonus = rrr / (1 - rrr);
  const focusedBonus = productionBonus + 0.59;
  return focusedBonus / (1 + focusedBonus);
}

/** Craft actions needed to produce at least the requested number of output items. */
export function craftActionsForQuantity(quantity: number, amountPerCraft: number): number {
  if (!Number.isFinite(quantity) || quantity < 1 || !Number.isFinite(amountPerCraft) || amountPerCraft < 1) {
    throw new RangeError('invalid craft quantity');
  }
  return Math.ceil(quantity / amountPerCraft);
}

export const SALES_TAX = { base: 8, premium: 4 } as const;
export const SETUP_FEE = { base: 2.5, premium: 1.5 } as const;

function unitPrice(p: MarketPrice | undefined, mode: PriceMode, side: 'buy' | 'sell'): number {
  if (!p) return 0;
  if (side === 'buy') return mode === 'instant' ? p.sell_price_min : p.buy_price_max;
  return mode === 'instant' ? p.buy_price_max : p.sell_price_min;
}

export interface BestSellCity {
  city: string;
  unitPrice: number;
}

/** PvP risk zones excluded from "best sell city" by default (opt-in via includeRisky). */
export const RISKY_SELL_CITIES = ['Caerleon', 'Black Market'] as const;

/**
 * Candidate cities for a "best buy city" election (buyCity=best on /api/craft
 * and /api/refine, and the auto-election on /api/journals, /api/transmute and
 * /api/foundry). Same PvP-risk rule as bestSellCity — Caerleon stays out unless
 * includeRisky — except Black Market, which NEVER qualifies for buying: the
 * market only pays for items, it has no sell offers to buy from (same rule as
 * cheapestCityFor and calcCraft's fallback, which always skip it on the buy side).
 */
export function safeBuyCities(cities: readonly string[], includeRisky: boolean): string[] {
  const blocked = new Set<string>(RISKY_SELL_CITIES);
  if (includeRisky) blocked.delete('Caerleon');
  return cities.filter((c) => !blocked.has(c));
}

/**
 * Best city to sell an output item, chosen over price rows the caller already
 * fetched (pass all MAIN_CITIES). Same sell-side semantics as the calculators:
 * instant = sell into the highest buy order, order = sell at the lowest ask.
 * Prefers quality 1; falls back to other qualities only when none has a live
 * price. Zero/dead rows never win. Risky cities (Caerleon, Black Market) are
 * skipped unless opts.includeRisky.
 */
export function bestSellCity(
  prices: MarketPrice[],
  itemIds: string[],
  mode: PriceMode = 'instant',
  opts: { includeRisky?: boolean } = {},
): BestSellCity | null {
  const risky = opts.includeRisky ? null : new Set<string>(RISKY_SELL_CITIES);
  const ids = new Set(itemIds);
  let best: BestSellCity | null = null;
  let fallback: BestSellCity | null = null;
  for (const p of prices) {
    if (!ids.has(p.item_id) || !livePrice(p) || risky?.has(p.city)) continue;
    const unit = unitPrice(p, mode, 'sell');
    if (unit <= 0) continue;
    if (p.quality === 1) {
      if (!best || unit > best.unitPrice) best = { city: p.city, unitPrice: unit };
    } else if (!fallback || unit > fallback.unitPrice) {
      fallback = { city: p.city, unitPrice: unit };
    }
  }
  return best ?? fallback;
}

export interface CraftResult {
  ok: boolean;
  reason?: string;
  outputId: string;
  selectedRecipe?: Recipe;
  amountPerCraft: number;
  materials: Array<{
    id: string;
    countPerCraft: number;
    effectiveCount: number; // after RRR
    unitPrice: number;
    cost: number;
    missingPrice: boolean;
    usedCity?: string;
    fallbackCity?: string; // set when buyCity had no live price and another city was used
  }>;
  materialCost: number; // materials for one craft action/batch after RRR
  totalCost: number; // materials + fixed recipe silver for one craft action/batch
  salePrice: number; // per unit (instant sell vs sell order)
  revenue: number; // salePrice * amount * (1 - salesTax)
  profit: number; // revenue - totalCost
  profitPctOfCost: number;
  missingCities: string[];
  missingSalePrice?: boolean;
}

/** Expected inputs after the recipe-specific return cap and the selected RRR. */
export function effectiveResourceCount(resource: Recipe['resources'][number], rrr: number): number {
  const returned = Math.min(resource.count * rrr, resource.maxReturnAmount ?? Infinity);
  return Math.max(0, resource.count - returned);
}

export interface CraftCalcArgs {
  itemId: string;
  recipe?: Recipe;
  prices: Array<MarketPrice>; // all locations & quality=1 for the ingredient + output ids
  buyCity: string;
  sellCity: string;
  settings: CraftSettings;
}

export function calcCraft(args: CraftCalcArgs): CraftResult {
  const { itemId, prices, buyCity, sellCity, settings } = args;
  const sellMode = settings.sellMode ?? 'instant';
  const recipe = args.recipe ?? getRecipe(itemId);
  if (!recipe) {
    return { ok: false, reason: 'no-recipe', outputId: itemId, amountPerCraft: 1, materials: [], materialCost: 0, totalCost: 0, salePrice: 0, revenue: 0, profit: 0, profitPctOfCost: 0, missingCities: [] };
  }

  const outs = prices.filter((p) => p.item_id === itemId && p.city === sellCity);
  const outPrice = outs.find((p) => p.quality === 1 && livePrice(p) && unitPrice(p, sellMode, 'sell') > 0)
    ?? outs.find((p) => livePrice(p) && unitPrice(p, sellMode, 'sell') > 0);

  const evaluate = (candidate: Recipe): { recipe: Recipe; materials: CraftResult['materials']; missingCities: string[]; materialCost: number; totalCost: number; unitCost: number } => {
    const missingCities: string[] = [];
    const materials = candidate.resources.map((r) => {
      const candidates = prices.filter((p) => p.item_id === r.id && p.city === buyCity);
      let p = candidates.find((x) => x.quality === 1 && livePrice(x));
      if (!p) p = candidates.find((x) => livePrice(x));
      let fallbackCity: string | undefined;

      // fallback: if buyCity has no live price, use the cheapest live price in any other city
      // (prevents silently computing a 0 cost with inflated profit)
      if (!p || unitPrice(p, settings.buyMode, 'buy') <= 0) {
        const others = prices
          .filter((x) => x.item_id === r.id && x.city !== 'Black Market' && livePrice(x))
          .map((x) => ({ x, u: unitPrice(x, settings.buyMode, 'buy') }))
          .filter((o) => o.u > 0)
          .sort((a, b) => a.u - b.u);
        if (others.length) {
          p = others[0].x;
          fallbackCity = p.city;
        }
      }

      const unit = unitPrice(p, settings.buyMode, 'buy');
      if (!p || unit <= 0) missingCities.push(r.id);
      return {
        id: r.id,
        countPerCraft: r.count,
        effectiveCount: effectiveResourceCount(r, settings.rrr),
        unitPrice: unit,
        cost: unit * effectiveResourceCount(r, settings.rrr),
        missingPrice: !p || unit <= 0,
        usedCity: p?.city,
        fallbackCity,
      };
    });
    const materialCost = materials.reduce((s, m) => s + m.cost, 0);
    const totalCost = materialCost + candidate.silver;
    return {
      recipe: candidate,
      materials,
      missingCities,
      materialCost,
      totalCost,
      unitCost: totalCost / (candidate.amount || 1),
    };
  };

  const choice = recipeOptions(recipe).map(evaluate).reduce((best, candidate) =>
    candidate.missingCities.length < best.missingCities.length ||
    (candidate.missingCities.length === best.missingCities.length && candidate.unitCost < best.unitCost)
      ? candidate
      : best,
  );
  const { selectedRecipe, materials, missingCities, materialCost, totalCost } = {
    selectedRecipe: choice.recipe,
    materials: choice.materials,
    missingCities: choice.missingCities,
    materialCost: choice.materialCost,
    totalCost: choice.totalCost,
  };
  const salePrice = unitPrice(outPrice, sellMode, 'sell');
  const missingSalePrice = salePrice <= 0;
  // revenue applies both taxes, matching the flip calculator and the bot's /lucro
  // (sales tax 8%/4% + order setup fee 2.5%/1.5%) — see user spec.
  const revenue = salePrice * selectedRecipe.amount * (1 - settings.salesTaxPct / 100) * (1 - settings.setupFeePct / 100);
  const profit = revenue - totalCost;

  return {
    ok: missingCities.length === 0 && !missingSalePrice,
    ...((missingCities.length > 0 || missingSalePrice) ? { reason: 'missing-price' } : {}),
    outputId: itemId,
    selectedRecipe,
    amountPerCraft: selectedRecipe.amount,
    materials,
    materialCost,
    totalCost,
    salePrice,
    revenue,
    profit,
    profitPctOfCost: totalCost > 0 ? profit / totalCost : 0,
    missingCities,
    missingSalePrice,
  };
}

function livePrice(p: MarketPrice): boolean {
  const d = p.sell_price_min > 0 || p.buy_price_max > 0;
  if (!d) return false;
  // ignore data older than 7 days
  const src = p.sell_price_min > 0 ? p.sell_price_min_date : p.buy_price_max_date;
  if (!src || src.startsWith('0001-01-01')) return p.sell_price_min > 0 || p.buy_price_max > 0;
  return Date.now() - Date.parse(src + 'Z') < 7 * 86_400_000;
}

export { unitPrice, livePrice };
