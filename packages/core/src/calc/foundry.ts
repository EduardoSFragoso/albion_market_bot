// Artifact Foundry / Energy Manipulator calculator: runes, souls, relics and
// Avalonian shards, plus the Antiquarian's Den trades (faction crests, hell
// spider babies) and the war mounts. Data comes from the game client itself —
// build-data.mjs extracts each item's <craftingrequirements> into
// src/data/foundry.json. Each item has up to these routes per craft:
//   - combine 5× of the previous chain item (rune→soul→relic→shard), silver 0;
//   - silver base + 1 ingredient — the dump's base silver is charged by the
//     game with the global NPC markup floor(base × 1.156), validated in game
//     (souls 625→722 … 40,000→46,240; 625×1.156=722.5→722 proves the floor);
//   - N × Siphoned Energy (UNIQUE_GVGTOKEN_GENERIC) yielding `yield` units
//     (runes T4/T5/T6 = 75/15/3 per energy; T4 souls = 7);
//   - resources: a fixed shopping list (mount base + materials + Siphoned
//     Energy for war mounts; 50× runes for Demon Crests at the Den);
//   - Favor: Den trades priced by Favor, converted to silver through the
//     Siphoned Energy market price (150 Favor = 1 energy). Optional standing
//     gates ({type, min}) are informational — shown in the UI, not priced.
// Siphoned Energy trades on the market, so every route prices with AODP.
// Wiki cross-reference: wiki.albiononline.com/wiki/Artifact_Foundry (its
// silver values are the raw dump base, not the charged price).
import type { MarketPrice } from '../types';
import { unitPrice, livePrice, type PriceMode } from './craft';
import foundryJson from '../data/foundry.json';

/** Market id of Siphoned Energy (the Manipulator's energy currency). */
export const SIPHONED_ENERGY_ID = 'UNIQUE_GVGTOKEN_GENERIC';

/** Favor per Siphoned Energy — the Den's fixed exchange (1 energy = 150 Favor). */
export const FAVOR_PER_ENERGY = 150;

/**
 * Global vendor markup over the dump's base silver, handoff 4b — the game
 * charges floor(base × 1.156) at every NPC-priced building (foundry silver,
 * corrupted maps, crystal league tokens).
 */
export const NPC_MARKUP = 1.156;
export const npcPrice = (baseSilver: number): number => Math.floor(baseSilver * NPC_MARKUP);

export type FoundryFamily = 'rune' | 'soul' | 'relic' | 'shard' | 'demon' | 'avalon' | 'brecilien' | 'smuggler';

const FAMILY_SUFFIX: Record<FoundryFamily, string> = {
  rune: 'RUNE',
  soul: 'SOUL',
  relic: 'RELIC',
  shard: 'SHARD_AVALONIAN',
  demon: 'CAPEITEM_DEMON_BP',
  avalon: 'CAPEITEM_AVALON_BP',
  brecilien: 'CAPEITEM_FW_BRECILIEN_BP',
  smuggler: 'CAPEITEM_SMUGGLER_BP',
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
  /** Fixed shopping list (war mounts; Den trades paid in resources). */
  resources?: { id: string; count: number }[];
  /** Favor cost at the Antiquarian's Den (or spider vendor). */
  favor?: number;
  /** Standing gate for the Favor route — informational, not priced. */
  standing?: { type: string; min: number };
}

export interface FoundryItemData {
  tier: number;
  routes: FoundryRouteData[];
}

const FOUNDRY = foundryJson as unknown as Record<string, FoundryItemData>;

export const foundryItemId = (family: FoundryFamily, tier: number): string => `T${tier}_${FAMILY_SUFFIX[family]}`;
export const getFoundryItem = (id: string): FoundryItemData | undefined => FOUNDRY[id];

/** Den-and-mount items: no family/tier selector — the UI lists them by id. */
export const FOUNDRY_SPECIAL_IDS = Object.keys(FOUNDRY).filter((id) => /_MOUNT_|_FARM_SPIDER_HELL_BABY$/.test(id));

