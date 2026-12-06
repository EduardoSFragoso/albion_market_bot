// Journal & laborer calculator.
// The loot tables, fill fame and NPC costs come from the game client itself:
// build-data.mjs extracts every <journalitem> from the ao-bin-dumps items dump
// into src/data/journals.json (133 journals, trophy journals included). At 100%
// yield a filled journal rolls `baseLootAmount` times; each roll draws one loot
// entry by weight and grants its amount (or silver for mercenary journals).
// Market prices come from AODP like everywhere else. Wiki cross-references:
//   https://wiki.albiononline.com/wiki/Journal  ·  /wiki/Laborer
import type { MarketPrice } from '../types';
import { unitPrice, livePrice, type PriceMode } from './craft';
import journalsJson from '../data/journals.json';

export type JournalCategory = 'gathering' | 'fishing' | 'crafting' | 'mercenary' | 'trophy';

export interface JournalLootEntry {
  /** Market item id; absent for silver entries (mercenary journals). */
  id?: string;
  /** Fixed silver amount; present only when `id` is absent. */
  silver?: number;
  amount: number;
  weight: number;
}

export interface JournalData {
  tier: number;
  /** Base fame (without premium bonus) needed to fill the journal. */
  fillFame: number;
  /** Silver cost of an empty journal bought from the laborer NPC. */
  npcCost: number;
  /** Number of loot rolls at 100% laborer yield. */
  baseLootAmount: number;
  loot: JournalLootEntry[];
}

export const JOURNALS = journalsJson as unknown as Record<string, JournalData>;
export const getJournalData = (id: string): JournalData | undefined => JOURNALS[id];

export interface JournalTypeDef {
  key: string;
  category: JournalCategory;
  /** Journal item id suffix: T{tier}_JOURNAL_{suffix}. */
  suffix: string;
  laborerEn: string;
  laborerPt: string;
}

export const JOURNAL_TYPES: JournalTypeDef[] = [
  { key: 'wood', category: 'gathering', suffix: 'WOOD', laborerEn: 'Lumberjack', laborerPt: 'Lenhador' },
  { key: 'ore', category: 'gathering', suffix: 'ORE', laborerEn: 'Prospector', laborerPt: 'Prospector' },
  { key: 'fiber', category: 'gathering', suffix: 'FIBER', laborerEn: 'Cropper', laborerPt: 'Lavrador' },
  { key: 'hide', category: 'gathering', suffix: 'HIDE', laborerEn: 'Gamekeeper', laborerPt: 'Guarda-caça' },
  { key: 'stone', category: 'gathering', suffix: 'STONE', laborerEn: 'Stonecutter', laborerPt: 'Canteiro' },
  { key: 'fishing', category: 'fishing', suffix: 'FISHING', laborerEn: 'Fisherman', laborerPt: 'Pescador' },
  { key: 'warrior', category: 'crafting', suffix: 'WARRIOR', laborerEn: 'Blacksmith', laborerPt: 'Ferreiro' },
  { key: 'hunter', category: 'crafting', suffix: 'HUNTER', laborerEn: 'Fletcher', laborerPt: 'Flecheiro' },
  { key: 'mage', category: 'crafting', suffix: 'MAGE', laborerEn: 'Imbuer', laborerPt: 'Imbuidor' },
  { key: 'toolmaker', category: 'crafting', suffix: 'TOOLMAKER', laborerEn: 'Tinker', laborerPt: 'Funileiro' },
  { key: 'mercenary', category: 'mercenary', suffix: 'MERCENARY', laborerEn: 'Mercenary', laborerPt: 'Mercenário' },
  { key: 'trophy_wood', category: 'trophy', suffix: 'TROPHY_WOOD', laborerEn: 'Lumberjack Trophy', laborerPt: 'Troféu do Lenhador' },
  { key: 'trophy_ore', category: 'trophy', suffix: 'TROPHY_ORE', laborerEn: 'Prospector Trophy', laborerPt: 'Troféu do Prospector' },
  { key: 'trophy_fiber', category: 'trophy', suffix: 'TROPHY_FIBER', laborerEn: 'Cropper Trophy', laborerPt: 'Troféu do Lavrador' },
  { key: 'trophy_hide', category: 'trophy', suffix: 'TROPHY_HIDE', laborerEn: 'Gamekeeper Trophy', laborerPt: 'Troféu do Guarda-caça' },
  { key: 'trophy_stone', category: 'trophy', suffix: 'TROPHY_STONE', laborerEn: 'Stonecutter Trophy', laborerPt: 'Troféu do Canteiro' },
  { key: 'trophy_fishing', category: 'trophy', suffix: 'TROPHY_FISHING', laborerEn: 'Fisherman Trophy', laborerPt: 'Troféu do Pescador' },
  { key: 'trophy_mercenary', category: 'trophy', suffix: 'TROPHY_MERCENARY', laborerEn: 'Mercenary Trophy', laborerPt: 'Troféu do Mercenário' },
  { key: 'trophy_general', category: 'trophy', suffix: 'TROPHY_GENERAL', laborerEn: 'Generalist Trophy', laborerPt: 'Troféu do Generalista' },
];

export const getJournalType = (key: string): JournalTypeDef | undefined =>
  JOURNAL_TYPES.find((t) => t.key === key);

export const journalItemId = (type: JournalTypeDef, tier: number): string => `T${tier}_JOURNAL_${type.suffix}`;

/**
 * The market protocol (AODP and the game client network capture) carries journals
 * under `_EMPTY`/`_FULL` variants — the dump's base id has no market data at all.
 * Confirmed against the 2026-11-27 full Thetford capture and live AODP.
 */
