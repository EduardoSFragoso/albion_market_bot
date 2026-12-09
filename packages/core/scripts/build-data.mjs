// Builds the static item index + recipe DB used by the site and the bot.
// Sources (community game-data dumps, updated after every game patch):
//   - https://github.com/ao-data/ao-bin-dumps  ->  items.json (recipes + tiers + categories)
//                                                 formatted/items.json (localized names incl. PT-BR)
// Outputs:
//   src/data/items.json    compact searchable index ~ {id, en, pt, tier, ench, cat, craftable}
//   src/data/recipes.json  { itemId: { resources: [{id, count}], amount, silver } }
// Market id conventions (verified against the AODP API):
//   - Equipment enchant variants: `T4_BAG@1`..`@4` (synthesized from the item's `enchantments`).
//   - Enchanted resources (raw & refined): `T4_WOOD_LEVEL1@1`, `T4_CLOTH_LEVEL1@2`, ...
//     (dump ids like `T4_CLOTH_LEVEL1` become `_LEVELn@n`).
//   - Runes/Souls/Relics for enchant crafting come from `upgraderequirements`.
import { mkdirSync, writeFileSync, existsSync, statSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(here, '../src/data');
const cacheDir = path.resolve(here, '../../../.scratch');
mkdirSync(outDir, { recursive: true });
mkdirSync(cacheDir, { recursive: true });

function download(url, dest) {
  if (existsSync(dest) && statSync(dest).size > 1000) {
    console.log(`[build-data] cached: ${dest}`);
    return;
  }
  console.log(`[build-data] downloading ${url}`);
  execFileSync('curl', ['-sL', '--max-time', '300', '-o', dest, url], { stdio: 'inherit' });
}

const readJson = (f) => JSON.parse(readFileSync(f, 'utf-8'));

const DUMP_BASE = 'https://raw.githubusercontent.com/ao-data/ao-bin-dumps/master';
const fullDump = path.join(cacheDir, 'items_full.json');
const namesDump = path.join(cacheDir, 'items_names.json');

download(`${DUMP_BASE}/items.json`, fullDump);
download(`${DUMP_BASE}/formatted/items.json`, namesDump);
const buildingsDump = path.join(cacheDir, 'buildings.xml');
download(`${DUMP_BASE}/buildings.xml`, buildingsDump);

const dump = readJson(fullDump).items;
const namesArr = readJson(namesDump);
// Public IDs verified in an in-game Thetford market scan on 2026-11-29.
// The raw archive stays local and is never used as a build input or committed.
const marketConfirmedIds = new Set(readJson(path.resolve(here, '../data/market-confirmed-item-ids.json')));

// ---------- helpers ----------
const tl = (x) => (x == null ? [] : Array.isArray(x) ? x : [x]);
// dump resource id -> market id: `T4_CLOTH_LEVEL1` -> `T4_CLOTH_LEVEL1@1`
const mkMarketId = (dumpId) => {
  const m = dumpId?.match?.(/^(.*_(?:WOOD|ROCK|HIDE|ORE|FIBER|PLANKS|STONEBLOCK|LEATHER|METALBAR|CLOTH)_LEVEL)(\d+)$/i);
  return m ? `${m[1]}${m[2]}@${m[2]}` : dumpId;
};
const isFaction = (id) => /FACTION|_ROADS/i.test(id ?? '') || (/_TOKEN/i.test(id ?? '') && !marketConfirmedIds.has(id));

// ---------- 1. name map ----------
const names = new Map(); // id -> { en, pt }
for (const e of namesArr) {
  const id = e.UniqueName;
  if (!id) continue;
  names.set(id, {
    en: e.LocalizedNames?.['EN-US'] ?? '',
    pt: e.LocalizedNames?.['PT-BR'] ?? e.LocalizedNames?.['EN-US'] ?? '',
  });
}
const ITEM_NAME_OVERRIDES = {
  QUESTITEM_TOKEN_ARENA_CRYSTAL: { en: 'Arena Sigil', pt: 'Selo da Arena' },
};
const nameFor = (id) => {
  if (ITEM_NAME_OVERRIDES[id]) return ITEM_NAME_OVERRIDES[id];
  const direct = names.get(id);
  if (direct?.en) return direct;
  const stripped =
    names.get(id.replace(/@\d+$/, '')) ??
    names.get(id.replace(/_LEVEL\d+@\d+$/i, '')) ??
    names.get(id.replace(/_LEVEL\d+$/i, ''));
  return stripped ?? { en: '', pt: '' };
};

const GENERIC_BASE_NAMES = {
  WOOD: { en: 'Wood', pt: 'Madeira' }, PLANKS: { en: 'Planks', pt: 'Tábuas' },
  ROCK: { en: 'Rock', pt: 'Rocha' }, STONEBLOCK: { en: 'Stone Block', pt: 'Bloco de Pedra' },
  HIDE: { en: 'Hide', pt: 'Pele' }, LEATHER: { en: 'Leather', pt: 'Couro' },
  ORE: { en: 'Ore', pt: 'Minério' }, METALBAR: { en: 'Metal Bar', pt: 'Barra de Metal' },
  FIBER: { en: 'Fiber', pt: 'Fibra' }, CLOTH: { en: 'Cloth', pt: 'Tecido' },
  RUNE: { en: 'Rune', pt: 'Runa' }, SOUL: { en: 'Soul', pt: 'Alma' }, RELIC: { en: 'Relic', pt: 'Relíquia' },
};

// ---------- 2. item index + recipes ----------
const USER_TYPES = [
  'equipmentitem', 'weapon', 'consumableitem', 'simpleitem', 'mount',
  'furnitureitem', 'journalitem', 'labourercontract', 'mountskin',
  'consumablefrominventoryitem', 'trashitem', 'siegebanner', 'crystalleagueitem',
  'transformationweapon', 'farmableitem', 'killtrophy', 'rewardtoken', 'hideoutitem', 'trackingitem',
];

const items = [];
const recipes = {};
const seen = new Set();

const marketResourceId = (resource) => {
  let id = mkMarketId(resource['@uniquename']);
  const enchantLevel = Number(resource['@enchantmentlevel'] ?? 0);
  if (enchantLevel > 0 && !/@\d+$/.test(id)) id = `${id}@${enchantLevel}`;
  return id;
};

const resourcesFrom = (craftresources) => {
  const list = [];
  for (const r of tl(craftresources)) {
    if (!r['@uniquename']) continue;
    const rid = marketResourceId(r);
    const cnt = Number(r['@count'] ?? 1) || 1;
    const maxReturnAmount = r['@maxreturnamount'] == null ? undefined : Number(r['@maxreturnamount']);
    const prev = list.find((x) => x.id === rid && x.maxReturnAmount === maxReturnAmount);
    if (prev) {
      prev.count += cnt;
      if (maxReturnAmount !== undefined) prev.maxReturnAmount += maxReturnAmount;
    } else {
      list.push({ id: rid, count: cnt, ...(maxReturnAmount === undefined ? {} : { maxReturnAmount }) });
    }
  }
  return list;
};

const addRecipe = (id, craftingRequirements, xtraRes) => {
  const extra = resourcesFrom(xtraRes);
  const paths = tl(craftingRequirements)
    .map((requirement) => ({
      resources: [...resourcesFrom(requirement?.craftresource), ...extra],
      amount: recipeAmount(requirement, craftingRequirements),
      silver: recipeSilver(requirement, craftingRequirements),
    }))
    .filter((path) => path.resources.length > 0)
    .map((path) => {
      const merged = [];
      for (const resource of path.resources) {
        const prev = merged.find((x) => x.id === resource.id && x.maxReturnAmount === resource.maxReturnAmount);
        if (prev) {
          prev.count += resource.count;
          if (resource.maxReturnAmount !== undefined) prev.maxReturnAmount += resource.maxReturnAmount;
        } else merged.push({ ...resource });
      }
      return { ...path, resources: merged };
    });
  const uniquePaths = [...new Map(paths.map((path) => [JSON.stringify(path), path])).values()];
  if (!uniquePaths.length) return false;
  recipes[id] = {
    ...uniquePaths[0],
    ...(uniquePaths.length > 1 ? { alternatives: uniquePaths.slice(1) } : {}),
  };
  return true;
};

const recipeAmount = (requirement, requirements) => {
  return Number(requirement?.['@amountproduced'] ?? requirement?.['@amountcrafted'] ?? requirements?.['@amountproduced'] ?? requirements?.['@amountcrafted'] ?? 1) || 1;
};

const recipeSilver = (requirement, requirements) => {
  return Number(requirement?.['@silver'] ?? requirements?.['@silver'] ?? 0) || 0;
};

const pushItem = (id, tier, cat, craftable) => {
  if (!id || typeof id !== 'string' || isFaction(id)) return;
  if (seen.has(id)) {
    if (craftable && !recipes[id]) recipes[id] = { resources: [], amount: 1, silver: 0 };
    return;
  }
  seen.add(id);
  const m = id.match(/^T(\d+)/i);
  const t = tier ?? (m ? Number(m[1]) : 0);
  const end = id.match(/@(\d+)$/i);
  const ench = end ? Number(end[1]) : 0;
  const n = nameFor(id);
  if (!n.en && !n.pt && !marketConfirmedIds.has(id)) return;
  const fallbackName = marketConfirmedIds.has(id) ? id : '';
  items.push({
    id,
    en: n.en || n.pt || fallbackName,
    pt: n.pt || n.en || fallbackName,
    tier: t,
    ench,
    cat: cat ?? '',
    craftable: craftable ? 1 : 0,
  });
};

for (const type of USER_TYPES) {
  for (const entry of tl(dump[type])) {
    const dumpId = entry?.['@uniquename'];
    if (!dumpId || typeof dumpId !== 'string') continue;
    let id = mkMarketId(dumpId);
    const enchantLevel = Number(entry['@enchantmentlevel'] ?? 0);
    if (enchantLevel > 0 && !/@\d+$/.test(id)) id = `${id}@${enchantLevel}`;
    const tier = entry['@tier'] ? Number(entry['@tier']) : undefined;
    const cat = entry['@shopcategory'] ?? '';
    const craftable = addRecipe(id, entry.craftingrequirements, []);
    pushItem(id, tier, cat, craftable);

    // enchant variants (equipment/weapon): recipes reference enchanted resources + runes/souls/relics
    for (const enc of tl(entry.enchantments?.enchantment)) {
      const lvl = Number(enc?.['@enchantmentlevel']);
      if (!lvl) continue;
      const eid = `${id.replace(/@\d+$/, '')}@${lvl}`;
      const upgrade = tl(enc.upgraderequirements?.upgraderesource);
      const eCraftable = addRecipe(eid, enc.craftingrequirements, upgrade);
      pushItem(eid, tier, cat, eCraftable);
    }
  }
}

// Crests de facção de mobs do mundo aberto (Demon/Heretic/Keeper/Morgana/Undead)
// têm receita de 50 runas no dump, mas NÃO são craftáveis por jogadores — são
// drop exclusivo dos mobs da facção (Avaloniano comprado por energia sugada,
// Smuggler/FW de vendedor; todos já saem sem receita). Confirmado no jogo pelo
// mantenedor em 2026-12. Deixar como craft criava lucro fantasma no scan de
// Oportunidades (50 runas baratas → venda de centenas de milhares).
const DROP_ONLY_CRESTS = /^T\d+_CAPEITEM_(DEMON|HERETIC|KEEPER|MORGANA|UNDEAD)_BP$/;
for (const item of items) {
  if (DROP_ONLY_CRESTS.test(item.id)) {
    item.craftable = 0;
    delete recipes[item.id];
  }
}

// ---------- estação de craft (buildings.xml) ----------
// Cada <craftbuilding> do dump lista os itens que fabrica; daí saem (a) o campo
// `station` das receitas e (b) o conjunto de itens com craft determinístico em
// estação de jogador. Whitelist só de estações reais — o arquivo também traz
// ruído (MOB_SETS agent houses, TESTFORGE, vendedores) que não é estação de
// craft e não entra.
const STATION_LABELS = [
  ['WEAVINGMILL', 'Weaving Mill'],
  ['HUNTERSLODGE', "Hunter's Lodge"],
  ['CARPENTERSWORKSHOP', "Carpenter's Workshop"],
  ['STONEMASONRY', 'Stonemason'],
  ['TOOLMAKER', 'Toolmaker'],
  ['TANNERY', 'Tannery'],
  ['ALCHEMIST', 'Alchemist Lab'],
  ['TRANSMUTATOR', 'Transmutator'],
  ['MAGICITEMS', 'Artifact Foundry'],
  ['SMELTER', 'Smelter'],
  ['STABLE', 'Stable'],
  ['FORGE', 'Forge'],
  ['BUTCHER', 'Butcher'],
  ['COOK', 'Kitchen'],
  ['MILL', 'Mill'],
];
const buildingsRaw = readFileSync(buildingsDump, 'utf-8');
const stationOfItem = new Map(); // item id (base, sem @n) -> Set<label>
for (const seg of buildingsRaw.matchAll(/<craftbuilding\b[^>]*>[\s\S]*?<\/craftbuilding>/g)) {
  const un = seg[0].match(/uniquename="([^"]+)"/)?.[1] ?? '';
  const station = STATION_LABELS.find(([key]) => un.includes(key))?.[1];
  if (!station) continue;
  for (const it of seg[0].matchAll(/<craftitem uniquename="([^"]+)"/g)) {
    if (!stationOfItem.has(it[1])) stationOfItem.set(it[1], new Set());
    stationOfItem.get(it[1]).add(station);
  }
}
for (const [id, recipe] of Object.entries(recipes)) {
  const stations = stationOfItem.get(id.replace(/@\d+$/, ''));
  if (stations) recipe.station = [...stations].sort();
}