/** Item ids whose prices the foundry calculation needs (target + every route input). */
export function foundryPriceIds(targetId: string): string[] {
  const data = FOUNDRY[targetId];
  const ids = new Set<string>([targetId, SIPHONED_ENERGY_ID]);
  for (const route of data?.routes ?? []) {
    if (route.combine) ids.add(route.combine);
    if (route.ingredient) ids.add(route.ingredient);
    for (const resource of route.resources ?? []) ids.add(resource.id);
  }
  return [...ids];
}

export interface FoundryCalcArgs {
  /** Foundry item id (see foundry.json / FOUNDRY_SPECIAL_IDS). */
  targetId: string;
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
  kind: 'combine' | 'silver' | 'se' | 'resources' | 'favor';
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
  /** Favor cost of the route (kind 'favor'). */
  favor?: number;
  /** Standing gate of the route (kind 'favor'), when the vendor demands one. */
  standing?: { type: string; min: number };
}

export interface FoundryCalcResult {
  ok: boolean;
  reason?: 'missing-price';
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
  const targetId = args.targetId;
  const quantity = Math.floor(args.quantity);
  if (!Number.isFinite(quantity) || quantity < 1) throw new RangeError('invalid foundry quantity');

  const data = FOUNDRY[targetId];
  if (!data) throw new RangeError(`no foundry data for ${targetId} (run npm run build:data)`);

  const routes: FoundryRouteResult[] = data.routes.map((route) => {
    const whole = (craftCost: number, yieldUnits: number, missingId?: string): Omit<FoundryRouteResult, 'kind'> => {
      const crafts = Math.ceil(quantity / yieldUnits);
      return {
        craftCost, yield: yieldUnits, crafts,
        totalCost: crafts * craftCost, perUnit: crafts * craftCost / quantity,
        missingPrice: missingId !== undefined, ...(missingId !== undefined ? { missingId } : {}),
      };
    };
    if (route.combine) {
      const unit = pickUnit(args.prices, route.combine, args.buyCity, args.buyMode, 'buy');
      return { kind: 'combine', ...whole(unit * (route.count ?? 1), 1, unit <= 0 ? route.combine : undefined) };
    }
    if (route.resources) {
      // Fixed shopping list: sum every ingredient at the buy city; the first
      // unpriced one marks the route incomplete (never a silent 0 cost).
      let craftCost = 0;
      let missingId: string | undefined;
      for (const resource of route.resources) {
        const unit = pickUnit(args.prices, resource.id, args.buyCity, args.buyMode, 'buy');
        if (unit <= 0 && !missingId) missingId = resource.id;
        craftCost += unit * resource.count;
      }
      return { kind: 'resources', ...whole(craftCost, 1, missingId) };
    }
    if (route.favor !== undefined) {
      // Favor converts to silver through the energy market: 150 Favor = 1 SE.
      const seUnit = pickUnit(args.prices, SIPHONED_ENERGY_ID, args.buyCity, args.buyMode, 'buy');
      const craftCost = (route.favor / FAVOR_PER_ENERGY) * seUnit;
      return {
        kind: 'favor',
        ...whole(craftCost, 1, seUnit <= 0 ? SIPHONED_ENERGY_ID : undefined),
        favor: route.favor,
        ...(route.standing ? { standing: route.standing } : {}),
      };
    }
    if (route.ingredient) {
      const unit = pickUnit(args.prices, route.ingredient, args.buyCity, args.buyMode, 'buy');
      const craftCost = npcPrice(route.silver ?? 0) + unit * (route.ingredientCount ?? 1);
      return { kind: 'silver', ...whole(craftCost, 1, unit <= 0 ? route.ingredient : undefined) };
    }
    const seUnit = pickUnit(args.prices, SIPHONED_ENERGY_ID, args.buyCity, args.buyMode, 'buy');
    return { kind: 'se', ...whole(seUnit * (route.se ?? 1), route.yield ?? 1, seUnit <= 0 ? SIPHONED_ENERGY_ID : undefined) };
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
    targetId, quantity,
    routes,
    bestRoute: best ? best.index : -1,
    bestCost: best ? best.r.totalCost : 0,
    directBuyUnitPrice, directBuyTotal: directBuyUnitPrice * quantity, directBuyMissing,
    sellNetUnit, sellNetTotal, sellMissing,
    // Only meaningful when both sides are priced; the UI shows — otherwise.
    profit: sellNetTotal - (best ? best.r.totalCost : 0),
  };
}