export const journalEmptyId = (type: JournalTypeDef, tier: number): string => `${journalItemId(type, tier)}_EMPTY`;
export const journalFullId = (type: JournalTypeDef, tier: number): string => `${journalItemId(type, tier)}_FULL`;

/** Item IDs whose prices the journal calculation needs (journal + every returned item). */
export function journalPriceIds(type: JournalTypeDef, tier: number): string[] {
  const data = JOURNALS[journalItemId(type, tier)];
  if (!data) return [journalEmptyId(type, tier), journalFullId(type, tier)];
  return [
    journalEmptyId(type, tier),
    journalFullId(type, tier),
    ...new Set(data.loot.filter((l) => l.id).map((l) => l.id!)),
  ];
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
  /**
   * Why the market cost fell back to the NPC price: no live row at all for the
   * empty journal in that city ('no-data' — nobody scanned it recently), or a
   * live row whose selected buy side is empty ('no-side-price' — e.g. only
   * sell offers exist while the mode reads buy orders).
   */
  journalCostUnavailable?: 'no-data' | 'no-side-price';
  /** Mercenary only: expected silver at the given yield (see the double-chance rule). */
  silverReturn?: number;
  /** Live market price of the full journal at the sell city, when one exists. */
  fullJournalPrice: number;
  /**
   * Full-journal sale price net of the same sell fees — the alternative to
   * running the laborer job. 0 when the market has no live price.
   */
  sellFullNet: number;
  returns: JournalReturnRow[];
  grossValue: number;
  /** grossValue minus sales tax and order setup fee, matching the craft/flip convention. */
  netValue: number;
  /**
   * Recurring profit per filled journal: the laborer returns the journal empty,
   * so buying it is a one-time investment, not a per-fill cost.
   */
  profit: number;
  /** profit minus the empty-journal purchase — what the FIRST cycle earns. */
  firstCycleProfit: number;
  missingPrice: boolean;
}

/**
 * Expected return of one filled journal.
 * Resources: baseLootAmount × yield rolls, each drawing a loot entry by weight,
 * valued at live market prices. Mercenary: fixed silver × yield — above 100%
 * the extra yield is a chance to receive double silver, so the expectation is
 * still base × yield/100.
 */
export function calcJournal(args: JournalCalcArgs): JournalCalcResult {
  const type = getJournalType(args.typeKey);
  if (!type) throw new RangeError(`unknown journal type ${args.typeKey}`);
  const tier = Math.floor(args.tier);
  if (tier < 2 || tier > 8) throw new RangeError('journal tier must be 2..8');
  const yieldPct = args.yieldPct;
  if (!Number.isFinite(yieldPct) || yieldPct < 1 || yieldPct > 400) throw new RangeError('invalid journal yield');

  const journalId = journalItemId(type, tier);
  const data = JOURNALS[journalId];
  if (!data) throw new RangeError(`no journal data for ${journalId} (run npm run build:data)`);

  const journalPrice = args.prices.find((p) => p.item_id === journalEmptyId(type, tier) && p.city === args.buyCity && livePrice(p));
  const marketCost = journalPrice ? unitPrice(journalPrice, args.buyMode, 'buy') : 0;
  const journalCostSource: 'market' | 'npc' = marketCost > 0 ? 'market' : 'npc';
  const journalCost = journalCostSource === 'market' ? marketCost : data.npcCost;
  const journalCostUnavailable = journalCostSource === 'npc'
    ? (journalPrice ? ('no-side-price' as const) : ('no-data' as const))
    : undefined;

  // Selling the full journal on the market is the alternative to running the
  // laborer job; surfaced so the UI can compare both strategies.
  const fullPrice = args.prices.find((p) => p.item_id === journalFullId(type, tier) && p.city === args.sellCity && livePrice(p));
  const fullJournalPrice = fullPrice ? unitPrice(fullPrice, args.sellMode, 'sell') : 0;

  const totalWeight = data.loot.reduce((sum, l) => sum + l.weight, 0);
  const rolls = data.baseLootAmount * (yieldPct / 100);

  const returns: JournalReturnRow[] = [];
  let silverReturn = 0;
  for (const entry of data.loot) {
    const draws = rolls * (entry.weight / totalWeight);
    if (entry.id) {
      returns.push(priceRow(entry.id, draws * entry.amount, args));
    } else {
      // Yield above 100% is a chance of double silver, not a multiplier of the
      // base amount — the expected value is still base × yield/100.
      silverReturn += draws * (entry.silver ?? 0);
    }
  }

  const missingPrice = returns.some((r) => r.missingPrice);
  const grossValue = returns.reduce((sum, r) => sum + r.value, 0);
  // Both market fees, matching calcCraft/calcBestFlip (sales tax + order setup fee).
  const netValue = grossValue * (1 - args.salesTaxPct / 100) * (1 - args.setupFeePct / 100);
  const sellFullNet = fullJournalPrice * (1 - args.salesTaxPct / 100) * (1 - args.setupFeePct / 100);
  // The journal comes back empty, so its cost is NOT subtracted per fill —
  // `profit` is the recurring average; firstCycleProfit amortizes the purchase.
  const profit = netValue + silverReturn;
  return {
    ok: !missingPrice,
    ...(missingPrice ? { reason: 'missing-price' as const } : {}),
    typeKey: type.key, category: type.category, tier, journalId, fillFame: data.fillFame,
    journalCost, journalCostSource,
    ...(journalCostUnavailable ? { journalCostUnavailable } : {}),
    returns, grossValue, netValue,
    ...(type.category === 'mercenary' ? { silverReturn } : {}),
    fullJournalPrice, sellFullNet,
    profit, firstCycleProfit: profit - journalCost, missingPrice,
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
