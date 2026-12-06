// Sanity tests of the core package — fictional prices, known results, no network.
// Failed assert = hard failure. Run: npx tsx packages/core/test/sanity.ts
import {
  searchItems, getItem, getRecipe, displayName, expandRecipeTree,
  calcBestFlip, calcCraft, calcRefining, rankUniverse, scoreCraftItem,
  compareEnchants, craftMaterialCost, enchantFamilyIds,
  craftingFamePerItem, fameNeededToTargetMastery, craftsForMasteryTarget,
  resourceReturnRateWithFocus,
  craftActionsForQuantity,
  rankGroupPredicate,
  calcJournal, journalPriceIds, journalItemId, getJournalType,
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
const mk = (item: string, city: string, sell: number, buy: number, stale = false): MarketPrice => {
  const d = stale ? '0000' : when; // year 0000 = eternal stale sentinel (~7d old)
  return {
    item_id: item, city, quality: 1,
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

// ---- flip: best route (rows de T4_BAG@1) ----
const flip = calcBestFlip({ prices: [prices[6], prices[7], prices[8]], settings: { salesTaxPct: 4, setupFeePct: 0 } });
assert(flip !== null && flip.profitPerUnit > 0 && flip.sellCity === 'Narnia', 'flip acha a melhor cidade', JSON.stringify(flip));
const flipStale = calcBestFlip({ prices: [
  mk('T4_RUNE', 'Caerleon', 60, 55, true),
  mk('T4_RUNE', 'Martlock', 100, 60, true),
], settings: { salesTaxPct: 4, setupFeePct: 0 } });
assert(flipStale === null, 'flip ignora preços velhos (>7d)');

// ---- rank: universe ----
const uni = rankUniverse({ minTier: 4, maxTier: 4, enchants: [0], maxItems: 60 });
assert(uni.length === 60, 'universe respeita maxItems');
assert(uni.every((i) => i.tier === 4 && i.ench === 0 && i.craftable === 1), 'universe filtra tier/ench/craftable');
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

// ---- rank: scoreCraftItem (pure, fictional) ----
const bag = getItem('T4_BAG@1')!;
const opt = { buyMode: 'instant' as const, sellCity: 'Black Market', rrr: 0.152, salesTaxPct: 8, setupFeePct: 2.5, requireComplete: true };
const entry = scoreCraftItem(bag, gRecipe, prices, opt);
assert(entry !== null, 'scoreCraftItem pontua T4_BAG@1');
if (entry) {
  eq(entry.materialCost, matCost, 'rank materialCost alinhado com calcCraft');
  eq(entry.netPrice, revenue, 'rank netPrice após 8%+2.5%');
  eq(entry.profit, revenue - matCost, 'rank profit');
  assert(entry.sellCity === 'Black Market' && entry.salePrice === 11000, 'sellCity Black Market com o lance de 11000');
  assert(entry.buyCity.includes('Bridgewatch') && entry.buyCity.includes('Caerleon'), 'buyCity resume as cidades');
  // scannedAt = data do lance exato usado na venda (mk() usa when = now - 1h)
  assert(entry.scannedAt !== null && Math.abs(Date.now() - entry.scannedAt - 3_600_000) < 300_000, 'scannedAt = data do lance de venda (~1h atrás)');
}
const best = scoreCraftItem(bag, gRecipe, prices, { ...opt, sellCity: 'best' });
// instant sell = maior LANCE (buy_price_max) vivo; ofertas (sell_price_min) não são venda instantânea
assert(best !== null && best.sellCity === 'Black Market' && best.salePrice === 11000, 'rank sellCity=best pega o maior lance');
// parcial: sem preço da rune → requireComplete descarta (não vira lucro gratuito)
const partial = scoreCraftItem(bag, gRecipe, [prices[0], prices[1], prices[3]], opt);
assert(partial === null, 'requireComplete descarta item com ingrediente sem preço');
const partialOk = scoreCraftItem(bag, gRecipe, [prices[0], prices[1], prices[7]], { ...opt, requireComplete: false });
assert(partialOk !== null && partialOk.missing.includes('T4_RUNE'), 'sem requireComplete marca missing');
// nada precificado → null
assert(scoreCraftItem(bag, gRecipe, [prices[3]], opt) === null, 'item sem nenhum ingrediente precificado = null');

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

// ---- diários e trabalhadores (wiki, dados estáticos + preços fictícios) ----
// T4 lenhador, rendimento 100%: base 48 ÷ distribuição 94,45/5/0,5/0,05.
const woodPrices = [
  mk('T4_JOURNAL_WOOD', 'Lymhurst', 1000, 800),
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
eq(jWood.returns.find((r) => r.id === 'T4_WOOD')!.count, 48 * 0.9445, 'diário T4: base 48 no encantamento .0', 1e-9);
eq(jWood.returns.find((r) => r.id === 'T4_WOOD_LEVEL1@1')!.count, 2.4, 'diário T4: 5% no .1');
eq(jWood.returns.reduce((s, r) => s + r.count, 0), 48, 'diário T4: distribuição de encantamento soma o base');
eq(jWood.grossValue, 45.336 * 100 + 2.4 * 500 + 0.24 * 2500 + 0.024 * 12500, 'diário T4: EV com preços fictícios conhecidos');
assert(jWood.journalCost === 1000 && jWood.journalCostSource === 'market', 'diário T4: custo do mercado (instant buy)');
eq(jWood.fillFame, 1800, 'diário T4: fama pra encher (coleta)');
eq(jWood.netValue, jWood.grossValue, 'diário T4: sem taxas informadas, líquido = bruto');
eq(jWood.profit, jWood.netValue - 1000, 'diário T4: lucro = líquido − custo do diário');
assert(
  JSON.stringify(journalPriceIds(getJournalType('wood')!, 4).sort()) ===
    JSON.stringify(['T4_JOURNAL_WOOD', 'T4_WOOD', 'T4_WOOD_LEVEL1@1', 'T4_WOOD_LEVEL2@2', 'T4_WOOD_LEVEL3@3']),
  'diário T4: ids de preço cobrem diário + crus encantados',
);

// T3 não tem encantamento: uma única linha com o base cheio.
const jT3 = calcJournal({
  typeKey: 'wood', tier: 3, yieldPct: 100, buyCity: 'Lymhurst', sellCity: 'Caerleon',
  buyMode: 'instant', sellMode: 'order', salesTaxPct: 0, setupFeePct: 0,
  prices: [mk('T3_JOURNAL_WOOD', 'Lymhurst', 500, 400), mk('T3_WOOD', 'Caerleon', 50, 40)],
});
assert(jT3.returns.length === 1 && jT3.returns[0].id === 'T3_WOOD' && jT3.returns[0].count === 60, 'diário T3: sem encantamento, base 60 inteiro');

// Ferreiro T4: 16 itens ÷ 70% metal bars ÷ distribuição de encantamento.
const smithPrices = [
  mk('T4_JOURNAL_WARRIOR', 'Thetford', 900, 700),
  mk('T4_METALBAR', 'Bridgewatch', 200, 180), mk('T4_METALBAR_LEVEL1@1', 'Bridgewatch', 800, 700),
  mk('T4_METALBAR_LEVEL2@2', 'Bridgewatch', 3200, 3000), mk('T4_METALBAR_LEVEL3@3', 'Bridgewatch', 12800, 12000),
  mk('T4_PLANKS', 'Bridgewatch', 150, 140), mk('T4_PLANKS_LEVEL1@1', 'Bridgewatch', 600, 500),
  mk('T4_PLANKS_LEVEL2@2', 'Bridgewatch', 2400, 2200), mk('T4_PLANKS_LEVEL3@3', 'Bridgewatch', 9600, 9000),
  mk('T4_CLOTH', 'Bridgewatch', 120, 110), mk('T4_CLOTH_LEVEL1@1', 'Bridgewatch', 480, 450),
  mk('T4_CLOTH_LEVEL2@2', 'Bridgewatch', 1900, 1800), mk('T4_CLOTH_LEVEL3@3', 'Bridgewatch', 7600, 7000),
];
const jSmith = calcJournal({
  typeKey: 'warrior', tier: 4, yieldPct: 100,
  buyCity: 'Thetford', sellCity: 'Bridgewatch', buyMode: 'instant', sellMode: 'order',
  salesTaxPct: 0, setupFeePct: 0, prices: smithPrices,
});
eq(jSmith.returns.find((r) => r.id === 'T4_METALBAR')!.count, 16 * 0.7 * 0.9445, 'diário ferreiro T4: 70% em metal bars no .0', 1e-9);
eq(jSmith.returns.find((r) => r.id === 'T4_PLANKS')!.count, 16 * 0.2 * 0.9445, 'diário ferreiro T4: 20% em planks no .0', 1e-9);
eq(jSmith.returns.reduce((s, r) => s + r.count, 0), 16, 'diário ferreiro T4: proporções somam o base');
eq(jSmith.fillFame, 3600, 'diário ferreiro T4: fama pra encher (craft)');

// Mercenário T6 a 150%: acima de 100% o rendimento é chance de prata dobrada —
// o valor esperado continua base × rendimento. Sem preço de mercado → custo NPC.
const jMerc = calcJournal({
  typeKey: 'mercenary', tier: 6, yieldPct: 150,
  buyCity: 'Caerleon', sellCity: 'Caerleon', buyMode: 'instant', sellMode: 'order',
  salesTaxPct: 0, setupFeePct: 0, prices: [],
});
assert(jMerc.journalCostSource === 'npc' && jMerc.journalCost === 8000, 'mercenário T6: sem preço de mercado, cai no custo NPC');
eq(jMerc.silverReturn, 2690 * 1.5, 'mercenário T6 a 150%: EV = base × 1,5 (chance de dobrar)');
eq(jMerc.profit, 2690 * 1.5 - 8000, 'mercenário T6: lucro = prata − custo NPC');

// Recurso sem preço vivo não vira lucro silencioso.
const jMissing = calcJournal({
  typeKey: 'wood', tier: 4, yieldPct: 100, buyCity: 'Lymhurst', sellCity: 'Caerleon',
  buyMode: 'instant', sellMode: 'order', salesTaxPct: 0, setupFeePct: 0,
  prices: [mk('T4_JOURNAL_WOOD', 'Lymhurst', 1000, 800), mk('T4_WOOD', 'Caerleon', 100, 90)],
});
assert(!jMissing.ok && jMissing.reason === 'missing-price' && jMissing.missingPrice, 'diário T4: encantamento sem preço → resultado incompleto, não custo 0');
assert(jMissing.returns.filter((r) => r.missingPrice).every((r) => r.value === 0), 'diário T4: linhas sem preço valem 0 mas ficam marcadas');

// Pescador: mesma tabela de loot da coleta, peixe comum de água doce do tier,
// sem distribuição de encantamento (fonte: calculadora de laborers do AlbionKit;
// T8 a 150% = 38,4 × 1,5 = 57,6, igual ao print validado pelo mantenedor).
const jFish = calcJournal({
  typeKey: 'fishing', tier: 8, yieldPct: 150,
  buyCity: 'Caerleon', sellCity: 'Caerleon', buyMode: 'instant', sellMode: 'order',
  salesTaxPct: 0, setupFeePct: 0,
  prices: [
    mk('T8_JOURNAL_FISHING', 'Caerleon', 2000, 1500),
    mk('T8_FISH_FRESHWATER_ALL_COMMON', 'Caerleon', 300, 250),
  ],
});
assert(jFish.returns.length === 1 && jFish.returns[0].id === 'T8_FISH_FRESHWATER_ALL_COMMON', 'pescador T8: retorno único de peixe comum de água doce');
eq(jFish.returns[0].count, 38.4 * 1.5, 'pescador T8 a 150%: 57,6 peixes (base da coleta × rendimento)');
eq(jFish.fillFame, 8320, 'pescador T8: fama própria de pesca pra encher');
const jFishT2 = calcJournal({
  typeKey: 'fishing', tier: 2, yieldPct: 100, buyCity: 'Caerleon', sellCity: 'Caerleon',
  buyMode: 'instant', sellMode: 'order', salesTaxPct: 0, setupFeePct: 0,
  prices: [mk('T2_JOURNAL_FISHING', 'Caerleon', 300, 250), mk('T2_FISH_FRESHWATER_ALL_COMMON', 'Caerleon', 40, 30)],
});
assert(jFishT2.returns[0].count === 38, 'pescador T2: base 38, sem encantamento');
assert(
  JSON.stringify(journalPriceIds(getJournalType('fishing')!, 4)) ===
    JSON.stringify(['T4_JOURNAL_FISHING', 'T4_FISH_FRESHWATER_ALL_COMMON']),
  'pescador T4: ids de preço = diário + peixe do tier',
);

// Taxas de venda do site (imposto + taxa de anúncio) incidem no valor bruto.
const jTaxed = calcJournal({
  typeKey: 'wood', tier: 4, yieldPct: 100, buyCity: 'Lymhurst', sellCity: 'Caerleon',
  buyMode: 'instant', sellMode: 'order', salesTaxPct: 8, setupFeePct: 2.5, prices: woodPrices,
});
eq(jTaxed.netValue, jWood.grossValue * 0.92 * 0.975, 'diário T4: líquido aplica imposto e taxa de anúncio');

console.log(failed ? '\nSANITY FALHOU 💥' : '\nSanity OK ✅');
if (failed) process.exit(1);
