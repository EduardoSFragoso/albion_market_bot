// Journal & laborer calculator.
// Static tables transcribed from the Albion Online Wiki (player-maintained —
// values can drift from the game; the UI must carry that caveat):
//   https://wiki.albiononline.com/wiki/Journal
//   https://wiki.albiononline.com/wiki/Laborer
// Market prices (journal and returned resources) come from AODP like everywhere else.
// Not covered (no loot table in any source found — wiki or AlbionKit): trophy journals.
import type { MarketPrice } from '../types';
import { unitPrice, livePrice, type PriceMode } from './craft';

export type JournalCategory = 'gathering' | 'crafting' | 'mercenary';

export interface JournalTypeDef {
  key: string;
  category: JournalCategory;
  /** Journal item id suffix: T{tier}_JOURNAL_{suffix}. */
  suffix: string;
  /** Gathering: raw resource suffix (T{tier}_{suffix}, _LEVELn@n when enchanted). */
  resource?: string;
  /** Crafting: share of each refined material in the return (sums to 1). */
  returns?: Partial<Record<JournalMaterial, number>>;
  /** Fishing: one fixed return item per tier (no enchantment distribution). */
  fish?: boolean;
  /** Fill-fame table key; defaults to the category. */
  fillFameKey?: string;
  laborerEn: string;
  laborerPt: string;
}

export type JournalMaterial = 'planks' | 'cloth' | 'leather' | 'metalBars';

const MATERIAL_SUFFIX: Record<JournalMaterial, string> = {
  planks: 'PLANKS',
  cloth: 'CLOTH',
  leather: 'LEATHER',
  metalBars: 'METALBAR',
};

// Proportions per crafting laborer, from the wiki's "Resource proportion by type".
const CRAFTING_PROPORTIONS: Record<string, Partial<Record<JournalMaterial, number>>> = {
  warrior: { metalBars: 0.7, planks: 0.2, cloth: 0.1 },
  hunter: { leather: 0.4545, metalBars: 0.2727, planks: 0.2727 },
  mage: { cloth: 0.5, planks: 0.4, metalBars: 0.1 },
  toolmaker: { planks: 0.4444, cloth: 0.2222, metalBars: 0.2222, leather: 0.1111 },
};

export const JOURNAL_TYPES: JournalTypeDef[] = [
  { key: 'wood', category: 'gathering', suffix: 'WOOD', resource: 'WOOD', laborerEn: 'Lumberjack', laborerPt: 'Lenhador' },
  { key: 'ore', category: 'gathering', suffix: 'ORE', resource: 'ORE', laborerEn: 'Prospector', laborerPt: 'Prospector' },
  { key: 'fiber', category: 'gathering', suffix: 'FIBER', resource: 'FIBER', laborerEn: 'Cropper', laborerPt: 'Lavrador' },
  { key: 'hide', category: 'gathering', suffix: 'HIDE', resource: 'HIDE', laborerEn: 'Gamekeeper', laborerPt: 'Guarda-caça' },
  { key: 'stone', category: 'gathering', suffix: 'STONE', resource: 'STONE', laborerEn: 'Stonecutter', laborerPt: 'Canteiro' },
  // Fishing journals use the gathering base-loot table with a single fish item per
  // tier, per AlbionKit's laborer calculator (https://www.albionkit.com/profits/labour,
  // cross-checked against the wiki gathering table). Freshwater-only is their modeling
  // choice — unconfirmed whether saltwater fish also come back in game.
  { key: 'fishing', category: 'gathering', suffix: 'FISHING', fish: true, fillFameKey: 'fishing', laborerEn: 'Fisherman', laborerPt: 'Pescador' },
  { key: 'warrior', category: 'crafting', suffix: 'WARRIOR', returns: CRAFTING_PROPORTIONS.warrior, laborerEn: 'Blacksmith', laborerPt: 'Ferreiro' },
  { key: 'hunter', category: 'crafting', suffix: 'HUNTER', returns: CRAFTING_PROPORTIONS.hunter, laborerEn: 'Fletcher', laborerPt: 'Flecheiro' },
  { key: 'mage', category: 'crafting', suffix: 'MAGE', returns: CRAFTING_PROPORTIONS.mage, laborerEn: 'Imbuer', laborerPt: 'Imbuidor' },
  { key: 'toolmaker', category: 'crafting', suffix: 'TOOLMAKER', returns: CRAFTING_PROPORTIONS.toolmaker, laborerEn: 'Tinker', laborerPt: 'Funileiro' },
  { key: 'mercenary', category: 'mercenary', suffix: 'MERCENARY', laborerEn: 'Mercenary', laborerPt: 'Mercenário' },
];

