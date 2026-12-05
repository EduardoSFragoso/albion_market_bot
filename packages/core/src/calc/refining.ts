import { calcCraft, type CraftResult, type PriceMode } from './craft';
import type { MarketPrice } from '../types';

export const REFINING_BONUS_CITY = {
  planks: 'Fort Sterling',
  cloth: 'Lymhurst',
  stone: 'Bridgewatch',
  leather: 'Martlock',
  metalBars: 'Thetford',
} as const;

export type RefiningFamily = keyof typeof REFINING_BONUS_CITY;

export interface RefiningArgs {
  itemId: string;
  recipe?: import('../types').Recipe;
  prices: MarketPrice[];
  buyCity: string;
  sellCity: string;
  settings: {
    rrr: number;
    buyMode: PriceMode;
    salesTaxPct: number;
    setupFeePct: number;
  };
  /** Station usage fee shown by the player, in silver per refining action. */
  stationFeePerAction?: number;
}

export interface RefiningResult extends CraftResult {
  stationFeePerAction: number;
}

/** Uses the item's recipe and market prices, adding the station fee entered by the user. */
export function calcRefining(args: RefiningArgs): RefiningResult {
  const fee = args.stationFeePerAction ?? 0;
  if (!Number.isFinite(fee) || fee < 0) throw new RangeError('invalid refining station fee');
  const craft = calcCraft(args);
  const totalCost = craft.totalCost + fee;
  const profit = craft.revenue - totalCost;
  return {
    ...craft,
    totalCost,
    profit,
    profitPctOfCost: totalCost > 0 ? profit / totalCost : 0,
    stationFeePerAction: fee,
  };
}