// ---------- receitas fantasma ----------
// Itens com receita no dump mas sem craft determinístico em estação. As regras
// abaixo foram confirmadas in jogo pelo mantenedor em 2026-12; ficam de fora
// (mantêm receita) as mecânicas reais sem estação no dump: corações de facção
// (faction trader), tomes/sigilos/tokens de expedição/mapas de Hellgate,
// Corrupted e masmorra (transmutações na foundry), equipamento _HELL
// (recurso refinado + artefato de facção ou Crystallized Dread) e recurso cru
// encantado (transmutação pagando prata).
const recipeItems = new Map(items.map((i) => [i.id, i]));
const phantomCounts = {};
const removePhantom = (id, reason) => {
  delete recipes[id];
  const item = recipeItems.get(id);
  if (item) item.craftable = 0;
  phantomCounts[reason] = (phantomCounts[reason] ?? 0) + 1;
};
for (const [id] of Object.entries(recipes)) {
  if (stationOfItem.has(id.replace(/@\d+$/, ''))) continue; // craft real em estação
  const item = recipeItems.get(id);
  if (!item) continue;
  // Melding de artefato é aleatório (3 arquétipos ou pool completa) — não existe
  // caminho determinístico para um artefato específico.
  if (item.cat === 'artefacts') removePhantom(id, 'artefato (melding aleatorio)');
  // Vanity/founder/lore: obtidos fora de craft de mercado.
  else if (item.cat === 'vanity' || id.startsWith('UNIQUE_')) removePhantom(id, 'vanity/founder/lore');
  // Skins de montaria: drop ou loja.
  else if (/_MOUNT_/.test(id) && /_SKIN_/.test(id)) removePhantom(id, 'skin de montaria');
  // Capes decorativas de facção: só evento/loja.
  else if (/^T\d+_CAPE_(CLOTH|LEATHER|PLATE)_(KEEPER|MORGANA|UNDEAD)(@|$)/.test(id)) removePhantom(id, 'cape decorativa');
  // Packs de caravana: itens internos do evento (sem nome localizado no dump).
  else if (/CARAVAN_TRADEPACK/.test(id)) removePhantom(id, 'trade pack de caravana');
}
for (const [reason, count] of Object.entries(phantomCounts)) {
  console.log(`[build-data] receitas fantasma removidas (${reason}): ${count}`);
}