export const getJournalType = (key: string): JournalTypeDef | undefined =>
  JOURNAL_TYPES.find((t) => t.key === key);

/** Silver cost of an empty journal bought from the laborer NPC, per tier. */
export const JOURNAL_NPC_COST: Record<number, number> = { 2: 500, 3: 1000, 4: 2000, 5: 4000, 6: 8000, 7: 16000, 8: 32000 };

/** Base fame (without premium bonus) needed to fill each journal, per tier. */
export const JOURNAL_FILL_FAME: Record<string, Record<number, number>> = {
  gathering: { 2: 450, 3: 900, 4: 1800, 5: 3600, 6: 7200, 7: 14400, 8: 28800 },
  fishing: { 2: 720, 3: 1360, 4: 2223, 5: 3680, 6: 4880, 7: 6640, 8: 8320 },
  crafting: { 2: 900, 3: 1800, 4: 3600, 5: 7200, 6: 14400, 7: 28380, 8: 58590 },
  mercenary: { 2: 1412, 3: 2171, 4: 3264, 5: 4368, 6: 5856, 7: 7968, 8: 10800 },
};

/** Base loot returned by a filled journal at 100% laborer yield, per tier. */
const BASE_LOOT: Record<'gathering' | 'crafting', Record<number, number>> = {
  gathering: { 2: 38, 3: 60, 4: 48, 5: 32, 6: 32, 7: 38.4, 8: 38.4 },
  crafting: { 2: 38, 3: 24, 4: 16, 5: 8, 6: 5.3333, 7: 4.4, 8: 4.2 },
};

/** Share of returned resources per enchantment level (T4+; T2/T3 have no enchantment). */
const ENCHANT_DISTRIBUTION = [
  { ench: 0, share: 0.9445 },
  { ench: 1, share: 0.05 },
  { ench: 2, share: 0.005 },
  { ench: 3, share: 0.0005 },
] as const;

/** Mercenary journals return fixed silver at 100% yield, per tier. */
export const MERCENARY_SILVER_RETURN: Record<number, number> = { 2: 371, 3: 660, 4: 1123, 5: 1746, 6: 2690, 7: 4202, 8: 6584 };

export const journalItemId = (type: JournalTypeDef, tier: number): string => `T${tier}_JOURNAL_${type.suffix}`;

/** Common freshwater fish of the tier — the fishing journal's return item. */
export const fishItemId = (tier: number): string => `T${tier}_FISH_FRESHWATER_ALL_COMMON`;

/** Item IDs whose prices the journal calculation needs (journal + every returned resource). */
export function journalPriceIds(type: JournalTypeDef, tier: number): string[] {
  const ids = [journalItemId(type, tier)];
  if (type.fish) {
    ids.push(fishItemId(tier));
  } else if (type.category === 'gathering') {
    for (const { ench } of enchantmentsFor(tier)) {
      ids.push(enchantedId(`T${tier}_${type.resource}`, ench));
    }
  } else if (type.category === 'crafting') {
    for (const material of Object.keys(type.returns ?? {}) as JournalMaterial[]) {
      for (const { ench } of enchantmentsFor(tier)) {
        ids.push(enchantedId(`T${tier}_${MATERIAL_SUFFIX[material]}`, ench));
      }
    }
  }
  return ids;
}

function enchantmentsFor(tier: number): ReadonlyArray<{ ench: number; share: number }> {
  // T2/T3 resources have no enchanted variants: the whole return is enchantment 0.
  return tier < 4 ? [{ ench: 0, share: 1 }] : ENCHANT_DISTRIBUTION;
}

function enchantedId(base: string, ench: number): string {
  return ench === 0 ? base : `${base}_LEVEL${ench}@${ench}`;
}

export interface JournalCalcArgs {
  typeKey: string;
  tier: number; // 2..8
  /** Laborer yield in percent (below 100 reduces the return; above 100 the wiki rule applies). */
  yieldPct: number;
  buyCity: string;
  sellCity: string;
  buyMode: PriceMode; // how the empty journal is acquired
  sellMode: PriceMode; // how the returned resources are sold
  salesTaxPct: number;
  setupFeePct: number;
  prices: MarketPrice[];
}

export interface JournalReturnRow {
  id: string;
  count: number;
  unitPrice: number;
  value: number;
  missingPrice: boolean;
}

