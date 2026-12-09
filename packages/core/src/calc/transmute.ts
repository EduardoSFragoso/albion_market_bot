// Transmutation calculator: raw resource → same type, higher tier or enchant,
// at the matching refining station. Base fees come from the game client itself:
// build-data.mjs extracts every recipe with the TRANSMUTE button into
// src/data/transmute.json (115 resources, 191 conversions, enchanted stone
// included). The station's owner-set fee is NOT in the dump — the game shows it
// as "usage fee per 100 Nutrition"; the UI takes that raw number and this module
// converts: nutrition ≈ 2.75 × itemvalue of the step's output (hypothesis with
// one validated point: T5→T6 ore, fee 920/100 → 1.250 + ceil(22 × 9,2) = 1.453).
// Wiki cross-reference: wiki.albiononline.com/wiki/Transmuting (its T8 .3→.4
// entry, 784,440, contradicts the client, which says 748,440).
import type { MarketPrice } from '../types';
import { unitPrice, livePrice, type PriceMode } from './craft';
import transmuteJson from '../data/transmute.json';
import transmuteItemValueJson from '../data/transmute-itemvalue.json';

/** from market id → to market id → base silver fee. */
const TRANSMUTE_FEES = transmuteJson as unknown as Record<string, Record<string, number>>;
/** market id → itemvalue (dump attribute; drives the per-step nutrition). */
const ITEM_VALUE = transmuteItemValueJson as Record<string, number>;

/** Nutrição consumida por transmutação ≈ 2,75 × itemvalue do output (hipótese com 1 ponto validado — handoff 4b). */
const NUTRITION_PER_ITEMVALUE = 2.75;

export type TransmuteResource = 'fiber' | 'wood' | 'hide' | 'ore' | 'stone';

const RAW_SUFFIX: Record<TransmuteResource, string> = {
  fiber: 'FIBER',
  wood: 'WOOD',
  hide: 'HIDE',
  ore: 'ORE',
  stone: 'ROCK',
};

export interface TransmuteStep {
  kind: 'tier' | 'enchant';
  fromTier: number;
  fromEnchant: number;
  toTier: number;
  toEnchant: number;
  /** Base silver fee from the game client (before the station's fee). */
  fee: number;
  /** Market id before this step. */
  itemId: string;
  /** Market id after this step. */
  targetItemId: string;
}

export interface TransmutePlan {
  resource: TransmuteResource;
  fromTier: number;
  fromEnchant: number;
  toTier: number;
  toEnchant: number;
  /** Market id the transmutation starts from. */
  sourceId: string;
  /** Market id the transmutation produces. */
  targetId: string;
  steps: TransmuteStep[];
  /** Sum of the base fees across steps, per resource unit. */
  totalFee: number;
}

export function transmuteResourceId(resource: TransmuteResource, tier: number, enchant: number): string {
  const base = `T${tier}_${RAW_SUFFIX[resource]}`;
  return enchant > 0 ? `${base}_LEVEL${enchant}@${enchant}` : base;
}

/** Conversions available from a raw resource state (tier-up and/or enchant-up). */
export function transmuteOptions(itemId: string): { targetId: string; fee: number }[] {
  return Object.entries(TRANSMUTE_FEES[itemId] ?? {}).map(([targetId, fee]) => ({ targetId, fee }));
}

function parseResourceState(id: string): { resource: TransmuteResource; tier: number; enchant: number } | null {
  const m = id.match(/^T([4-8])_(FIBER|WOOD|HIDE|ORE|ROCK)(?:_LEVEL([1-4]))?(@\d)?$/);
  if (!m) return null;
  return {
    resource: m[2].toLowerCase() as TransmuteResource,
    tier: Number(m[1]),
    enchant: Number(m[3] ?? m[4]?.slice(1) ?? 0),
  };
}

function stepKind(from: { tier: number; enchant: number }, to: { tier: number; enchant: number }): 'tier' | 'enchant' {
  return to.tier > from.tier ? 'tier' : 'enchant';
}

/**
 * Cheapest sequence of conversions from (fromTier, fromEnchant) to (toTier, toEnchant).
 * Tier-up and enchant-up reach the same state in different orders at different
 * costs (e.g. T4.0→T6.1: tier-first 781+1250+3000 < ench-first 1500+1563+2500),
 * so the path is minimized over states, not greedily per axis.
 */