// A few market-confirmed IDs are absent from current item records. Keep them
// searchable using the verified tier and a neutral category fallback.
for (const id of marketConfirmedIds) {
  if (seen.has(id)) continue;
  const tier = Number(id.match(/^T(\d+)/i)?.[1] ?? 0);
  pushItem(id, tier, 'other', false);
}

// base (T) resources that might not have come through the dump iteration
const RAW = ['WOOD', 'ROCK', 'HIDE', 'ORE', 'FIBER'];
const REFINED = ['PLANKS', 'STONEBLOCK', 'LEATHER', 'METALBAR', 'CLOTH'];
for (const t of ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8']) {
  // plain
  for (const base of [...RAW, ...REFINED]) {
    const id = `${t}_${base}`;
    if (seen.has(id) || !GENERIC_BASE_NAMES[base]) continue;
    // only add if no localized name exists (dump normally covers these)
    const g = GENERIC_BASE_NAMES[base];
    if (!names.has(id)) {
      seen.add(id);
      items.push({ id, en: g.en, pt: g.pt, tier: Number(t[1]), ench: 0, cat: 'resource', craftable: 0 });
    } else if (!items.some((x) => x.id === id)) {
      // dump had no type entry (rare) but we do have a name
      const n = names.get(id);
      seen.add(id);
      items.push({ id, en: n.en, pt: n.pt, tier: Number(t[1]), ench: 0, cat: 'resource', craftable: 0 });
    }
  }
  // enchant variants of resources: T4_WOOD_LEVEL1@1 .. T8_FIBER_LEVEL4@4
  for (const group of [[...RAW, ...REFINED]]) {
    for (const base of group) {
      if (!GENERIC_BASE_NAMES[base]) continue;
      for (let e = 1; e <= 4; e++) {
        const id = `${t}_${base}_LEVEL${e}@${e}`;
        if (seen.has(id)) continue;
        seen.add(id);
        const n = names.get(id);
        const g = GENERIC_BASE_NAMES[base];
        items.push({
          id,
          en: n?.en ?? `${g.en} .${e}`,
          pt: n?.pt ?? `${g.pt} .${e}`,
          tier: Number(t[1]),
          ench: e,
          cat: 'resource',
          craftable: 0, // refine recipes exist in the dump (T4_CLOTH_LEVEL1) when present
        });
      }
    }
  }
  // magical resources
  for (const base of ['RUNE', 'SOUL', 'RELIC']) {
    const id = `${t}_${base}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const n = names.get(id);
    const g = GENERIC_BASE_NAMES[base];
    items.push({ id, en: n?.en ?? g.en, pt: n?.pt ?? g.pt, tier: Number(t[1]), ench: 0, cat: 'magical', craftable: 1 });
  }
}

// any ingredient still missing gets a generic entry
for (const rec of Object.values(recipes)) {
  for (const r of rec.resources) {
    if (seen.has(r.id)) continue;
    const m = r.id.match(/^T(\d+)/i);
    seen.add(r.id);
    const base = r.id.replace(/@\d+$/, '').replace(/^T\d+_/i, '');
    const pretty = base.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
    const n = nameFor(r.id);
    const tier = m ? Number(m[1]) : Number(r.id.match(/(?:^|_)T(\d+)$/i)?.[1] ?? 0);
    items.push({ id: r.id, en: n.en || pretty, pt: n.pt || n.en || pretty, tier, ench: Number(r.id.match(/@(\d+)$/)?.[1] ?? 0), cat: 'other', craftable: 0 });
  }
}

items.sort((a, b) => a.id.localeCompare(b.id));

const validItemIds = new Set(items.map((i) => i.id));
const cleanRecipes = {};
for (const [id, r] of Object.entries(recipes)) {
  if (!validItemIds.has(id)) continue;
  // drop recipes whose ingredients were not resolved to any item (avoid dead entries)
  cleanRecipes[id] = r;
}

// ---------- diários de trabalhador (journalitem — tabelas de loot do cliente) ----------
// Fonte autoritativa para a calculadora de diários: baselootamount é o número de
// "rolagens" a 100% de rendimento e cada rolagem sorteia uma entrada da lootlist
// pelo peso. O encantamento do id de mercado vem de itemenchantmentlevel (cru)
// ou do sufixo _LEVELn (refinado) — mesmo padrão dos recursos de receita.
const journalLootId = (loot) => {
  const id = mkMarketId(loot['@itemname'] ?? '');
  const ench = Number(loot['@itemenchantmentlevel'] ?? 0);
  return ench > 0 && !/@\d+$/.test(id) ? `${id}@${ench}` : id;
};
const journals = {};
for (const j of tl(dump.journalitem)) {
  const id = j['@uniquename'];
  if (!id) continue;
  journals[id] = {
    tier: Number(j['@tier'] ?? 0),
    fillFame: Number(j['@maxfame'] ?? 0),
    npcCost: Number(j.craftingrequirements?.['@silver'] ?? 0),
    baseLootAmount: Number(j['@baselootamount'] ?? 0),
    loot: tl(j.lootlist?.loot).map((l) => (
      l['@silveramount'] != null
        ? { silver: Number(l['@silveramount']), weight: Number(l['@weight'] ?? 1) }
        : { id: journalLootId(l), amount: Number(l['@itemamount'] ?? 1), weight: Number(l['@weight'] ?? 1) }
    )),
  };
}

// ---------- transmutação (receitas com botão TRANSMUTE — taxas base do cliente) ----------
// Cada <simpleitem> cuja receita tem o botão de transmutar descreve UMA conversão:
// 1 recurso cru de entrada → recurso cru de saída (tier+1 mantendo encantamento,
// ou encantamento+1 mantendo o tier) por uma taxa base em prata. É a fonte
// autoritativa — a wiki da época listava 784.440 para T8 .3→.4, o cliente diz 748.440,
// e as 31 receitas de pedra encantada não existem na wiki.
// A cotação na estação soma a taxa do dono do prédio (configurável, não está no dump):
// medido in game 06/12/2026: T5→T6 minério 1.453 (base 1.250), T4→T4.1 1.746 (base 1.500).
const transmute = {};
// itemvalue de cada recurso que aparece como DESTINO de transmutação — a taxa
// de estação de JOGADOR cobra por nutrição (≈ 2,75 × itemvalue do output).
const transmuteItemValue = {};
for (const it of tl(dump.simpleitem)) {
  const cr = it.craftingrequirements;
  if (!cr) continue;
  for (const c of tl(cr)) {
    if (c['@craftbuttonlocaoverride'] !== '@CRAFTBUILDING_ITEM_DETAILS_BUTTON_TRANSMUTE') continue;
    const input = tl(c.craftresource)[0];
    if (!input || !/^T\d+_(FIBER|WOOD|HIDE|ORE|ROCK)_LEVEL\d+$|^T\d+_(FIBER|WOOD|HIDE|ORE|ROCK)$/i.test(input['@uniquename'] ?? '')) continue;
    const fromId = mkMarketId(input['@uniquename']);
    const toId = mkMarketId(it['@uniquename']);
    (transmute[fromId] ??= {})[toId] = Number(c['@silver'] ?? 0);
    if (it['@itemvalue'] != null) transmuteItemValue[toId] = Number(it['@itemvalue']);
  }
}

// ---------- Artifact Foundry / Energy Manipulator / Antiquarian's Den ----------
// Receitas de <simpleitem> das famílias mágicas (sem o botão TRANSMUTE). Cada item
// tem até 3 rotas, cada uma um <craftingrequirements> distinto:
//   - combine: 5× do item anterior da cadeia (runa→alma→relíquia→shard), prata 0;
//   - silver:  prata base do dump + 1 insumo (o jogo cobra floor(base × 1,156) —
//              markup global de NPC validado in game, ver handoff 4b);
//   - se:      N × Energia Sugada (UNIQUE_GVGTOKEN_GENERIC, 150 Favor cada no
//              SEASONS_STORE) produzindo @amountcrafted unidades (runas T4/T5/T6
//              rendem 75/15/3 por energia).
// Catálogo do Antiquarian's Den (prints do mantenedor) e do SEASONS_STORE: crests
// de facção (rota de 50× runa no den + rota por Favor com gate de standing) e
// filhotes de aranha do den (só Favor). Mounts de guerra: receita de <mount> com
// Energia Sugada + recursos de mercado (boi/swampdragon/mamute + barras/couro).
const FOUNDRY_FAMILY = /^T([4-8])_(RUNE|SOUL|RELIC|SHARD_AVALONIAN)$/;
const FOUNDRY_CREST = /^T([4-8])_CAPEITEM_(DEMON|AVALON|FW_BRECILIEN|SMUGGLER)_BP$/;
const FOUNDRY_SPIDER = /^T\d+_FARM_SPIDER_HELL_BABY$/;
const favorRouteOf = (requirement) => {
  const currency = requirement.currency;
  if (!currency || currency['@uniquename'] !== 'FAVOR') return null;
  const standing = requirement.standing
    ? { type: requirement.standing['@type'] ?? '', min: Number(requirement.standing['@minstanding'] ?? 0) || 0 }
    : undefined;
  return { favor: Number(currency['@amount'] ?? 0) || 0, ...(standing ? { standing } : {}) };
};
const resourcesRouteOf = (requirement) => {
  const resources = tl(requirement.craftresource)
    .filter((resource) => resource['@uniquename'])
    .map((resource) => ({ id: marketResourceId(resource), count: Number(resource['@count'] ?? 1) || 1 }));
  return resources.length ? { resources } : null;
};
const foundry = {};
for (const it of [...tl(dump.simpleitem), ...tl(dump.farmableitem)]) {
  const id = it['@uniquename'] ?? '';
  const isFamily = FOUNDRY_FAMILY.test(id);
  const isCrest = FOUNDRY_CREST.test(id);
  const isSpider = FOUNDRY_SPIDER.test(id);
  if (!isFamily && !isCrest && !isSpider) continue;
  const routes = [];
  for (const c of tl(it.craftingrequirements)) {
    if (isFamily) {
      const resource = tl(c.craftresource)[0];
      if (!resource?.['@uniquename']) continue;
      const silver = Number(c['@silver'] ?? 0) || 0;
      const crafted = Number(c['@amountcrafted'] ?? 1) || 1;
      const count = Number(resource['@count'] ?? 1) || 1;
      if (resource['@uniquename'] === 'UNIQUE_GVGTOKEN_GENERIC') {
        routes.push({ se: count, yield: crafted });
      } else if (silver === 0) {
        routes.push({ combine: mkMarketId(resource['@uniquename']), count });
      } else {
        routes.push({ silver, ingredient: mkMarketId(resource['@uniquename']), ingredientCount: count });
      }
    } else {
      const favor = favorRouteOf(c);
      if (favor) routes.push(favor);
      else {
        const resources = resourcesRouteOf(c);
        if (resources) routes.push(resources);
      }
    }
  }
  if (routes.length) foundry[id] = { tier: Number(id.match(/^T(\d+)/)[1]), routes };
}
for (const it of tl(dump.mount)) {
  const id = it['@uniquename'] ?? '';
  if (!/^T\d+_MOUNT_/.test(id) || !it.craftingrequirements) continue;
  const resources = resourcesRouteOf(it.craftingrequirements);
  const usesSiphonedEnergy = resources?.resources.some((r) => r.id === 'UNIQUE_GVGTOKEN_GENERIC');
  if (usesSiphonedEnergy) foundry[id] = { tier: Number(id.match(/^T(\d+)/)[1]), routes: [resources] };
}

// Lojas de facção das cidades (handoff 4b, confirmado in game pelo mantenedor):
// <craftingrequirements> com currency FACTION_<CIDADE> — 78 linhas no dump, 13
// itens por loja com custos idênticos entre as 6 (capas FW, token, mounts baby,
// baús de campanha e vanity). Vendor price não existe na AODP; o valor de prata
// do Favor sai do mercado dos itens revendáveis e da Energia Sugada (150 Favor
// = 1 SE — mesma conversão da foundry). Vanity repete o mesmo id nas 6 lojas,
// então o catálogo guarda a LISTA de facções que vendem cada item.
const factions = {};
for (const kind of ['simpleitem', 'farmableitem', 'consumablefrominventoryitem']) {
  for (const it of tl(dump[kind])) {
    const id = it['@uniquename'] ?? '';
    if (!id) continue;
    for (const c of tl(it.craftingrequirements)) {
      const currency = c.currency;
      const name = currency?.['@uniquename'] ?? '';
      if (!/^FACTION_(SWAMP|MOUNTAIN|STEPPE|FOREST|HIGHLAND|CAERLEON)$/.test(name)) continue;
      const favor = Number(currency['@amount'] ?? 0) || 0;
      if (!favor) continue;
      const faction = name.replace('FACTION_', '');
      const prev = factions[id];
      if (prev && prev.favor !== favor) {
        throw new Error(`[build-data] custo de facção divergente para ${id}: ${prev.favor} vs ${favor}`);
      }
      factions[id] = prev
        ? { favor, factions: [...new Set([...prev.factions, faction])] }
        : { favor, factions: [faction] };
      break; // o item pode ter outras craftingrequirements (prata) — só a de facção importa
    }
  }
}

writeFileSync(path.join(outDir, 'items.json'), JSON.stringify(items));
writeFileSync(path.join(outDir, 'recipes.json'), JSON.stringify(cleanRecipes));
writeFileSync(path.join(outDir, 'journals.json'), JSON.stringify(journals));
writeFileSync(path.join(outDir, 'transmute.json'), JSON.stringify(transmute));
writeFileSync(path.join(outDir, 'transmute-itemvalue.json'), JSON.stringify(transmuteItemValue));
writeFileSync(path.join(outDir, 'foundry.json'), JSON.stringify(foundry));
writeFileSync(path.join(outDir, 'factions.json'), JSON.stringify(factions));
console.log(`[build-data] items: ${items.length}  recipes: ${Object.keys(cleanRecipes).length}  journals: ${Object.keys(journals).length}  transmute: ${Object.keys(transmute).length} recursos  foundry: ${Object.keys(foundry).length} itens  factions: ${Object.keys(factions).length} itens`);