export interface JournalCalcResult {
  ok: boolean;
  reason?: 'missing-price';
  typeKey: string;
  category: JournalCategory;
  tier: number;
  journalId: string;
  fillFame: number;
  /** Cost of the empty journal; falls back to the NPC price when the market has none. */
  journalCost: number;
  journalCostSource: 'market' | 'npc';
  /** Mercenary only: expected silver at the given yield (see the double-chance rule). */
  silverReturn?: number;
  returns: JournalReturnRow[];
  grossValue: number;
  /** grossValue minus sales tax and order setup fee, matching the craft/flip convention. */
  netValue: number;
  profit: number;
  missingPrice: boolean;
}

/**
 * Expected return of one filled journal.
 * Gathering/crafting: base loot × yield, split by enchantment distribution and
 * (for crafting) material proportions, valued at live market prices.
 * Mercenary: fixed silver × yield — above 100% the extra yield is the chance to
 * receive double silver, so the expectation is still base × yield/100.
 */
export function calcJournal(args: JournalCalcArgs): JournalCalcResult {
  const type = getJournalType(args.typeKey);
  if (!type) throw new RangeError(`unknown journal type ${args.typeKey}`);
  const tier = Math.floor(args.tier);
  if (tier < 2 || tier > 8) throw new RangeError('journal tier must be 2..8');
  const yieldPct = args.yieldPct;
  if (!Number.isFinite(yieldPct) || yieldPct < 1 || yieldPct > 400) throw new RangeError('invalid journal yield');

  const journalId = journalItemId(type, tier);
  const journalPrice = args.prices.find((p) => p.item_id === journalId && p.city === args.buyCity && livePrice(p));
  const marketCost = journalPrice ? unitPrice(journalPrice, args.buyMode, 'buy') : 0;
  const journalCostSource: 'market' | 'npc' = marketCost > 0 ? 'market' : 'npc';
  const journalCost = journalCostSource === 'market' ? marketCost : JOURNAL_NPC_COST[tier];

  const fillFame = JOURNAL_FILL_FAME[type.fillFameKey ?? type.category][tier];

  if (type.category === 'mercenary') {
    // Yield above 100% is a chance of double silver, not a multiplier of the base
    // amount — the expected value is still base × yield/100.
    const silverReturn = MERCENARY_SILVER_RETURN[tier] * (yieldPct / 100);
    return {
      ok: true, typeKey: type.key, category: type.category, tier, journalId, fillFame,
      journalCost, journalCostSource, silverReturn, returns: [],
      grossValue: silverReturn, netValue: silverReturn, profit: silverReturn - journalCost,
      missingPrice: false,
    };
  }

  const factor = yieldPct / 100;
  const returns: JournalReturnRow[] = [];

  if (type.category === 'gathering') {
    const base = BASE_LOOT.gathering[tier] * factor;
    if (type.fish) {
      // Fish have no enchantment: the whole return is the tier's common freshwater fish.
      returns.push(priceRow(fishItemId(tier), base, args));
    } else {
      for (const { ench, share } of enchantmentsFor(tier)) {
        const id = enchantedId(`T${tier}_${type.resource}`, ench);
        returns.push(priceRow(id, base * share, args));
      }
    }
  } else {
    const base = BASE_LOOT.crafting[tier] * factor;
    for (const [material, share] of Object.entries(type.returns ?? {}) as [JournalMaterial, number][]) {
      for (const { ench, share: enchShare } of enchantmentsFor(tier)) {
        const id = enchantedId(`T${tier}_${MATERIAL_SUFFIX[material]}`, ench);
        returns.push(priceRow(id, base * share * enchShare, args));
      }
    }
  }

  const missingPrice = returns.some((r) => r.missingPrice);
  const grossValue = returns.reduce((sum, r) => sum + r.value, 0);
  // Both market fees, matching calcCraft/calcBestFlip (sales tax + order setup fee).
  const netValue = grossValue * (1 - args.salesTaxPct / 100) * (1 - args.setupFeePct / 100);
  return {
    ok: !missingPrice,
    ...(missingPrice ? { reason: 'missing-price' as const } : {}),
    typeKey: type.key, category: type.category, tier, journalId, fillFame,
    journalCost, journalCostSource, returns, grossValue, netValue,
    profit: netValue - journalCost, missingPrice,
  };
}

function priceRow(id: string, count: number, args: JournalCalcArgs): JournalReturnRow {
  const p = args.prices.find((x) => x.item_id === id && x.city === args.sellCity && livePrice(x));
  const unitPriceSell = p ? unitPrice(p, args.sellMode, 'sell') : 0;
  return {
    id, count,
    unitPrice: unitPriceSell,
    value: unitPriceSell * count,
    missingPrice: unitPriceSell <= 0,
  };
}