export function planTransmute(
  resource: TransmuteResource,
  fromTier: number,
  fromEnchant: number,
  toTier: number,
  toEnchant: number,
): TransmutePlan {
  if (!Number.isInteger(fromTier) || !Number.isInteger(toTier) || fromTier < 4 || toTier < 4 || fromTier > 8 || toTier > 8) {
    throw new RangeError('transmute tiers must be integers 4..8');
  }
  if (!Number.isInteger(fromEnchant) || !Number.isInteger(toEnchant) || fromEnchant < 0 || toEnchant < 0 || fromEnchant > 4 || toEnchant > 4) {
    throw new RangeError('enchant must be 0..4');
  }
  const sourceId = transmuteResourceId(resource, fromTier, fromEnchant);
  const targetId = transmuteResourceId(resource, toTier, toEnchant);
  const plan: TransmutePlan = {
    resource, fromTier, fromEnchant, toTier, toEnchant, sourceId, targetId, steps: [], totalFee: 0,
  };
  if (fromTier === toTier && fromEnchant === toEnchant) {
    throw new RangeError('transmute source and target are the same resource');
  }
  if (!TRANSMUTE_FEES[sourceId] || !parseResourceState(targetId)) {
    throw new RangeError(`no transmutation recipes from ${sourceId} (run npm run build:data)`);
  }

  // Dijkstra over (tier, enchant) states; every known conversion raises exactly
  // one axis, so states are few and costs only exist upward.
  const start = `${fromTier}:${fromEnchant}`;
  const goal = `${toTier}:${toEnchant}`;
  const dist = new Map<string, number>([[start, 0]]);
  const prev = new Map<string, { from: string; targetId: string; fee: number }>();
  const queue = new Set<string>([start]);
  while (queue.size) {
    let current = '';
    let best = Infinity;
    for (const key of queue) {
      const d = dist.get(key)!;
      if (d < best) { best = d; current = key; }
    }
    queue.delete(current);
    if (current === goal) break;
    const [tier, ench] = current.split(':').map(Number);
    const itemId = transmuteResourceId(resource, tier, ench);
    for (const option of transmuteOptions(itemId)) {
      const to = parseResourceState(option.targetId);
      if (!to) continue;
      const next = `${to.tier}:${to.enchant}`;
      const candidate = best + option.fee;
      if (candidate < (dist.get(next) ?? Infinity)) {
        dist.set(next, candidate);
        prev.set(next, { from: current, targetId: option.targetId, fee: option.fee });
        queue.add(next);
      }
    }
  }
  if (!dist.has(goal)) {
    throw new RangeError(`no transmutation path from ${sourceId} to ${targetId} in the client data`);
  }

  const path: { state: string; targetId?: string; fee?: number }[] = [{ state: goal }];
  while (path[0].state !== start) {
    const p = prev.get(path[0].state)!;
    path.unshift({ state: p.from, targetId: p.targetId, fee: p.fee });
  }
  for (let i = 1; i < path.length; i++) {
    const [fromTierStep, fromEnchantStep] = path[i - 1].state.split(':').map(Number);
    const [toTierStep, toEnchantStep] = path[i].state.split(':').map(Number);
    const from = { tier: fromTierStep, enchant: fromEnchantStep };
    const to = { tier: toTierStep, enchant: toEnchantStep };
    const itemId = transmuteResourceId(resource, fromTierStep, fromEnchantStep);
    // The step's fee/target ride on the record of the state it leaves.
    plan.steps.push({
      kind: stepKind(from, to),
      fromTier: fromTierStep, fromEnchant: fromEnchantStep, toTier: toTierStep, toEnchant: toEnchantStep,
      fee: path[i - 1].fee!,
      itemId,
      targetItemId: path[i - 1].targetId!,
    });
    plan.totalFee += path[i - 1].fee!;
  }
  return plan;
}

export interface TransmuteCalcArgs {
  plan: TransmutePlan;
  quantity: number;
  buyCity: string;
  sellCity: string;
  buyMode: PriceMode;
  sellMode: PriceMode;
  salesTaxPct: number;
  setupFeePct: number;
  /** Station usage fee as shown by the game: silver per 100 nutrition (0 = no station fee). */
  stationFeePer100Nutrition: number;
  prices: MarketPrice[];
}

