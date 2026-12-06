import { getItem, getRecipe } from '../items';

const MATERIAL_FAME: Record<number, number> = {
  4: 22.5,
  5: 90,
  6: 270,
  7: 645,
  8: 1395,
};

// Bag Tailor's level curve, 0→1 through 99→100, transcribed from:
// https://albion-online.th.gl/upgrade-calculator/craft_bag
// Category scaling follows the crafting mastery totals documented at:
// https://albionfreemarket.com/articles/view/albion-online-crafting-guide-for-beginners
// Per-material craft fame and the Premium bonus are documented at:
// https://albionfreemarket.com/articles/view/how-much-fame-to-reach-level-100-in-albion-online-the-destiny-board-explained
// Cross-check for final fame by equipment class/tier/enchantment:
// https://albiononlinegrind.com/table/item-crafting-fame
const BAG_MASTERY_LEVEL_FAME = [
  7212, 7467, 7732, 8007, 8291, 8585, 8890, 9205, 9532, 9870,
  10220, 10583, 10959, 11347, 11750, 12167, 12599, 13046, 13509, 13988,
  14485, 14998, 15531, 16082, 16652, 17243, 17855, 18489, 19145, 19824,
  20528, 21256, 22010, 22791, 23600, 24438, 25305, 26203, 27133, 28095,
  29092, 30125, 31194, 32301, 33447, 34634, 35863, 37135, 38453, 39817,
  41230, 42693, 44208, 45777, 47402, 49084, 50825, 52629, 54496, 56430,
  58433, 60506, 62653, 64876, 67178, 69562, 72031, 74587, 77233, 79974,
  82812, 85750, 88793, 91944, 95207, 98585, 102083, 105706, 109457,
  113341, 117363, 121527, 125840, 130305, 134929, 139717, 144675, 149809,
  155125, 160629, 166329, 172231, 178343, 184671, 191224, 198010, 205036,
  212312, 219846, 227647,
];

const MASTERY_SCALE: Record<string, number> = {
  weapons: 2,
  armors: 1,
  bags: 1,
  head: 0.5,
  shoes: 0.5,
  capes: 0.5,
  offhands: 0.5,
};

// Minimum destiny-board crafting mastery to craft by tier — node level 1
// unlocks T4, 10 → T5, 30 → T6, 60 → T7 and 100 → T8. Enchantment does not
// raise the requirement (that is the station's enchantment level, not fame).
// Sources: wiki.albiononline.com/wiki/Mastery and the AlbionFreeMarket
// "Destiny Board Explained" tier-unlock breakpoints (cross-checked 2026-12).
const TIER_MIN_MASTERY: Record<number, number> = { 4: 1, 5: 10, 6: 30, 7: 60, 8: 100 };

/** Minimum crafting mastery required to craft an item of this tier; null outside T4–T8. */
export function minCraftMasteryLevel(tier: number): number | null {
  return TIER_MIN_MASTERY[Math.floor(tier)] ?? null;
}

/** Estimated crafting fame for one output item; null means recipe data is unsupported. */
export function craftingFamePerItem(itemId: string): number | null {
  return craftingFame(itemId, new Set());
}

function craftingFame(itemId: string, ancestors: Set<string>): number | null {
  const item = getItem(itemId);
  const recipe = getRecipe(itemId);
  if (!item || !recipe || ancestors.has(itemId)) return null;

  const nextAncestors = new Set(ancestors).add(itemId);
  let total = 0;
  const artifactMultiplier = /_KEEPER(?:@\d+)?$/.test(itemId) ? 1.1 : 1;

  for (const resource of recipe.resources) {
    const material = resource.id.match(/^T([4-8])_(PLANKS|METALBAR|CLOTH|LEATHER)(?:_LEVEL([1-4]))?(?:@([1-4]))?$/);
    if (material) {
      const tier = Number(material[1]);
      const enchant = Number(material[4] ?? material[3] ?? 0);
      total += (MATERIAL_FAME[tier] ?? 0) * (2 ** enchant) * resource.count;
      continue;
    }

    if (/^T\d+_(?:RUNE|SOUL|RELIC|ARTEFACT_TOKEN_.*)(?:@\d+)?$/.test(resource.id)) continue;
    if (/^T\d+_ARTEFACT_MAIN_.*_KEEPER$/.test(resource.id)) continue;
    if (/^T\d+_ARTEFACT_/.test(resource.id)) return null;

    const componentFame = craftingFame(resource.id, nextAncestors);
    if (componentFame === null) return null;
    total += componentFame * resource.count;
  }

  return (total * artifactMultiplier) / Math.max(1, recipe.amount);
}

/** Fame remaining to reach target mastery; current-level progress is fame already earned. */
export function fameNeededToTargetMastery(
  category: string,
  currentLevel: number,
  targetLevel: number,
  fameInCurrentLevel: number,
): number | null {
  const scale = MASTERY_SCALE[category];
  if (scale === undefined || !Number.isInteger(currentLevel) || !Number.isInteger(targetLevel)
    || currentLevel < 0 || targetLevel > 100 || targetLevel < currentLevel
    || fameInCurrentLevel < 0 || !Number.isFinite(fameInCurrentLevel)) return null;
  const currentLevelRequirement = Math.round((BAG_MASTERY_LEVEL_FAME[currentLevel] ?? 0) * scale);
  if (currentLevel < 100 && fameInCurrentLevel >= currentLevelRequirement) return null;

  let remaining = 0;
  for (let level = currentLevel; level < targetLevel; level += 1) {
    remaining += Math.round((BAG_MASTERY_LEVEL_FAME[level] ?? 0) * scale);
  }
  return Math.max(0, remaining - fameInCurrentLevel);
}

/** Number of craft actions needed to reach target mastery at this fame per action. */
export function craftsForMasteryTarget(
  category: string,
  currentLevel: number,
  targetLevel: number,
  fameInCurrentLevel: number,
  famePerCraftAction: number,
): number | null {
  const remaining = fameNeededToTargetMastery(category, currentLevel, targetLevel, fameInCurrentLevel);
  if (remaining === null || !Number.isFinite(famePerCraftAction) || famePerCraftAction <= 0) return null;
  return Math.ceil(remaining / famePerCraftAction);
}
