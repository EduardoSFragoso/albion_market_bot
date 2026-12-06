// Artifact Foundry / Energy Manipulator calculator: runes, souls, relics and
// Avalonian shards. Data comes from the game client itself — build-data.mjs
// extracts each family's <craftingrequirements> into src/data/foundry.json
// (20 items, T4–T8). Each item has up to three routes per craft:
//   - combine 5× of the previous chain item (rune→soul→relic→shard), silver 0;
//   - silver base + 1 ingredient — the dump's base silver is charged by the
//     game with the global NPC markup floor(base × 1.156), validated in game
//     (souls 625→722 … 40,000→46,240; 625×1.156=722.5→722 proves the floor);
//   - N × Siphoned Energy (UNIQUE_GVGTOKEN_GENERIC) yielding `yield` units
//     (runes T4/T5/T6 = 75/15/3 per energy; T4 souls = 7).
// Siphoned Energy trades on the market, so every route prices with AODP.
// Wiki cross-reference: wiki.albiononline.com/wiki/Artifact_Foundry (its
// silver values are the raw dump base, not the charged price).
import type { MarketPrice } from '../types';
import { unitPrice, livePrice, type PriceMode } from './craft';
import foundryJson from '../data/foundry.json';

/** Market id of Siphoned Energy (the Manipulator's energy currency). */
export const SIPHONED_ENERGY_ID = 'UNIQUE_GVGTOKEN_GENERIC';

/**
 * Global vendor markup over the dump's base silver, handoff 4b — the game
 * charges floor(base × 1.156) at every NPC-priced building (foundry silver,
 * corrupted maps, crystal league tokens).
 */
export const NPC_MARKUP = 1.156;
export const npcPrice = (baseSilver: number): number => Math.floor(baseSilver * NPC_MARKUP);

export type FoundryFamily = 'rune' | 'soul' | 'relic' | 'shard';

const FAMILY_SUFFIX: Record<FoundryFamily, string> = {
  rune: 'RUNE',
  soul: 'SOUL',
  relic: 'RELIC',
  shard: 'SHARD_AVALONIAN',
};

export interface FoundryRouteData {
  /** 5× combine of the previous chain item. */
  combine?: string;
  count?: number;
  /** Dump base silver; the game charges floor(silver × 1.156). */
  silver?: number;
  ingredient?: string;
  ingredientCount?: number;
  /** Siphoned Energy count per craft. */
  se?: number;
  /** Units produced per craft (runes yield 75/15/3 per energy). */
  yield?: number;
}

export interface FoundryItemData {
  tier: number;
  routes: FoundryRouteData[];
}

const FOUNDRY = foundryJson as unknown as Record<string, FoundryItemData>;

export const foundryItemId = (family: FoundryFamily, tier: number): string => `T${tier}_${FAMILY_SUFFIX[family]}`;
export const getFoundryItem = (id: string): FoundryItemData | undefined => FOUNDRY[id];

/** Item ids whose prices the foundry calculation needs (target + every route input). */
export function foundryPriceIds(family: FoundryFamily, tier: number): string[] {
  const data = FOUNDRY[foundryItemId(family, tier)];
  const ids = new Set<string>([foundryItemId(family, tier), SIPHONED_ENERGY_ID]);
  for (const route of data?.routes ?? []) {
    if (route.combine) ids.add(route.combine);
    if (route.ingredient) ids.add(route.ingredient);
  }
  return [...ids];
}

export interface FoundryCalcArgs {
  family: FoundryFamily;
  tier: number; // 4..8
  quantity: number;
  buyCity: string;
  sellCity: string;
  buyMode: PriceMode; // how route inputs (and the direct buy) are acquired
  sellMode: PriceMode; // how the output is sold
  salesTaxPct: number;
  setupFeePct: number;
  prices: MarketPrice[];
}

export interface FoundryRouteResult {
  kind: 'combine' | 'silver' | 'se';
  /** Silver cost of ONE craft (all inputs included). */
  craftCost: number;
  /** Units produced per craft. */
  yield: number;
  /** Whole crafts needed to reach the requested quantity. */
  crafts: number;
  /** Total cost for the requested quantity. */
  totalCost: number;
  /** totalCost / quantity — comparable across routes with different yields. */
  perUnit: number;
  missingPrice: boolean;
  /** Which route input has no live price (absent when complete). */
  missingId?: string;
}

