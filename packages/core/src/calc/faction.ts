// Lojas de facção das cidades: quanto prata vale 1 Favor.
// Os itens da loja são pagos em Favor (pontos de facção — vendor price não
// existe na AODP, ver handoff 4b). Os revendáveis (capas FW, token, mounts
// baby) convertem Favor em prata: comprar com Favor e vender no mercado; a
// referência universal é a Energia Sugada (150 Favor = 1 SE, mesma conversão
// da foundry). Baús e vanity não tradeam — entram no catálogo sem preço
// (nunca custo 0 silencioso: ficam com null). A venda usa bestSellCity
// (Caerleon/Black Market fora por padrão, opt-in) e líquido com os dois
// impostos, mesma convenção de craft/journals.
import type { MarketPrice } from '../types';
import { unitPrice, livePrice, bestSellCity, type PriceMode } from './craft';
import { SIPHONED_ENERGY_ID, FAVOR_PER_ENERGY } from './foundry';
import factionsJson from '../data/factions.json';

export interface FactionItemData {
  favor: number;
  factions: string[];
}

const CATALOG = factionsJson as unknown as Record<string, FactionItemData>;

export type FactionCategory = 'capa' | 'token' | 'mount' | 'bau' | 'vanity';

export const factionCategory = (id: string): FactionCategory => {
  if (id.includes('CAPEITEM_FW_')) return 'capa';
  if (id.includes('_TOKEN_')) return 'token';
  if (id.includes('_BABY')) return 'mount';
  if (id.includes('LOOTCHEST')) return 'bau';
  return 'vanity';
};

/** Energia Sugada + ids do catálogo — o fetch do painel/API busca tudo de uma vez. */
export const factionPriceIds = (): string[] => [SIPHONED_ENERGY_ID, ...Object.keys(CATALOG)];

export interface FactionRow {
  id: string;
  category: FactionCategory | 'se';
  favor: number;
  factions: string[];
  sellCity: string | null;
  /** Preço bruto da venda (lado do sellMode) na melhor cidade. */
  salePrice: number | null;
  /** Líquido dos dois impostos — a prata que efetivamente entra. */
  net: number | null;
  /** Prata por 1 Favor — a métrica de comparação entre itens. */
  silverPerFavor: number | null;
  missingPrice: boolean;
}

export interface FactionResult {
  ok: boolean;
  reason?: 'missing-price';
  missingIds: string[];
  /** Energia Sugada primeiro (referência), depois catálogo por prata/Favor desc. */
  rows: FactionRow[];
  seSilverPerFavor: number | null;
}

export function calcFaction(args: {
  prices: MarketPrice[];
  sellMode: PriceMode;
  salesTaxPct: number;
  setupFeePct: number;
  includeRisky?: boolean;
}): FactionResult {
  const { prices, sellMode, salesTaxPct, setupFeePct, includeRisky } = args;
  const rowFor = (id: string, favor: number, factions: string[], category: FactionCategory | 'se'): FactionRow => {
    const best = bestSellCity(prices, [id], sellMode, { includeRisky });
    if (!best) {
      return { id, category, favor, factions, sellCity: null, salePrice: null, net: null, silverPerFavor: null, missingPrice: true };
    }
    const net = best.unitPrice * (1 - salesTaxPct / 100) * (1 - setupFeePct / 100);
    return {
      id, category, favor, factions, sellCity: best.city,
      salePrice: best.unitPrice, net, silverPerFavor: net / favor, missingPrice: false,
    };
  };

  const seRow = rowFor(SIPHONED_ENERGY_ID, FAVOR_PER_ENERGY, [], 'se');
  const rows = Object.entries(CATALOG).map(([id, d]) => rowFor(id, d.favor, d.factions, factionCategory(id)));
  const missingIds = rows.filter((r) => r.missingPrice).map((r) => r.id);
  const priced = rows.filter((r) => !r.missingPrice).sort((a, b) => b.silverPerFavor! - a.silverPerFavor!);
  const unpriced = rows.filter((r) => r.missingPrice);
  return {
    ok: priced.length > 0 || !!seRow.sellCity,
    ...(priced.length === 0 && !seRow.sellCity ? { reason: 'missing-price' as const } : {}),
    missingIds,
    rows: [seRow, ...priced, ...unpriced],
    seSilverPerFavor: seRow.silverPerFavor,
  };
}