export interface TransmuteCalcResult {
  ok: boolean;
  reason?: 'missing-price';
  sourceId: string;
  targetId: string;
  quantity: number;
  steps: TransmuteStep[];
  /** Base fees from the client, per unit. */
  totalFee: number;
  /** Fees with the station's per-nutrition fee added, per unit. */
  totalFeeWithStation: number;
  stationFeePer100Nutrition: number;
  /** Purchase price of the source resource (market or 0 when missing). */
  sourceUnitPrice: number;
  sourceMissing: boolean;
  /** Cost of buying the source + transmutation fees, per unit and total. */
  unitCost: number;
  totalCost: number;
  /** Sale price of the target resource after taxes/fees, per unit and total. */
  targetUnitPrice: number;
  targetMissing: boolean;
  totalRevenue: number;
  profit: number;
  /** Cost of buying the target directly at the buy city instead of transmuting. */
  directBuyUnitPrice: number;
  directBuyTotal: number;
  directBuyMissing: boolean;
}

function pickUnit(prices: MarketPrice[], id: string, city: string, mode: PriceMode, side: 'buy' | 'sell'): number {
  const p = prices.find((x) => x.item_id === id && x.city === city && livePrice(x));
  return p ? unitPrice(p, mode, side) : 0;
}

/**
 * Economy of a transmutation plan at live market prices. Base fees come from
 * the client; the player station adds its own usage fee, shown by the game as
 * silver per 100 nutrition — per step: ceil(nutrition × fee / 100), with
 * nutrition ≈ 2.75 × itemvalue of the step's output. The comparison against
 * buying the target directly follows the wiki's own guidance.
 */
export function calcTransmute(args: TransmuteCalcArgs): TransmuteCalcResult {
  const quantity = Math.floor(args.quantity);
  if (!Number.isFinite(quantity) || quantity < 1) throw new RangeError('invalid transmute quantity');
  const stationFee = args.stationFeePer100Nutrition ?? 0;
  if (!Number.isFinite(stationFee) || stationFee < 0 || stationFee > 1_000_000) {
    throw new RangeError('invalid station fee per 100 nutrition');
  }
  const { plan } = args;

  const sourceUnitPrice = pickUnit(args.prices, plan.sourceId, args.buyCity, args.buyMode, 'buy');
  const targetUnitPrice = pickUnit(args.prices, plan.targetId, args.sellCity, args.sellMode, 'sell');
  const directBuyUnitPrice = pickUnit(args.prices, plan.targetId, args.buyCity, args.buyMode, 'buy');

  const sourceMissing = sourceUnitPrice <= 0;
  const targetMissing = targetUnitPrice <= 0;
  const missing = sourceMissing || targetMissing;
  // Fee de estação por passo: o jogo cobra ceil(nutrição × fee/100) por cima da
  // base do cliente — nutrição vem do itemvalue do OUTPUT do passo (dump).
  let stationFeeTotal = 0;
  for (const step of plan.steps) {
    const itemValue = ITEM_VALUE[step.targetItemId];
    if (itemValue === undefined) {
      throw new RangeError(`no itemvalue for ${step.targetItemId} (run npm run build:data)`);
    }
    stationFeeTotal += Math.ceil((NUTRITION_PER_ITEMVALUE * itemValue * stationFee) / 100);
  }
  const totalFeeWithStation = plan.totalFee + stationFeeTotal;
  const unitCost = sourceUnitPrice + totalFeeWithStation;
  const totalCost = unitCost * quantity;
  // Same net convention as calcJournal/calcCraft: sales tax + order setup fee.
  const netUnit = targetUnitPrice * (1 - args.salesTaxPct / 100) * (1 - args.setupFeePct / 100);
  const totalRevenue = netUnit * quantity;

  return {
    ok: !missing,
    ...(missing ? { reason: 'missing-price' as const } : {}),
    sourceId: plan.sourceId,
    targetId: plan.targetId,
    quantity,
    steps: plan.steps,
    totalFee: plan.totalFee,
    totalFeeWithStation,
    stationFeePer100Nutrition: stationFee,
    sourceUnitPrice,
    sourceMissing,
    unitCost,
    totalCost,
    targetUnitPrice,
    targetMissing,
    totalRevenue,
    profit: totalRevenue - totalCost,
    directBuyUnitPrice,
    directBuyTotal: directBuyUnitPrice * quantity,
    directBuyMissing: directBuyUnitPrice <= 0,
  };
}