export interface FoundryCalcResult {
  ok: boolean;
  reason?: 'missing-price';
  family: FoundryFamily;
  tier: number;
  targetId: string;
  quantity: number;
  routes: FoundryRouteResult[];
  /** Index of the cheapest complete route. */
  bestRoute: number;
  /** Cheapest complete route's total cost. */
  bestCost: number;
  /** Buying the target directly at the buy city instead of crafting. */
  directBuyUnitPrice: number;
  directBuyTotal: number;
  directBuyMissing: boolean;
  /** Selling the output at the sell city, net of the same fees. */
  sellNetUnit: number;
  sellNetTotal: number;
  sellMissing: boolean;
  /** sellNetTotal − bestCost — negative means buy, don't craft. */
  profit: number;
}

function pickUnit(prices: MarketPrice[], id: string, city: string, mode: PriceMode, side: 'buy' | 'sell'): number {
  const p = prices.find((x) => x.item_id === id && x.city === city && livePrice(x));
  return p ? unitPrice(p, mode, side) : 0;
}

/**
 * Economy of every route to `quantity` units of a foundry item at live market
 * prices. Crafts are whole: a route yielding 7 units per craft costs 2 crafts
 * for a quantity of 8, and the surplus is part of the deal.
 */
export function calcFoundry(args: FoundryCalcArgs): FoundryCalcResult {
  const family = args.family;
  const tier = Math.floor(args.tier);
  if (tier < 4 || tier > 8) throw new RangeError('foundry tier must be 4..8');
  const quantity = Math.floor(args.quantity);
  if (!Number.isFinite(quantity) || quantity < 1) throw new RangeError('invalid foundry quantity');

  const targetId = foundryItemId(family, tier);
  const data = FOUNDRY[targetId];
  if (!data) throw new RangeError(`no foundry data for ${targetId} (run npm run build:data)`);

  const routes: FoundryRouteResult[] = data.routes.map((route) => {
    if (route.combine) {
      const unit = pickUnit(args.prices, route.combine, args.buyCity, args.buyMode, 'buy');
      const craftCost = unit * (route.count ?? 1);
      const yieldUnits = 1;
      const crafts = Math.ceil(quantity / yieldUnits);
      return {
        kind: 'combine', craftCost, yield: yieldUnits, crafts,
        totalCost: crafts * craftCost, perUnit: crafts * craftCost / quantity,
        missingPrice: unit <= 0, ...(unit <= 0 ? { missingId: route.combine } : {}),
      };
    }
    if (route.ingredient) {
      const unit = pickUnit(args.prices, route.ingredient, args.buyCity, args.buyMode, 'buy');
      const craftCost = npcPrice(route.silver ?? 0) + unit * (route.ingredientCount ?? 1);
      const yieldUnits = 1;
      const crafts = Math.ceil(quantity / yieldUnits);
      return {
        kind: 'silver', craftCost, yield: yieldUnits, crafts,
        totalCost: crafts * craftCost, perUnit: crafts * craftCost / quantity,
        missingPrice: unit <= 0, ...(unit <= 0 ? { missingId: route.ingredient } : {}),
      };
    }
    const seUnit = pickUnit(args.prices, SIPHONED_ENERGY_ID, args.buyCity, args.buyMode, 'buy');
    const yieldUnits = route.yield ?? 1;
    const craftCost = seUnit * (route.se ?? 1);
    const crafts = Math.ceil(quantity / yieldUnits);
    return {
      kind: 'se', craftCost, yield: yieldUnits, crafts,
      totalCost: crafts * craftCost, perUnit: crafts * craftCost / quantity,
      missingPrice: seUnit <= 0, ...(seUnit <= 0 ? { missingId: SIPHONED_ENERGY_ID } : {}),
    };
  });

  const complete = routes.map((r, index) => ({ r, index })).filter(({ r }) => !r.missingPrice);
  const best = complete.length ? complete.reduce((a, b) => (b.r.totalCost < a.r.totalCost ? b : a)) : undefined;
  const missing = !best;

  const directBuyUnitPrice = pickUnit(args.prices, targetId, args.buyCity, args.buyMode, 'buy');
  const directBuyMissing = directBuyUnitPrice <= 0;
  const targetUnit = pickUnit(args.prices, targetId, args.sellCity, args.sellMode, 'sell');
  const sellMissing = targetUnit <= 0;
  const sellNetUnit = targetUnit * (1 - args.salesTaxPct / 100) * (1 - args.setupFeePct / 100);
  const sellNetTotal = sellNetUnit * quantity;

  return {
    ok: !missing,
    ...(missing ? { reason: 'missing-price' as const } : {}),
    family, tier, targetId, quantity,
    routes,
    bestRoute: best ? best.index : -1,
    bestCost: best ? best.r.totalCost : 0,
    directBuyUnitPrice, directBuyTotal: directBuyUnitPrice * quantity, directBuyMissing,
    sellNetUnit, sellNetTotal, sellMissing,
    // Only meaningful when both sides are priced; the UI shows — otherwise.
    profit: sellNetTotal - (best ? best.r.totalCost : 0),
  };
}
