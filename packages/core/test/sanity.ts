// Sanity tests of the core package — fictional prices, known results, no network.
// Failed assert = hard failure. Run: npx tsx packages/core/test/sanity.ts
import {
  searchItems, getItem, getRecipe, displayName, expandRecipeTree,
  calcBestFlip, calcCraft, calcRefining, rankUniverse, scoreFlipItem, scoreFlipUniverse, bestSellCity,
  compareEnchants, craftMaterialCost, enchantFamilyIds,
  craftingFamePerItem, fameNeededToTargetMastery, craftsForMasteryTarget, minCraftMasteryLevel,
  resourceReturnRateWithFocus,
  craftActionsForQuantity,
  rankGroupPredicate,
  calcJournal, journalPriceIds, journalItemId, getJournalType, rankComparator,
  planTransmute, calcTransmute, transmuteResourceId,
  calcFoundry, foundryItemId, FAVOR_PER_ENERGY, FOUNDRY_SPECIAL_IDS,
  calcFaction, factionPriceIds, safeBuyCities,
} from '../src/index.ts';
import type { ItemIndexEntry } from '../src/index.ts';
import type { MarketPrice, Recipe } from '../src/types.ts';
import marketConfirmedItemIds from '../data/market-confirmed-item-ids.json' with { type: 'json' };

let failed = false;
function assert(cond: boolean, name: string, extra = ''): void {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`);
  if (!cond) failed = true;
}
function eq(actual: number, expected: number, name: string, eps = 1e-6): void {
  assert(Math.abs(actual - expected) < eps, name, `got=${actual} want=${expected}`);
}

// ---- fixtures (fictional, quality 1, fresh dates) ----
eq(resourceReturnRateWithFocus(0.152), 0.435, 'RRR base com foco', 0.001);
eq(resourceReturnRateWithFocus(0.248), 0.479, 'RRR cidade com bônus e foco', 0.001);
eq(resourceReturnRateWithFocus(0.435), 0.577, 'RRR Caerleon com foco', 0.001);
eq(craftActionsForQuantity(5, 3), 2, 'lote planeja ações inteiras para a quantidade pedida');
eq(craftActionsForQuantity(6, 3), 2, 'lote exato não adiciona uma ação desnecessária');
const when = new Date(Date.now() - 3_600_000).toISOString().slice(0, 19);
const mk = (item: string, city: string, sell: number, buy: number, stale = false, quality = 1): MarketPrice => {
  const d = stale ? '0000' : when; // year 0000 = eternal stale sentinel (~7d old)
  return {
    item_id: item, city, quality,
    sell_price_min: sell, sell_price_min_date: d, sell_price_max: sell,
    buy_price_min: buy, buy_price_min_date: d, buy_price_max: buy, buy_price_max_date: d,
  };
};

// IDs observed in the local Thetford scan must resolve with usable catalog metadata.
const missingMarketItems = marketConfirmedItemIds.filter((id) => !getItem(id));
assert(marketConfirmedItemIds.length === 69 && missingMarketItems.length === 0, 'all market-confirmed IDs are indexed', missingMarketItems.join(','));
const incompleteMarketItems = marketConfirmedItemIds.filter((id) => {
  const item = getItem(id);
  return !item || !item.en || !item.pt || !item.cat || item.tier <= 0;
});
assert(incompleteMarketItems.length === 0, 'market-confirmed items have names, category, and tier', incompleteMarketItems.join(','));
assert(getItem('T1_ALCHEMY_EXTRACT_LEVEL1')?.ench === 0 && !getItem('T1_ALCHEMY_EXTRACT_LEVEL1@1'), 'intrinsic _LEVEL suffix is not mistaken for enchantment');
assert(getItem('T8_MOUNT_ARMORED_HORSE_MORGANA@1')?.ench === 1, 'explicit item enchantment maps to the exact market ID');
assert(!!getRecipe('T1_ALCHEMY_EXTRACT_LEVEL1') && !!getRecipe('T1_FISHSAUCE_LEVEL1'), 'T1 crafting recipes use their exact market IDs');
// Crests de facção de mobs (drop-only no jogo) não podem entrar como craft no
// scan: com a receita de 50 runas do dump viravam "lucro" de +60000%.
const dropOnlyCrests = ['T4_CAPEITEM_MORGANA_BP', 'T5_CAPEITEM_UNDEAD_BP', 'T8_CAPEITEM_DEMON_BP', 'T6_CAPEITEM_KEEPER_BP', 'T7_CAPEITEM_HERETIC_BP'];
assert(
  dropOnlyCrests.every((id) => getItem(id)?.craftable === 0 && !getRecipe(id)),
  'crests drop-only de facção não são craftáveis nem têm receita',
  dropOnlyCrests.filter((id) => getItem(id)?.craftable !== 0 || !!getRecipe(id)).join(','),
);
assert(!!getItem('T4_CAPEITEM_MORGANA_BP') && !!getItem('T7_CAPEITEM_AVALON_BP'), 'crests seguem pesquisáveis no índice');
// ---- receitas fantasma: só entra craft com caminho determinístico no jogo ----
// Regras confirmadas in jogo pelo mantenedor em 2026-12 (ver build-data.mjs).
// Melding de artefato é aleatório (3 arquétipos ou pool completa): receita
// "50× fragmento → artefato específico" não existe de fato.
const meldingPhantoms = ['T4_ARTEFACT_2H_BOW_KEEPER', 'T4_ARTEFACT_2H_ARCANESTAFF_HELL', 'T8_ARTEFACT_2H_AXE_AVALON'];
assert(
  meldingPhantoms.every((id) => getItem(id)?.craftable === 0 && !getRecipe(id)),
  'artefatos de melding aleatório não têm receita',
  meldingPhantoms.filter((id) => !!getRecipe(id)).join(','),
);
assert(!getRecipe('T6_CAPE_CLOTH_KEEPER') && !getRecipe('T5_MOUNT_ARMORED_HORSE_SKIN_01') && !getRecipe('QUESTITEM_CARAVAN_TRADEPACK_SWAMP_LIGHT'), 'vanity/skin/trade pack sem receita fantasma');
// Mecânicas reais fora de estação no dump mantêm receita:
assert(!!getRecipe('T1_FACTION_SWAMP_TOKEN_1'), 'coração de facção mantém receita (faction trader)');
assert(!!getRecipe('QUESTITEM_TOKEN_ROYAL_T8'), 'sigilo real mantém receita de transmutação');
assert(!!getRecipe('T4_SKILLBOOK_NONTRADABLE'), 'tome mantém receita de combinação');
assert(!!getRecipe('T4_ARMOR_PLATE_HELL'), 'equipamento HELL mantém receita (recurso + artefato ou Crystallized Dread)');
assert(!!getRecipe('T4_ROCK_LEVEL1@1'), 'recurso cru encantado mantém receita de transmutação');
// ---- estação de craft (buildings.xml) ----
const bagStation = getRecipe('T4_BAG')?.station ?? [];
assert(bagStation.includes('Toolmaker') && bagStation.includes('Forge'), 'receita traz estações de craft do dump', bagStation.join(','));
assert((getRecipe('T4_MAIN_SWORD')?.station ?? []).join(',') === 'Forge', 'espada forjada na Forge');
assert(getRecipe('T4_CAPEITEM_MORGANA_BP') === undefined, 'crest drop-only não tem receita nem estação');
// ---- search / items ----
eq(craftingFamePerItem('T4_BAG') ?? 0, 360, 'fama base por Bolsa do Adepto');
// Destiny board: nível mínimo de crafting mastery por tier (1→T4, 10→T5, 30→T6, 60→T7, 100→T8).
eq(minCraftMasteryLevel(4), 1, 'mastery mínima: T4 exige nível 1');
eq(minCraftMasteryLevel(5), 10, 'mastery mínima: T5 exige nível 10');
eq(minCraftMasteryLevel(6), 30, 'mastery mínima: T6 exige nível 30');
eq(minCraftMasteryLevel(7), 60, 'mastery mínima: T7 exige nível 60');
eq(minCraftMasteryLevel(8), 100, 'mastery mínima: T8 exige nível 100');
assert(minCraftMasteryLevel(3) === null && minCraftMasteryLevel(9) === null, 'mastery mínima: fora de T4–T8 não há requisito mapeado');
// Melhor cidade de venda: instant = maior buy order, order = maior sell order;
// linha morta/zero nunca ganha; quality 1 tem prioridade sobre outras.
// Melhor cidade de venda: instant = maior buy order, order = maior sell order;
// linha morta/zero nunca ganha; quality 1 tem prioridade sobre outras.
// Caerleon e Black Market são zonas de risco — fora por padrão, entram com includeRisky.
const sellRows: MarketPrice[] = [
  mk('T4_BAG', 'Thetford', 100, 200),
  mk('T4_BAG', 'Caerleon', 150, 260),
  mk('T4_BAG', 'Black Market', 0, 1000),
  mk('T4_BAG', 'Bridgewatch', 0, 0),
  { ...mk('T4_BAG', 'Martlock', 500, 600), quality: 2 },
];
assert(bestSellCity(sellRows, ['T4_BAG'], 'instant')?.city === 'Thetford', 'melhor cidade de venda: risco fora, instant = maior buy order seguro (200)');
assert(bestSellCity(sellRows, ['T4_BAG'], 'instant')?.unitPrice === 200, 'melhor cidade de venda: instant usa buy_price_max');
assert(bestSellCity(sellRows, ['T4_BAG'], 'order')?.city === 'Thetford', 'melhor cidade de venda: risco fora, order = maior sell order seguro (100)');
assert(bestSellCity(sellRows, ['T4_BAG'], 'instant', { includeRisky: true })?.city === 'Black Market', 'melhor cidade de venda: com risco, Black Market ganha (buy 1000)');
assert(bestSellCity(sellRows, ['T4_BAG'], 'order', { includeRisky: true })?.city === 'Caerleon', 'melhor cidade de venda: com risco, Caerleon ganha no order (150)');
assert(bestSellCity(sellRows, ['T5_BAG'], 'instant') === null, 'melhor cidade de venda: item sem linha viva → null');
assert(bestSellCity([{ ...mk('T5_BAG', 'Lymhurst', 90, 0), quality: 2 }], ['T5_BAG'], 'order')?.city === 'Lymhurst', 'melhor cidade de venda: sem quality 1 viva, cai na melhor de outra quality');
eq(craftingFamePerItem('T4_BAG@3') ?? 0, 2880, 'fama encantada por Bolsa do Adepto .3');
eq(craftingFamePerItem('T5_BAG') ?? 0, 1440, 'tabela: Bolsa T5.0');
eq(craftingFamePerItem('T6_BAG') ?? 0, 4320, 'tabela: Bolsa T6.0');
eq(craftingFamePerItem('T7_BAG') ?? 0, 10320, 'tabela: Bolsa T7.0');
eq(craftingFamePerItem('T8_BAG') ?? 0, 22320, 'tabela: Bolsa T8.0');
eq(craftingFamePerItem('T8_BAG@4') ?? 0, 357120, 'tabela: Bolsa T8.4');
eq(craftingFamePerItem('T4_MAIN_SWORD') ?? 0, 540, 'tabela: arma de uma mão T4.0');
eq(craftingFamePerItem('T4_2H_BOW') ?? 0, 720, 'tabela: arma de duas mãos T4.0');
eq(craftingFamePerItem('T4_ARMOR_CLOTH_SET1') ?? 0, 360, 'tabela: armadura T4.0');
eq(craftingFamePerItem('T4_HEAD_CLOTH_SET1') ?? 0, 180, 'tabela: capacete T4.0');
eq(craftingFamePerItem('T4_SHOES_CLOTH_SET1') ?? 0, 180, 'tabela: botas T4.0');
eq(craftingFamePerItem('T4_CAPE') ?? 0, 180, 'tabela: capa T4.0');
eq(craftingFamePerItem('T4_OFF_BOOK') ?? 0, 180, 'tabela: off-hand T4.0');
eq(craftingFamePerItem('T4_MAIN_ROCKMACE_KEEPER') ?? 0, 594, 'fator de artefato na fama de craft');
eq(fameNeededToTargetMastery('bags', 0, 1, 0) ?? 0, 7212, 'fama exata de Maestria da Bolsa nível 0→1');
eq(fameNeededToTargetMastery('bags', 0, 100, 0) ?? 0, 6439736, 'curva completa de Maestria da Bolsa');
eq(fameNeededToTargetMastery('weapons', 0, 100, 0) ?? 0, 12879472, 'curva de maestria de armas é o dobro da bolsa');
eq(fameNeededToTargetMastery('head', 0, 100, 0) ?? 0, 3219897, 'curva de maestria de capacetes aplica arredondamento por nível');
eq(fameNeededToTargetMastery('bags', 0, 1, 1000) ?? 0, 6212, 'desconta fama já acumulada no nível atual');
assert(fameNeededToTargetMastery('crafting', 0, 1, 0) === null, 'categoria sem curva não gera estimativa');
assert(fameNeededToTargetMastery('bags', 0, 1, 7212) === null, 'progresso acima do nível atual é rejeitado');
eq(craftsForMasteryTarget('bags', 0, 1, 0, 540) ?? 0, 14, 'crafts necessários com Premium para Maestria 0→1');

const r1 = searchItems('bolsa adepto .1', { locale: 'pt', limit: 3 });
assert(r1[0]?.id === 'T4_BAG@1', 'search PT com hint de encantamento', r1.map((i) => i.id).join(','));
const r2 = searchItems('adept bag', { locale: 'en', limit: 5 });
assert(r2.map((i) => i.id).join(',') === 'T4_BAG,T4_BAG@1,T4_BAG@2,T4_BAG@3,T4_BAG@4', 'search EN mantém ordem por relevância', r2.map((i) => i.id).join(','));
const r3 = searchItems('T4_BAG', { locale: 'en', limit: 5 });
assert(r3.map((i) => i.id).join(',') === 'T4_BAG,T4_BAG@1,T4_BAG@2,T4_BAG@3,T4_BAG@4', 'search por id mantém variantes encantadas', r3.map((i) => i.id).join(','));

// ---- craft: setup fee now applied (8% + 2.5%) ----
// recipe T4_BAG@1: 8x T4_CLOTH_LEVEL1@1 + 8x T4_LEATHER_LEVEL1@1 + 192x T4_RUNE, amount 1
const gRecipe = getRecipe('T4_BAG@1')!;
if (!gRecipe) throw new Error('missing T4_BAG@1 recipe — regenere os dados');
const prices: MarketPrice[] = [
  mk('T4_CLOTH_LEVEL1@1', 'Bridgewatch', 400, 300),
  mk('T4_LEATHER_LEVEL1@1', 'Lymhurst', 420, 350),
  mk('T4_RUNE', 'Caerleon', 60, 55),
  mk('T4_CLOTH', 'Bridgewatch', 150, 100), // para a receita base T4_BAG (8x cloth cru)
  mk('T4_LEATHER', 'Bridgewatch', 180, 120),
  mk('T4_BAG', 'Bridgewatch', 9500, 7900),
  mk('T4_BAG@1', 'Narnia', 999999, 1), // fake city, live price — must NOT leak into picks
  mk('T4_BAG@1', 'Black Market', 0, 11000),
  mk('T4_BAG@1', 'Bridgewatch', 9500, 7900),
];
const craft = calcCraft({
  itemId: 'T4_BAG@1', recipe: gRecipe, prices, buyCity: 'Bridgewatch', sellCity: 'Black Market',
  settings: { rrr: 0.152, buyMode: 'instant', salesTaxPct: 8, setupFeePct: 2.5 },
});
const matCost = (8 * 400 + 8 * 420 + 192 * 60) * (1 - 0.152); // instant buy = sell_price_min, RRR-adjusted
const revenue = 11000 * (1 - 0.08) * (1 - 0.025);
eq(craft.materialCost, matCost, 'craft materialCost (RRR)');
eq(craft.revenue, revenue, 'craft revenue aplica salesTax E setupFee (mudança: antes só salesTax)');
eq(craft.profit, revenue - matCost, 'craft profit');
eq(craft.profitPctOfCost, (revenue - matCost) / matCost, 'craft profitPctOfCost');
assert(craft.materials.every((m) => m.usedCity !== 'Narnia'), 'cidades fake ignoradas');
assert(craft.materials.find((m) => m.id === 'T4_RUNE')!.usedCity === 'Caerleon', 'rune comprada onde tem preço (fallback)');

// Preço incompleto/antigo não pode produzir um resultado de lucro válido.
const missingIngredientCraft = calcCraft({
  itemId: 'T4_BAG@1', recipe: gRecipe,
  prices: [prices[0], prices[1], prices[7], prices[8]],
  buyCity: 'Bridgewatch', sellCity: 'Black Market',
  settings: { rrr: 0.152, buyMode: 'instant', salesTaxPct: 8, setupFeePct: 2.5 },
});
assert(!missingIngredientCraft.ok && missingIngredientCraft.reason === 'missing-price', 'craft com ingrediente sem preço não declara lucro válido');
const staleOutputCraft = calcCraft({
  itemId: 'T4_BAG@1', recipe: gRecipe,
  prices: [...prices.filter((p) => p.item_id !== 'T4_BAG@1'), mk('T4_BAG@1', 'Black Market', 11000, 11000, true)],
  buyCity: 'Bridgewatch', sellCity: 'Black Market',
  settings: { rrr: 0.152, buyMode: 'instant', salesTaxPct: 8, setupFeePct: 2.5 },
});
assert(!staleOutputCraft.ok && staleOutputCraft.reason === 'missing-price', 'craft com preço de saída velho não declara lucro válido');

// ---- craft: sellMode 'order' vende pelo sell order do destino (antes só havia venda instantânea) ----
// Thetford tem SÓ sell order (buy_price_max = 0): na venda instantânea não dá
// para vender lá; com sellMode 'order', o salePrice é o sell_price_min.
const orderPrices: MarketPrice[] = [
  ...prices,
  mk('T4_BAG@1', 'Thetford', 10000, 0), // só sell order, sem buy order
];
const orderCraft = calcCraft({
  itemId: 'T4_BAG@1', recipe: gRecipe, prices: orderPrices, buyCity: 'Bridgewatch', sellCity: 'Thetford',
  settings: { rrr: 0.152, buyMode: 'instant', sellMode: 'order', salesTaxPct: 8, setupFeePct: 2.5 },
});
eq(orderCraft.salePrice, 10000, 'craft sellMode order usa o sell order do destino');
eq(orderCraft.revenue, 10000 * (1 - 0.08) * (1 - 0.025), 'craft sellMode order: receita com os mesmos impostos');
assert(orderCraft.ok && orderCraft.salePrice > 0, 'craft com venda em sell order fecha a conta');
const orderCityPrices = orderPrices.filter((p) => p.item_id !== 'T4_BAG@1' || p.city !== 'Narnia');
assert(bestSellCity(orderCityPrices, ['T4_BAG@1'], 'order')?.city === 'Thetford', 'bestSellCity em modo order acha cidade com só sell order');
assert(bestSellCity(orderPrices, ['T4_BAG@1'], 'instant', { includeRisky: true })?.city === 'Black Market', 'bestSellCity em modo instant ignora cidade sem buy order (fallback p/ risky)');

// ---- flip: best route (rows de T4_BAG@1) ----
const flip = calcBestFlip({ prices: [prices[6], prices[7], prices[8]], settings: { salesTaxPct: 4, setupFeePct: 0 } });
assert(flip !== null && flip.profitPerUnit > 0 && flip.sellCity === 'Narnia', 'flip acha a melhor cidade', JSON.stringify(flip));
const flipStale = calcBestFlip({ prices: [
  mk('T4_RUNE', 'Caerleon', 60, 55, true),
  mk('T4_RUNE', 'Martlock', 100, 60, true),
], settings: { salesTaxPct: 4, setupFeePct: 0 } });
assert(flipStale === null, 'flip ignora preços velhos (>7d)');

// ---- rank: universe ----
// flip não exige receita: item não-craftável com mercado entra no universo
const uni = rankUniverse({ minTier: 4, maxTier: 4, enchants: [0], maxItems: 60 });
assert(uni.length === 60, 'universe respeita maxItems');
assert(uni.every((i) => i.tier === 4 && i.ench === 0), 'universe filtra tier/ench');
assert(uni.some((i) => i.craftable === 0), 'universe de flip inclui item não-craftável');
const uni2 = rankUniverse({ minTier: 4, maxTier: 4, enchants: [0], maxItems: 60, excludeCategories: ['weapons'] });
assert(uni2.length === 60 && uni2.every((i) => i.cat !== 'weapons'), 'universe exclui categoria');

// ---- rank: grupos de categoria (RANK_GROUPS/rankGroupPredicate) ----
const resourcePred = rankGroupPredicate(['resource'])!;
assert(resourcePred({ id: 'T4_METALBAR', cat: 'crafting' } as ItemIndexEntry), 'recurso refinado entra no grupo resource');
assert(resourcePred({ id: 'T6_PLANKS_LEVEL3@3', cat: 'resource' } as ItemIndexEntry), 'recurso encantado entra no grupo resource');
assert(!resourcePred({ id: 'T4_2H_TOOL_AXE', cat: 'gathering' } as ItemIndexEntry), 'ferramenta de coleta NÃO é resource (fica em tool)');
assert(!resourcePred({ id: 'T1_ALCHEMY_COMMON', cat: 'crafting' } as ItemIndexEntry), 'insumo de alquimia NÃO é resource (fica em consumable)');
const toolPred = rankGroupPredicate(['tool'])!;
assert(toolPred({ id: 'T4_2H_TOOL_AXE', cat: 'gathering' } as ItemIndexEntry), 'ferramenta de coleta entra no grupo tool');
const consumablePred = rankGroupPredicate(['consumable'])!;
assert(consumablePred({ id: 'T1_ALCHEMY_COMMON', cat: 'crafting' } as ItemIndexEntry), 'alquimia entra no grupo consumable');
assert(!consumablePred({ id: 'T4_METALBAR', cat: 'crafting' } as ItemIndexEntry), 'recurso não vaza pro grupo consumable');
assert(rankGroupPredicate([]) === undefined, 'sem grupos = sem predicado (tudo passa)');
// matchItem dentro do universe: só itens do grupo tool passam
const uniTool = rankUniverse({ minTier: 4, maxTier: 4, enchants: [0], maxItems: 60, matchItem: toolPred });
assert(uniTool.length > 0 && uniTool.every((i) => i.cat === 'gathering'), 'matchItem restringe o universe ao grupo');

// ---- rank: scoreFlipItem (pure, fictional) — flip = instant buy numa cidade, instant sell noutra ----
// Thetford vende a 10.000 (instant buy); Martlock paga 12.000 (lance, instant sell).
// Net = 12000 × (1-8%) × (1-2,5%) = 10764 → lucro 764 (7,64%).
const spear = getItem('T4_2H_SPEAR');
assert(spear !== undefined, 'T4_2H_SPEAR indexado para o teste de flip');
const flipPrices = [
  mk('T4_2H_SPEAR', 'Thetford', 10000, 9000),
  mk('T4_2H_SPEAR', 'Martlock', 10500, 12000),
  mk('T4_2H_SPEAR', 'Bridgewatch', 11000, 9500),
  // Caerleon: compra mais BARATA que Thetford (9.500 < 10.000), mas é zona de
  // risco — sem opt-in não pode ser escolhida nem para comprar nem para vender
  mk('T4_2H_SPEAR', 'Caerleon', 9500, 13000),
  mk('T4_2H_SPEAR', 'Black Market', 0, 999999),
  // q2: Martlock paga uma fortuna, mas ninguém tem oferta de venda em q2 —
  // se a quality vazar do scan, o lucro fantasma aparece aqui
  mk('T4_2H_SPEAR', 'Thetford', 0, 500, false, 2),
  mk('T4_2H_SPEAR', 'Martlock', 0, 999999, false, 2),
];
const flipOpt = { quality: 1, sellCity: 'best', sellScope: 'safe', salesTaxPct: 8, setupFeePct: 2.5 } as const;
const flipEntry = spear ? scoreFlipItem(spear, flipPrices, flipOpt) : null;
assert(flipEntry !== null, 'scoreFlipItem pontua o flip instant→instant');
if (flipEntry) {
  // melhor rota: comprar em Thetford (10.000) e vender em Martlock (12.000);
  // Bridgewatch paga só 9.500 e vender pra Martlock comprando lá é spread negativo
  eq(flipEntry.buyPrice, 10000, 'flip buyPrice = instant buy de Thetford');
  eq(flipEntry.salePrice, 12000, 'flip salePrice = melhor lance (Martlock)');
  eq(flipEntry.netPrice, 10764, 'flip netPrice após 8%+2,5%');
  eq(flipEntry.profit, 764, 'flip profit');
  eq(flipEntry.profitPct, 764 / 10000, 'flip profitPct sobre o preço de compra');
  assert(flipEntry.buyCity === 'Thetford' && flipEntry.sellCity === 'Martlock', 'flip compra em Thetford e vende em Martlock');
  // scannedAt = data do lance exato usado na venda (mk() usa when = now - 1h)
  assert(flipEntry.scannedAt !== null && Math.abs(Date.now() - flipEntry.scannedAt - 3_600_000) < 300_000, 'scannedAt = data do lance de venda (~1h atrás)');
}
// risco: escopo 'safe' — a compra ignora Caerleon (o buy mais barato do fixture!)
// e a eleição 'best' da venda ignora Caerleon e Black Market (999.999)
const flipSafe = spear ? scoreFlipItem(spear, flipPrices, { ...flipOpt, sellScope: 'safe' }) : null;
assert(flipSafe !== null && flipSafe.buyCity === 'Thetford' && flipSafe.sellCity === 'Martlock', "escopo 'safe': compra em Thetford e venda em Martlock (Caerleon/BM fora dos dois lados)");
// escopo 'all': compra em Caerleon (buy mais barato), venda na BM
const flipAll = spear ? scoreFlipItem(spear, flipPrices, { ...flipOpt, sellScope: 'all' }) : null;
assert(flipAll !== null && flipAll.sellCity === 'Black Market' && flipAll.salePrice === 999999, "escopo 'all': vende na Black Market");
assert(flipAll !== null && flipAll.buyCity === 'Caerleon', "escopo 'all': compra em Caerleon (buy mais barato)");
// escopo 'risky': venda SÓ em Caerleon/BM (Martlock 12.000 fica de fora) e compra liberada
const flipRisky = spear ? scoreFlipItem(spear, flipPrices, { ...flipOpt, sellScope: 'risky' }) : null;
assert(flipRisky !== null && flipRisky.sellCity === 'Black Market' && flipRisky.buyCity === 'Caerleon', "escopo 'risky': venda só em Caerleon/BM, compra em Caerleon");
// fixture dedicado: venda segura MELHOR que a de risco — prova que 'risky' tira
// Martlock da eleição e que 'safe'/'all' a escolhem
const scopePrices = [
  mk('T4_2H_SPEAR', 'Thetford', 10000, 9000),
  mk('T4_2H_SPEAR', 'Martlock', 11000, 12000), // melhor venda no geral
  mk('T4_2H_SPEAR', 'Black Market', 0, 11000), // venda de risco, pior que Martlock
];
assert(scoreFlipItem(spear!, scopePrices, { ...flipOpt, sellScope: 'safe' })?.sellCity === 'Martlock', "escopo 'safe' ignora a BM mesmo com Martlock disponível");
assert(scoreFlipItem(spear!, scopePrices, { ...flipOpt, sellScope: 'all' })?.sellCity === 'Martlock', "escopo 'all' escolhe a melhor venda (Martlock)");
assert(scoreFlipItem(spear!, scopePrices, { ...flipOpt, sellScope: 'risky' })?.sellCity === 'Black Market', "escopo 'risky' vende SÓ em Caerleon/BM");
// qualidade filtrada: com quality 2 não há rota (niguém vende em q2) —
// se q1 vazar, o lance de 999999 em Martlock viraria lucro fantasma
const flipQ2 = spear ? scoreFlipItem(spear, flipPrices.filter((p) => p.quality === 1), { ...flipOpt, quality: 2 }) : null;
assert(flipQ2 === null, 'scoreFlipItem respeita a quality pedida (q2 sem oferta de venda = null)');
// scan 'all' (scoreFlipUniverse): uma entrada por (item, qualidade) com preço
// vivo — q1 (Thetford→Martlock) e q2 (Bridgewatch→Martlock) no mesmo resultado,
// cada uma carimbada com a qualidade certa
const allPrices = [
  ...flipPrices,
  mk('T4_2H_SPEAR', 'Bridgewatch', 2000, 999999, false, 2), // compra q2 em Bridgewatch (instant buy 2.000)
  mk('T4_2H_SPEAR', 'Martlock', 0, 2500, false, 2), // vende q2 em Martlock (lance 2.500)
];
const byId = new Map<string, typeof allPrices>();
for (const p of allPrices) {
  const arr = byId.get(p.item_id);
  if (arr) arr.push(p);
  else byId.set(p.item_id, [p]);
}
if (spear) {
  const allEntries = scoreFlipUniverse([spear], byId, { quality: 'all', sellCity: 'best', sellScope: 'safe', salesTaxPct: 8, setupFeePct: 2.5 });
  const q1Entry = allEntries.find((e) => e.quality === 1);
  const q2Entry = allEntries.find((e) => e.quality === 2);
  assert(allEntries.length === 2 && q1Entry && q2Entry, "scan 'all' gera uma entrada por qualidade com preço vivo");
  assert(q1Entry.buyCity === 'Thetford' && q1Entry.sellCity === 'Martlock', "scan 'all': entrada q1 = flip Thetford→Martlock");
  assert(q2Entry.buyCity === 'Bridgewatch' && q2Entry.sellCity === 'Martlock', "scan 'all': entrada q2 = flip Bridgewatch→Martlock");
  assert(allEntries.every((e) => e.quality === 1 || e.quality === 2), "scan 'all' não inventa qualidades sem preço");
  const q1Only = scoreFlipUniverse([spear], byId, { quality: 1, sellCity: 'best', sellScope: 'safe', salesTaxPct: 8, setupFeePct: 2.5 });
  assert(q1Only.length === 1 && q1Only[0].quality === 1, 'scan de qualidade única mantém o comportamento de antes');
}
// cidade fixa: só venda em Martlock (escolha explícita não é bloqueada pelo
// risco) — e a compra continua fora de Caerleon mesmo assim
const flipFixed = spear ? scoreFlipItem(spear, flipPrices, { ...flipOpt, sellCity: 'Martlock' }) : null;
assert(flipFixed !== null && flipFixed.sellCity === 'Martlock' && flipFixed.buyCity === 'Thetford', 'sellCity fixa restringe o lado da venda (e o da compra segue seguro)');
// sem preço de venda vivo em lugar nenhum → null
assert(spear ? scoreFlipItem(spear, [mk('T4_2H_SPEAR', 'Thetford', 10000, 0)], flipOpt) === null : true, 'flip sem lance vivo = null');

// ---- enchant: comprar pronto vs. craftar ----
// soma por material (RRR por linha) difere de matCost por ~1e-12 → tolerância
eq(craftMaterialCost(gRecipe, prices, { buyMode: 'instant', rrr: 0.152 }).cost, matCost, 'craftMaterialCost alinhado com calcCraft');
const fam = enchantFamilyIds('T4_BAG');
assert(fam.length === 4 && fam[3] === 'T4_BAG@3', 'família de encantamento T4_BAG → .0..@3');
assert(enchantFamilyIds('T4_BAG@2').length === 4, 'aceita id com sufixo @n como entrada');

// história: comprar o .1 pronto é mais barato que craftar (oferta BW 9500 vs custo 15331.84)
const cmp = compareEnchants('T4_BAG', prices, { buyMode: 'instant', rrr: 0.152 });
assert(cmp.length === 4, 'compareEnchants devolve 4 níveis');
const row1 = cmp.find((r) => r.ench === 1)!;
// comprar pronto = menor OFERTA viva (sell_price_min); BM aqui só paga 11000 (lance), não vende
assert(row1.buyPrice === 9500 && row1.buyCity === 'Bridgewatch', 'comprar pronto = menor oferta viva (BW 9500)');
eq(row1.craftCost, matCost, 'craft .1 = craftMaterialCost');
assert(row1.cheaper === 'buy', 'veredito: comprar pronto é mais barato');
eq(row1.savings, matCost - 9500, 'savings .1 = custo de craft - oferta');
// plano de compra: o que comprar em cada cidade (soma fecha com o custo, prata à parte)
assert(row1.buyPlan.length > 0 && row1.buyPlan.every((c) => c.total > 0 && c.items.length > 0), 'plano de compra: cidades com itens e total');
assert(new Set(row1.buyPlan.map((c) => c.city)).size === row1.buyPlan.length, 'plano de compra: cidades sem repetição');
const bag1Recipe = getRecipe('T4_BAG@1')!;
eq(
  row1.buyPlan.reduce((s, c) => s + c.total, 0) + bag1Recipe.silver,
  (row1.craftCost ?? 0) * bag1Recipe.amount,
  'plano de compra: subtotais + prata fixa = custo de craft × amount',
);
const row0 = cmp.find((r) => r.ench === 0)!;
assert(JSON.stringify(row0.ingredients.map(({ id, count }) => ({ id, count }))) === JSON.stringify(getRecipe('T4_BAG')?.resources), '.0 informa os materiais da receita base');
assert(JSON.stringify(cmp.find((r) => r.ench === 1)?.ingredients.map(({ id, count }) => ({ id, count }))) === JSON.stringify(getRecipe('T4_BAG@1')?.resources), '.1 informa os materiais da receita encantada');
const royalTree = expandRecipeTree('T4_ARMOR_LEATHER_ROYAL');
assert(royalTree[0]?.id === 'T4_ARMOR_LEATHER_SET1' && royalTree[0].components[0]?.id === 'T4_LEATHER', 'árvore de craft expande componentes fabricáveis');
assert(royalTree[0]?.components[0]?.count === 16 && royalTree[0].components[0].components.some((part) => part.id === 'T4_HIDE' && part.count === 32), 'árvore de craft mostra quantidades totais de matérias-primas');
const royalSigilNode = royalTree.find((part) => part.id === 'QUESTITEM_TOKEN_ROYAL_T4');
assert(royalSigilNode?.count === 4 && royalSigilNode.components[0]?.count === 36, 'árvore multiplica materiais pela quantidade total de sigilos');
assert(displayName('QUESTITEM_TOKEN_ARENA_CRYSTAL', 'pt') === 'Selo da Arena' && displayName('QUESTITEM_TOKEN_ARENA_CRYSTAL', 'en') === 'Arena Sigil', 'nome de selo de arena omite identificador técnico');
assert(expandRecipeTree('T4_ARMOR_LEATHER_ROYAL', 0)[0]?.components.length === 0, 'árvore de craft respeita limite de profundidade');
const royalRecipe = getRecipe('T4_ARMOR_LEATHER_ROYAL')!;
assert(royalRecipe.resources.some((r) => r.id === 'QUESTITEM_TOKEN_ROYAL_T4' && r.count === 4), 'Royal Jacket inclui 4 Royal Sigils');
assert(royalRecipe.alternatives?.length === 2 && royalRecipe.alternatives.every((path) => path.resources.some((r) => r.id === 'QUESTITEM_TOKEN_ROYAL_T4' && r.count === 4)), 'Royal Jacket mantém as três opções de armadura');
assert(getRecipe('T4_CAPEITEM_FW_BRIDGEWATCH@1')?.resources.some((r) => r.id === 'T4_CAPE@1'), 'recurso de receita respeita @enchantmentlevel do dump');
const royalCompare = compareEnchants('T4_ARMOR_LEATHER_ROYAL', [
  mk('T4_ARMOR_LEATHER_SET1', 'Bridgewatch', 100, 90),
  mk('T4_ARMOR_LEATHER_SET2', 'Bridgewatch', 80, 70),
  mk('T4_ARMOR_LEATHER_SET3', 'Bridgewatch', 60, 50),
  mk('QUESTITEM_TOKEN_ROYAL_T4', 'Bridgewatch', 10, 8),
], { buyMode: 'instant', rrr: 0 });
const royalIngredients = royalCompare.find((row) => row.ench === 0)?.ingredients ?? [];
assert(royalIngredients.some((r) => r.id === 'T4_ARMOR_LEATHER_SET3') && royalIngredients.some((r) => r.id === 'QUESTITEM_TOKEN_ROYAL_T4'), 'encantamento apresenta a rota Royal mais barata completa');

const altRecipe = {
  resources: [{ id: 'ALT_EXPENSIVE', count: 1 }],
  alternatives: [{ resources: [{ id: 'ALT_CHEAP', count: 1 }], amount: 2, silver: 1 }],
  amount: 1, silver: 0,
} satisfies Recipe;
const altPrices = [
  mk('ALT_EXPENSIVE', 'Bridgewatch', 100, 90),
  mk('ALT_CHEAP', 'Bridgewatch', 5, 4),
  mk('ALT_OUTPUT', 'Black Market', 0, 1000),
];
const altCraft = calcCraft({
  itemId: 'ALT_OUTPUT', recipe: altRecipe, prices: altPrices,
  buyCity: 'Bridgewatch', sellCity: 'Black Market',
  settings: { rrr: 0, buyMode: 'instant', salesTaxPct: 0, setupFeePct: 0 },
});
eq(altCraft.materialCost, 5, 'craft soma o custo dos materiais do lote');
eq(altCraft.totalCost, 6, 'craft inclui prata fixa da alternativa');
assert(altCraft.amountPerCraft === 2, 'craft preserva a quantidade produzida pela alternativa');
eq(altCraft.revenue, 2000, 'craft calcula receita pela quantidade produzida pela alternativa');
eq(altCraft.profit, 1994, 'craft calcula lucro após custo total do lote');
assert(altCraft.materials[0]?.id === 'ALT_CHEAP', 'craft expõe ingredientes da alternativa escolhida');
eq(craftMaterialCost(altRecipe, altPrices, { buyMode: 'instant', rrr: 0 }).cost, 3, 'custo de craft inclui prata e divide pela quantidade produzida');

const noReturnRecipe = {
  resources: [
    { id: 'NO_RETURN', count: 4, maxReturnAmount: 0 },
    { id: 'CAPPED_RETURN', count: 4, maxReturnAmount: 1 },
  ],
  amount: 1, silver: 0,
} satisfies Recipe;
const noReturnPrices = [
  mk('NO_RETURN', 'Bridgewatch', 10, 8),
  mk('CAPPED_RETURN', 'Bridgewatch', 10, 8),
  mk('NO_RETURN_OUTPUT', 'Black Market', 0, 1000),
];
const noReturnCraft = calcCraft({
  itemId: 'NO_RETURN_OUTPUT', recipe: noReturnRecipe, prices: noReturnPrices,
  buyCity: 'Bridgewatch', sellCity: 'Black Market',
  settings: { rrr: 0.5, buyMode: 'instant', salesTaxPct: 0, setupFeePct: 0 },
});
eq(noReturnCraft.materials[0]?.effectiveCount ?? 0, 4, 'ingrediente sem retorno não recebe RRR');
eq(noReturnCraft.materials[1]?.effectiveCount ?? 0, 3, 'máximo retornável limita o RRR do ingrediente');
eq(craftMaterialCost(noReturnRecipe, noReturnPrices, { buyMode: 'instant', rrr: 0.5 }).cost, 70, 'custo aplica limites de retorno por ingrediente');

const refineRecipe = { resources: [{ id: 'REFINE_RAW', count: 2 }], amount: 1, silver: 3 } satisfies Recipe;
const refinePrices = [mk('REFINE_RAW', 'Fort Sterling', 10, 8), mk('REFINE_OUTPUT', 'Fort Sterling', 100, 90)];
const refine = calcRefining({
  itemId: 'REFINE_OUTPUT', recipe: refineRecipe, prices: refinePrices,
  buyCity: 'Fort Sterling', sellCity: 'Fort Sterling',
  settings: { rrr: 0.367, buyMode: 'instant', salesTaxPct: 0, setupFeePct: 0 },
  stationFeePerAction: 25,
});
eq(refine.materialCost, 12.66, 'refino aplica RRR à receita e preserva o custo dos materiais');
eq(refine.totalCost, 40.66, 'refino soma prata da receita e taxa informada da estação');
eq(refine.profit, 49.34, 'refino calcula retorno líquido depois da taxa da estação');
assert(refine.stationFeePerAction === 25, 'refino expõe a taxa informada por ação');
const cost0 = (8 * 150 + 8 * 180) * (1 - 0.152); // 8x T4_CLOTH + 8x T4_LEATHER, RRR
assert(row0.buyPrice === 9500 && row0.cheaper === 'craft', '.0: craft dos crus é mais barato que comprar pronto');
eq(row0.craftCost, cost0, '.0: craftCost = crus × RRR');
// craft mais barato: oferta caríssima no .0 (ingredientes crus presentes)
const expensive = compareEnchants('T4_BAG', [
  mk('T4_CLOTH', 'Bridgewatch', 400, 300),
  mk('T4_LEATHER', 'Lymhurst', 420, 350),
  mk('T4_BAG', 'Bridgewatch', 99999, 0),
], { buyMode: 'instant', rrr: 0 });
const r0x = expensive.find((r) => r.ench === 0)!;
assert(r0x.cheaper === 'craft' && r0x.savings < 0, 'veredito: craftar mais barato quando oferta é cara');
// ingrediente sem preço → craft = null (não compara com custo parcial livre)
const missingIng = compareEnchants('T4_BAG', [mk('T4_BAG', 'Bridgewatch', 9500, 7900), ...prices.filter((p) => p.item_id === 'T4_BAG')], { buyMode: 'instant', rrr: 0.152 })[0];
assert(missingIng.craftCost === null && missingIng.missing.length === 2, 'ingrediente sem preço → sem veredito (não vira lucro grátis)');

// ---- diários e trabalhadores (dado gerado do dump + preços fictícios) ----
// Coleta T4 lenhador: base 48 ÷ pesos 1889/100/10/1 (94,45/5/0,5/0,05%).
const woodPrices = [
  mk('T4_JOURNAL_WOOD_EMPTY', 'Lymhurst', 1000, 800),
  mk('T4_JOURNAL_WOOD_FULL', 'Caerleon', 6000, 5000),
  mk('T4_WOOD', 'Caerleon', 100, 90),
  mk('T4_WOOD_LEVEL1@1', 'Caerleon', 500, 400),
  mk('T4_WOOD_LEVEL2@2', 'Caerleon', 2500, 2000),
  mk('T4_WOOD_LEVEL3@3', 'Caerleon', 12500, 10000),
];
const jWood = calcJournal({
  typeKey: 'wood', tier: 4, yieldPct: 100,
  buyCity: 'Lymhurst', sellCity: 'Caerleon', buyMode: 'instant', sellMode: 'order',
  salesTaxPct: 0, setupFeePct: 0, prices: woodPrices,
});
eq(jWood.returns.find((r) => r.id === 'T4_WOOD')!.count, 45.336, 'diário T4: peso 1889/2000 no encantamento .0', 1e-9);
eq(jWood.returns.reduce((s, r) => s + r.count, 0), 48, 'diário T4: loot da lootlist soma o baselootamount');
eq(jWood.grossValue, 45.336 * 100 + 2.4 * 500 + 0.24 * 2500 + 0.024 * 12500, 'diário T4: EV com preços fictícios conhecidos');
assert(jWood.journalCost === 1000 && jWood.journalCostSource === 'market', 'diário T4: custo do mercado (instant buy)');
eq(jWood.fillFame, 1800, 'diário T4: fama pra encher (coleta, maxfame do dump)');
eq(jWood.netValue, jWood.grossValue, 'diário T4: sem taxas informadas, líquido = bruto');
// O trabalhador devolve o diário vazio: lucro é recorrente, sem subtrair o diário.
eq(jWood.profit, jWood.netValue, 'diário T4: lucro médio recorrente = líquido (diário volta vazio)');
eq(jWood.firstCycleProfit, jWood.netValue - 1000, 'diário T4: 1ª rodada amortiza a compra do diário');
assert(jWood.fullJournalPrice === 6000, 'diário T4: preço do journal cheio no mercado disponível para comparação');
eq(jWood.sellFullNet, 6000, 'diário T4: sem taxas informadas, líquido da venda do cheio = preço cheio');

// Pescador T8 a 150%: lootlist real do cliente — 1 alga (peso 184, qtd 14),
// 6 peixes comuns (peso 600, água doce E salgada) e 24 raros (peso 35).
const fishPrices = [
  mk('T8_JOURNAL_FISHING_EMPTY', 'Caerleon', 2000, 1500),
  mk('T8_JOURNAL_FISHING_FULL', 'Caerleon', 9000, 8000),
  mk('T1_SEAWEED', 'Caerleon', 200, 150),
  mk('T8_FISH_FRESHWATER_ALL_COMMON', 'Caerleon', 300, 250),
  mk('T8_FISH_SALTWATER_ALL_COMMON', 'Caerleon', 280, 240),
];
const jFish = calcJournal({
  typeKey: 'fishing', tier: 8, yieldPct: 150,
  buyCity: 'Caerleon', sellCity: 'Caerleon', buyMode: 'instant', sellMode: 'order',
  salesTaxPct: 0, setupFeePct: 0, prices: fishPrices,
});
const rollsT8 = 25.119 * 1.5;
eq(jFish.returns.find((r) => r.id === 'T1_SEAWEED')!.count, rollsT8 * (184 / 4624) * 14, 'pescador T8: EV da alga (peso 184, qtd 14)', 0.01);
eq(jFish.returns.find((r) => r.id === 'T8_FISH_FRESHWATER_ALL_COMMON')!.count, rollsT8 * (600 / 4624), 'pescador T8: EV de cada comum (peso 600)', 0.01);
assert(jFish.returns.some((r) => r.id === 'T8_FISH_SALTWATER_ALL_COMMON'), 'pescador T8: lootlist inclui peixe de água salgada');
eq(jFish.returns.reduce((s, r) => s + r.count, 0), 57.18, 'pescador T8: total esperado ≈ 57,2 peixes', 0.05);
eq(jFish.fillFame, 8320, 'pescador T8: fama própria de pesca pra encher');

// Troféu T2 do pescador: sempre 1 troféu por journal (×1,5 a 150%).
const jTrophy = calcJournal({
  typeKey: 'trophy_fishing', tier: 2, yieldPct: 150,
  buyCity: 'Caerleon', sellCity: 'Caerleon', buyMode: 'instant', sellMode: 'order',
  salesTaxPct: 0, setupFeePct: 0,
  prices: [mk('T2_FURNITUREITEM_TROPHY_FISH', 'Caerleon', 5000, 4500)],
});
assert(jTrophy.returns.length === 1 && jTrophy.returns[0].id === 'T2_FURNITUREITEM_TROPHY_FISH', 'troféu T2: retorno único do troféu do tier');
eq(jTrophy.returns[0].count, 1.5, 'troféu T2 a 150%: 1,5 troféu (base 1 × rendimento)');
eq(jTrophy.fillFame, 2160, 'troféu T2: fama do dump bate com a wiki');
eq(jTrophy.grossValue, 1.5 * 5000, 'troféu T2: EV com preço fictício');
assert(jTrophy.journalCostSource === 'npc' && jTrophy.journalCost === 500, 'troféu T2: sem preço de diário no mercado, custo NPC do dump');

// Mercenário T6 a 150%: silveramount 2690 do dump; acima de 100% o rendimento é
// chance de prata dobrada — o valor esperado continua base × rendimento.
const jMerc = calcJournal({
  typeKey: 'mercenary', tier: 6, yieldPct: 150,
  buyCity: 'Caerleon', sellCity: 'Caerleon', buyMode: 'instant', sellMode: 'order',
  salesTaxPct: 0, setupFeePct: 0, prices: [mk('T6_JOURNAL_MERCENARY_EMPTY', 'Bridgewatch', 9000, 8000)],
});
eq(jMerc.silverReturn!, 2690 * 1.5, 'mercenário T6 a 150%: EV = base × 1,5 (chance de dobrar)');
assert(jMerc.returns.length === 0, 'mercenário T6: retorno é prata, não itens');
assert(jMerc.journalCostSource === 'npc' && jMerc.journalCost === 8000, 'mercenário T6: cidade sem preço → custo NPC do dump');
eq(jMerc.profit, 2690 * 1.5, 'mercenário T6: lucro recorrente = prata esperada (diário volta vazio)');
eq(jMerc.firstCycleProfit, 2690 * 1.5 - 8000, 'mercenário T6: 1ª rodada amortiza a compra do diário');

// Recurso sem preço vivo não vira lucro silencioso.
const jMissing = calcJournal({
  typeKey: 'wood', tier: 4, yieldPct: 100, buyCity: 'Lymhurst', sellCity: 'Caerleon',
  buyMode: 'instant', sellMode: 'order', salesTaxPct: 0, setupFeePct: 0,
  prices: [mk('T4_JOURNAL_WOOD_EMPTY', 'Lymhurst', 1000, 800),
  mk('T4_JOURNAL_WOOD_FULL', 'Caerleon', 6000, 5000), mk('T4_WOOD', 'Caerleon', 100, 90)],
});
assert(!jMissing.ok && jMissing.reason === 'missing-price' && jMissing.missingPrice, 'diário T4: encantamento sem preço → resultado incompleto, não custo 0');
assert(jMissing.returns.filter((r) => r.missingPrice).every((r) => r.value === 0), 'diário T4: linhas sem preço valem 0 mas ficam marcadas');

// Taxas de venda do site (imposto + taxa de anúncio) incidem no valor bruto.
const jTaxed = calcJournal({
  typeKey: 'wood', tier: 4, yieldPct: 100, buyCity: 'Lymhurst', sellCity: 'Caerleon',
  buyMode: 'instant', sellMode: 'order', salesTaxPct: 8, setupFeePct: 2.5, prices: woodPrices,
});
eq(jTaxed.netValue, jWood.grossValue * 0.92 * 0.975, 'diário T4: líquido aplica imposto e taxa de anúncio');
eq(jTaxed.sellFullNet, 6000 * 0.92 * 0.975, 'diário T4: líquido da venda do cheio aplica as mesmas taxas');

// Custo do vazio caiu para o NPC: distinguir "sem dado" de "dado sem preço no lado escolhido".
const jSide = calcJournal({
  typeKey: 'wood', tier: 4, yieldPct: 100, buyCity: 'Lymhurst', sellCity: 'Caerleon',
  buyMode: 'order', sellMode: 'order', salesTaxPct: 0, setupFeePct: 0,
  // linha viva, mas só com OFERTA de venda (buy orders = 0) e modo = ordem de compra
  prices: [mk('T4_JOURNAL_WOOD_EMPTY', 'Lymhurst', 1000, 0),
  mk('T4_JOURNAL_WOOD_FULL', 'Caerleon', 6000, 5000), mk('T4_WOOD', 'Caerleon', 100, 90)],
});
assert(jSide.journalCostSource === 'npc' && jSide.journalCostUnavailable === 'no-side-price',
  'diário T4: linha viva sem ordens de compra → no-side-price (troque o modo), não "sem scan"');
const jNoData = calcJournal({
  typeKey: 'wood', tier: 4, yieldPct: 100, buyCity: 'Lymhurst', sellCity: 'Caerleon',
  buyMode: 'instant', sellMode: 'order', salesTaxPct: 0, setupFeePct: 0,
  prices: [mk('T4_JOURNAL_WOOD_FULL', 'Caerleon', 6000, 5000), mk('T4_WOOD', 'Caerleon', 100, 90)],
});
assert(jNoData.journalCostSource === 'npc' && jNoData.journalCostUnavailable === 'no-data',
  'diário T4: vazio sem linha nenhuma na cidade → no-data (sem scan recente)');
// rank: ordenar por lucro líquido absoluto muda o topo quando o material é caro.
const rankEntries = [
  { profit: 90, profitPct: 0.9, itemId: 'B_BARATO' },
  { profit: 90_000, profitPct: 0.09, itemId: 'A_CARO' },
] as Parameters<ReturnType<typeof rankComparator>>[0][];
const byProfit = [...rankEntries].sort(rankComparator('profit'));
const byPct = [...rankEntries].sort(rankComparator('profitPct'));
assert(byProfit[0].itemId === 'A_CARO' && byPct[0].itemId === 'B_BARATO',
  'rank: sortBy profit coloca maior lucro absoluto no topo; pct mantém maior margem');

// ---- transmutação (tabelas de referência da wiki, 19/11/2026) ----
// Um passo: T5.0 → T6.0 custa 1.250 (tabela tier-up).
const tOne = planTransmute('ore', 5, 0, 6, 0);
assert(tOne.steps.length === 1 && tOne.steps[0].fee === 1250 && tOne.totalFee === 1250, 'transmute T5.0→T6.0: um passo, fee 1.250');
eq(tOne.totalFee, 1250, 'transmute T5.0→T6.0: fee total');

// Encantamento mantém o tier: T6.0 → T6.3 = 3.000 + 6.000 + 19.800.
const tEnch = planTransmute('ore', 6, 0, 6, 3);
eq(tEnch.totalFee, 3000 + 6000 + 19800, 'transmute T6.0→T6.3: sobe .1→.2→.3 pela tabela da linha T6');

// A ordem importa: T4.0→T6.1 — tier primeiro (781+1250+3000=5031) é mais barato
// que encantamento primeiro (1500+1563+2500=5563). O plano minimiza sobre estados.
const tOrder = planTransmute('ore', 4, 0, 6, 1);
eq(tOrder.totalFee, 781 + 1250 + 3000, 'transmute T4.0→T6.1: caminho mais barato é tier primeiro');
assert(tOrder.steps[0].kind === 'tier' && tOrder.steps[1].kind === 'tier' && tOrder.steps[2].kind === 'enchant', 'transmute T4.0→T6.1: ordem dos passos');

// Subir direto T4.0→T8.0: 781+1250+2500+5000.
const tLong = planTransmute('fiber', 4, 0, 8, 0);
eq(tLong.totalFee, 781 + 1250 + 2500 + 5000, 'transmute T4.0→T8.0: soma das quatro subidas de tier');

// Pedra tem tabela própria no cliente — inclusive encantada, que a wiki não lista.
const tStone = planTransmute('stone', 4, 0, 8, 0);
eq(tStone.totalFee, 1180 + 2640 + 5640 + 14080, 'transmute pedra T4→T8: tabela própria do dump');
const tStoneEnch = planTransmute('stone', 4, 0, 4, 1);
eq(tStoneEnch.totalFee, 1800, 'transmute pedra encantada: T4→T4.1 = 1.800 (receita do dump, ausente na wiki)');

// Discrepância T8 .3→.4: o cliente diz 748.440 (a wiki listava 784.440).
const tT84 = planTransmute('fiber', 8, 3, 8, 4);
eq(tT84.totalFee, 748440, 'transmute T8.3→T8.4: 748.440 do dump do cliente, não 784.440 da wiki');

// IDs de mercado: recurso encantado usa _LEVELn@n (convenção confirmada no capture de Thetford).
assert(transmuteResourceId('ore', 5, 2) === 'T5_ORE_LEVEL2@2', 'transmute: id encantado T5_ORE_LEVEL2@2');
assert(transmuteResourceId('stone', 6, 0) === 'T6_ROCK', 'transmute: pedra sem encantamento é T6_ROCK');

// Cálculo econômico: custo = recurso + fees (+ taxa da estação); alternativa de comprar direto exposta.
const tCalc = calcTransmute({
  plan: tOrder, quantity: 10, buyCity: 'Caerleon', sellCity: 'Bridgewatch',
  buyMode: 'instant', sellMode: 'order', salesTaxPct: 8, setupFeePct: 2.5, stationFeePer100Nutrition: 0,
  prices: [
    mk('T4_ORE', 'Caerleon', 300, 250),
    mk('T6_ORE_LEVEL1@1', 'Bridgewatch', 2000, 1800),
    mk('T6_ORE_LEVEL1@1', 'Caerleon', 2500, 2200),
  ],
});
assert(tCalc.ok, 'transmute calc: preços vivos nos dois lados');
eq(tCalc.sourceUnitPrice, 300, 'transmute calc: compra o recurso de origem a 300');
eq(tCalc.unitCost, 300 + 5031, 'transmute calc: custo unitário = recurso + fees');
eq(tCalc.totalCost, (300 + 5031) * 10, 'transmute calc: custo total × quantidade');
eq(tCalc.targetUnitPrice, 2000, 'transmute calc: venda por ordem = sell_price_min');
eq(tCalc.totalRevenue, 2000 * 0.92 * 0.975 * 10, 'transmute calc: receita líquida com imposto e taxa');
eq(tCalc.profit, 2000 * 0.92 * 0.975 * 10 - (300 + 5031) * 10, 'transmute calc: lucro');
eq(tCalc.directBuyTotal, 2500 * 10, 'transmute calc: alternativa comprar direto na cidade de compra');
assert(tCalc.directBuyTotal < (300 + 5031) * 10, 'transmute calc: comparar transmutar vs comprar direto');

// Taxa da estação de JOGADOR: o jogo mostra prata/100 nutrição e cobra
// ceil(nutrição × fee/100) por cima da base do cliente; nutrição ≈ 2,75 ×
// itemvalue do output. Ponto validado in game 06/12/2026: T5→T6 minério
// (output T6_ORE, itemvalue 8), fee 920 → 1.250 + ceil(22 × 9,2) = 1.453.
const tStation = calcTransmute({
  plan: tOne, quantity: 1, buyCity: 'Caerleon', sellCity: 'Bridgewatch',
  buyMode: 'instant', sellMode: 'instant', salesTaxPct: 0, setupFeePct: 0, stationFeePer100Nutrition: 920,
  prices: [mk('T5_ORE', 'Caerleon', 300, 250), mk('T6_ORE', 'Bridgewatch', 1500, 1400)],
});
eq(tStation.totalFee, 1250, 'transmute: taxa base do dump segue exposta');
eq(tStation.totalFeeWithStation, 1250 + 203, 'transmute: fee 920/100 nutrição = base + ceil(22 × 9,2) = 1.453 medido');
eq(tStation.unitCost, 300 + 1250 + 203, 'transmute: custo unitário inclui a taxa da estação');
eq(tStation.stationFeePer100Nutrition, 920, 'transmute: fee informada segue exposta');

// Sem preço vivo no destino: resultado incompleto, nunca lucro silencioso.
const tMissing = calcTransmute({
  plan: tOne, quantity: 1, buyCity: 'Caerleon', sellCity: 'Bridgewatch',
  buyMode: 'instant', sellMode: 'instant', salesTaxPct: 0, setupFeePct: 0, stationFeePer100Nutrition: 0,
  prices: [mk('T5_ORE', 'Caerleon', 300, 250)],
});
assert(!tMissing.ok && tMissing.reason === 'missing-price' && tMissing.targetMissing, 'transmute: destino sem preço → resultado incompleto, não custo 0');
eq(tMissing.totalFee, 1250, 'transmute: fee de referência segue exposta mesmo sem preço');

// ---------- Artifact Foundry / Energy Manipulator ----------
// Pontos conhecidos do jogo (handoff 4b): almas T4 custam 722 de prata na
// foundry = floor(625 × 1,156) — o floor é provado por 625×1,156=722,5→722;
// relíquia T8 = 46.240 = floor(40.000 × 1,156); runa T4 rende 75 por energia;
// alma T4 rende 7 por energia.
const fSilver = calcFoundry({
  targetId: foundryItemId('soul', 4), quantity: 1, buyCity: 'Caerleon', sellCity: 'Caerleon',
  buyMode: 'instant', sellMode: 'order', salesTaxPct: 0, setupFeePct: 0,
  prices: [mk('T4_RUNE', 'Caerleon', 10, 8), mk('UNIQUE_GVGTOKEN_GENERIC', 'Caerleon', 100, 90)],
});
const fSilverRoute = fSilver.routes.find((r) => r.kind === 'silver')!;
eq(fSilverRoute.craftCost, Math.floor(625 * 1.156) + 10, 'foundry: rota de prata cobra floor(base × 1,156) + insumo');
eq(fSilverRoute.craftCost, 732, 'foundry: 625→722 (floor) + runa 10 = 732');

const fSe = calcFoundry({
  targetId: foundryItemId('soul', 4), quantity: 14, buyCity: 'Caerleon', sellCity: 'Caerleon',
  buyMode: 'instant', sellMode: 'order', salesTaxPct: 0, setupFeePct: 0,
  prices: [mk('T4_RUNE', 'Caerleon', 10, 8), mk('UNIQUE_GVGTOKEN_GENERIC', 'Caerleon', 100, 90)],
});
const fSeRoute = fSe.routes.find((r) => r.kind === 'se')!;
eq(fSeRoute.yield, 7, 'foundry: alma T4 rende 7 por energia');
eq(fSeRoute.crafts, 2, 'foundry: 14 almas precisam de 2 crafts (energias inteiras)');
eq(fSeRoute.totalCost, 200, 'foundry: 2 energias × 100 = 200');
assert(fSilver.bestRoute >= 0 && fSilver.routes[fSilver.bestRoute].kind === 'se', 'foundry: rota de energia ganha quando runa custa 10');

const fRune = calcFoundry({
  targetId: foundryItemId('rune', 4), quantity: 150, buyCity: 'Caerleon', sellCity: 'Caerleon',
  buyMode: 'instant', sellMode: 'order', salesTaxPct: 0, setupFeePct: 0,
  prices: [mk('UNIQUE_GVGTOKEN_GENERIC', 'Caerleon', 100, 90)],
});
const fRuneRoute = fRune.routes.find((r) => r.kind === 'se')!;
eq(fRuneRoute.yield, 75, 'foundry: runa T4 rende 75 por energia (print do Manipulador)');
eq(fRuneRoute.crafts, 2, 'foundry: 150 runas = 2 energias');
eq(fRuneRoute.totalCost, 200, 'foundry: 150 runas custam 2 × 100');

const fRelic8 = calcFoundry({
  targetId: foundryItemId('relic', 8), quantity: 1, buyCity: 'Bridgewatch', sellCity: 'Bridgewatch',
  buyMode: 'instant', sellMode: 'order', salesTaxPct: 0, setupFeePct: 0,
  prices: [mk('T8_SOUL', 'Bridgewatch', 500, 400), mk('UNIQUE_GVGTOKEN_GENERIC', 'Bridgewatch', 10000, 9000)],
});
const fRelic8Silver = fRelic8.routes.find((r) => r.kind === 'silver')!;
eq(fRelic8Silver.craftCost, 46240 + 500, 'foundry: relíquia T8 = 46.240 (ponto validado in game) + alma T8');

// Sem preço nenhum: nenhuma rota completa — resultado incompleto, nunca custo 0 silencioso.
const fMissing = calcFoundry({
  targetId: foundryItemId('soul', 4), quantity: 1, buyCity: 'Caerleon', sellCity: 'Caerleon',
  buyMode: 'instant', sellMode: 'order', salesTaxPct: 0, setupFeePct: 0,
  prices: [],
});
const fMissingSilver = fMissing.routes.find((r) => r.kind === 'silver')!;
assert(fMissingSilver.missingPrice && fMissingSilver.missingId === 'T4_RUNE', 'foundry: runa sem preço → rota marcada incompleta');
assert(!fMissing.ok && fMissing.reason === 'missing-price', 'foundry: sem rota completa → resultado incompleto, não custo 0');
eq(fMissing.bestRoute, -1, 'foundry: melhor rota inexistente fica exposta como -1');

// ---------- Antiquarian's Den e mounts de guerra ----------
// Den: Demon Crest T4 = 300 Favor OU 50× runa T4; Favor → prata via energia
// sugada no mercado (150 Favor = 1 SE). Mounts: lista fixa de recursos
// (mount base + materiais + SE) somada no preço de compra.
const fCrest = calcFoundry({
  targetId: 'T4_CAPEITEM_DEMON_BP', quantity: 1, buyCity: 'Caerleon', sellCity: 'Caerleon',
  buyMode: 'instant', sellMode: 'order', salesTaxPct: 0, setupFeePct: 0,
  prices: [mk('T4_RUNE', 'Caerleon', 5, 4), mk('UNIQUE_GVGTOKEN_GENERIC', 'Caerleon', 100, 90)],
});
const fCrestFavor = fCrest.routes.find((r) => r.kind === 'favor')!;
eq(fCrestFavor.favor, 300, 'den: Demon Crest T4 custa 300 Favor');
assert(fCrestFavor.standing?.type === 'hell', 'den: rota de Favor exige standing hell');
assert(fCrestFavor.standing?.min === 50000, 'den: gate de standing em 50.000');
eq(fCrestFavor.craftCost, (300 / FAVOR_PER_ENERGY) * 100, 'den: Favor vira prata via SE (300/150 × preço do SE)');
eq(fCrestFavor.craftCost, 200, 'den: 300 Favor = 2 SE × 100 = 200');
const fCrestRunes = fCrest.routes.find((r) => r.kind === 'resources')!;
eq(fCrestRunes.craftCost, 250, 'den: rota alternativa 50× runa T4 = 50 × 5');

// Favor sem preço de SE: rota incompleta — nunca custo 0 silencioso.
const fFavorMissing = calcFoundry({
  targetId: 'T5_CAPEITEM_AVALON_BP', quantity: 1, buyCity: 'Caerleon', sellCity: 'Caerleon',
  buyMode: 'instant', sellMode: 'order', salesTaxPct: 0, setupFeePct: 0,
  prices: [],
});
assert(fFavorMissing.routes[0].kind === 'favor' && fFavorMissing.routes[0].missingPrice
  && fFavorMissing.routes[0].missingId === 'UNIQUE_GVGTOKEN_GENERIC',
  'den: rota de Favor sem preço de SE fica incompleta (missingId = SE)');

// Mount de guerra: 500 SE + 1 boi T6 + 20× barra/couro/tábua T6.
const fBallista = calcFoundry({
  targetId: 'T6_MOUNT_SIEGE_BALLISTA', quantity: 1, buyCity: 'Caerleon', sellCity: 'Caerleon',
  buyMode: 'instant', sellMode: 'order', salesTaxPct: 0, setupFeePct: 0,
  prices: [
    mk('UNIQUE_GVGTOKEN_GENERIC', 'Caerleon', 100, 90),
    mk('T6_MOUNT_OX', 'Caerleon', 100000, 90000),
    mk('T6_METALBAR', 'Caerleon', 200, 180),
    mk('T6_LEATHER', 'Caerleon', 300, 250),
    mk('T6_PLANKS', 'Caerleon', 250, 220),
  ],
});
const fBallistaRoute = fBallista.routes[0];
assert(fBallistaRoute.kind === 'resources', 'mount: rota única de recursos');
eq(fBallistaRoute.craftCost, 500 * 100 + 100000 + 20 * 200 + 20 * 300 + 20 * 250, 'mount: soma SE + mount base + 3 materiais');
eq(fBallistaRoute.craftCost, 165000, 'mount: 50.000 + 100.000 + 4.000 + 6.000 + 5.000 = 165.000');
assert(FOUNDRY_SPECIAL_IDS.includes('T6_MOUNT_SIEGE_BALLISTA') && FOUNDRY_SPECIAL_IDS.includes('T5_FARM_SPIDER_HELL_BABY'),
  'den: mounts e spiders entram em FOUNDRY_SPECIAL_IDS');

// ---- Facção (calc/faction.ts) ----
// Regras: valor de prata do Favor = melhor venda líquida ÷ custo em Favor;
// Energia Sugada (150 Favor) é a linha de referência; item sem preço fica com
// null (nunca 0 silencioso); Caerleon/BM fora da venda por padrão (opt-in).
// Catálogo fictício pequeno com resultado conhecido: injeta preços só para os
// ids usados — o catálogo real tem 58 itens e os demais ficam sem preço.
const factionPrices: MarketPrice[] = [
  mk('UNIQUE_GVGTOKEN_GENERIC', 'Bridgewatch', 7500, 7000),   // SE: 150 Favor
  mk('T4_CAPEITEM_FW_BRIDGEWATCH_BP', 'Bridgewatch', 4000, 3800),
  mk('T4_CAPEITEM_FW_BRIDGEWATCH_BP', 'Caerleon', 9000, 8500), // só vence com includeRisky
  mk('T5_FARM_DIREBOAR_FW_LYMHURST_BABY', 'Lymhurst', 50000, 45000),
];
const facSafe = calcFaction({ prices: factionPrices, sellMode: 'instant', salesTaxPct: 8, setupFeePct: 2.5 });
// SE: venda instantânea usa o lado da COMPRA (maior buy order) → 7.000 bruto
// → líquido 7.000 × 0,92 × 0,975 = 6.279 → 41,86 prata/Favor
const facSE = facSafe.rows.find((r) => r.category === 'se')!;
eq(facSE.favor, FAVOR_PER_ENERGY, 'facção: SE custa 150 Favor');
eq(facSE.net!, 7000 * 0.92 * 0.975, 'facção: líquido da SE aplica os dois impostos');
eq(facSE.silverPerFavor!, (7000 * 0.92 * 0.975) / 150, 'facção: prata/Favor da SE');
eq(facSafe.seSilverPerFavor!, facSE.silverPerFavor!, 'facção: referência da SE exposta no resultado');
// Capa: bruto 3.800 → líquido 3.408,6 → 8,52 prata/Favor (pior que SE)
const facCape = facSafe.rows.find((r) => r.id === 'T4_CAPEITEM_FW_BRIDGEWATCH_BP')!;
eq(facCape.silverPerFavor!, (3800 * 0.92 * 0.975) / 400, 'facção: prata/Favor da capa T4');
assert(facCape.sellCity === 'Bridgewatch', 'facção: Caerleon tem preço maior mas fica fora sem opt-in');
// Ordenação: SE primeiro (referência), depois melhor prata/Favor (boar T8:
// 45.000 × 0,92 × 0,975 / 3.000 = 13,455 — vence), sem preço no fim.
const facBoar = facSafe.rows.find((r) => r.id === 'T5_FARM_DIREBOAR_FW_LYMHURST_BABY')!;
eq(facBoar.silverPerFavor!, (45000 * 0.92 * 0.975) / 3000, 'facção: prata/Favor do boar baby');
assert(facSafe.rows[0].category === 'se', 'facção: SE é a primeira linha (referência)');
assert(facSafe.rows[1].id === 'T5_FARM_DIREBOAR_FW_LYMHURST_BABY', 'facção: ranking por prata/Favor desc');
const facFirstMissing = facSafe.rows[facSafe.rows.length - 1];
assert(facFirstMissing.missingPrice && facFirstMissing.net === null && facFirstMissing.silverPerFavor === null,
  'facção: item sem preço vai pro fim com null (nunca 0 silencioso)');
assert(facSafe.ok, 'facção: ok com preços parciais (SE + itens com preço)');
// Opt-in de risco: com includeRisky, a capa vende em Caerleon (8.500 bruto).
const facRisky = calcFaction({ prices: factionPrices, sellMode: 'instant', salesTaxPct: 8, setupFeePct: 2.5, includeRisky: true });
const facCapeRisky = facRisky.rows.find((r) => r.id === 'T4_CAPEITEM_FW_BRIDGEWATCH_BP')!;
assert(facCapeRisky.sellCity === 'Caerleon', 'facção: includeRisky traz Caerleon como melhor venda');
// Nenhum preço: ok=false com reason explícita.
const facEmpty = calcFaction({ prices: [], sellMode: 'instant', salesTaxPct: 8, setupFeePct: 2.5 });
assert(!facEmpty.ok && facEmpty.reason === 'missing-price', 'facção: sem nenhum preço → !ok com reason');
assert(factionPriceIds().includes('UNIQUE_GVGTOKEN_GENERIC') && factionPriceIds().length === 59,
  'facção: fetch cobre SE + 58 itens do catálogo');

// Eleição de cidade de compra (buyCity=best): mesmo check de risco da venda —
// Caerleon fica fora por padrão — e Black Market NUNCA é candidata (mercado só
// compra, não tem ofertas de venda).
const ALL_CITIES = ['Thetford', 'Caerleon', 'Black Market', 'Martlock', 'Brecilien'];
assert(
  JSON.stringify(safeBuyCities(ALL_CITIES, false)) === JSON.stringify(['Thetford', 'Martlock', 'Brecilien']),
  'buyCity: padrão exclui Caerleon e Black Market',
);
assert(
  JSON.stringify(safeBuyCities(ALL_CITIES, true)) === JSON.stringify(['Thetford', 'Caerleon', 'Martlock', 'Brecilien']),
  'buyCity: risky=1 readmite Caerleon, mas nunca Black Market',
);

console.log(failed ? '\nSANITY FALHOU 💥' : '\nSanity OK ✅');
if (failed) process.exit(1);
