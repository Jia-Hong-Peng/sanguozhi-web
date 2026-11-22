import type { BalanceConfig } from './config';
import { goldPerFight } from './consumables';
import type { Rng } from './rng';
import { MATERIALS, type Item, type MaterialKind, type Rarity, type Slot } from './types';

export type Materials = Record<MaterialKind, number>;

export const emptyMaterials = (): Materials => ({ iron: 0, leather: 0, jade: 0, essence: 0 });

/** 各部位拆解、鍛造時的材料比例。 */
const SLOT_MATS: Record<Slot, Partial<Materials>> = {
  weapon: { iron: 1 },
  shield: { iron: 0.6, leather: 0.4 },
  helmet: { iron: 0.6, leather: 0.4 },
  chest: { leather: 0.6, iron: 0.4 },
  gloves: { leather: 0.7, iron: 0.3 },
  boots: { leather: 0.7, iron: 0.3 },
  ring: { jade: 1 },
  amulet: { jade: 1 },
};

/** 拆解一件裝備能得到的材料。 */
export function dismantleYield(item: Item, cfg: BalanceConfig): Materials {
  const total = Math.max(1, Math.round(item.itemLevel * cfg.crafting.dismantlePerLevel * cfg.loot.rarityMult[item.rarity]));
  const out = emptyMaterials();
  const mix = SLOT_MATS[item.slot];
  let sum = 0;
  for (const k of MATERIALS) {
    const frac = mix[k] ?? 0;
    if (frac > 0) {
      out[k] = Math.round(total * frac);
      sum += out[k];
    }
  }
  if (sum === 0) {
    const first = MATERIALS.find((k) => (mix[k] ?? 0) > 0)!;
    out[first] = 1;
  }
  out.essence += cfg.crafting.essenceYield[item.rarity];
  return out;
}

export type CraftTier = 'normal' | 'fine' | 'master';

export interface Recipe {
  id: string;
  name: string;
  slot: Slot;
  tier: CraftTier;
  /** 需要的玩家等級 */
  minLevel: number;
  /** 指定範本(神器)。沒有的話從該部位的一般範本隨機 */
  uniqueTemplateId?: string;
  /** 額外的精華需求(神器) */
  extraEssence?: number;
}

export interface CraftCost extends Materials {
  gold: number;
}

const TIER_GOLD: Record<CraftTier, number> = { normal: 1, fine: 2, master: 4 };

export function recipeCost(recipe: Recipe, level: number, cfg: BalanceConfig): CraftCost {
  const C = cfg.crafting;
  const tier = C.tiers[recipe.tier];
  const scale = (1 + level * C.recipePerLevel) * tier.ironMult;
  const base: Record<Slot, Partial<Materials>> = {
    weapon: { iron: 8 },
    shield: { iron: 5, leather: 3 },
    helmet: { iron: 5, leather: 3 },
    chest: { leather: 6, iron: 4 },
    gloves: { leather: 4, iron: 2 },
    boots: { leather: 4, iron: 2 },
    ring: { jade: 5 },
    amulet: { jade: 5 },
  };
  const out: CraftCost = { ...emptyMaterials(), gold: Math.round(goldPerFight(level, cfg) * C.goldFights * TIER_GOLD[recipe.tier]) };
  for (const k of MATERIALS) {
    const b = base[recipe.slot][k] ?? 0;
    if (b > 0) out[k] = Math.max(1, Math.round(b * scale));
  }
  out.essence = tier.essence + (recipe.extraEssence ?? 0);
  return out;
}

export function rollCraftRarity(rng: Rng, tier: CraftTier, cfg: BalanceConfig): Rarity {
  const entries = Object.entries(cfg.crafting.tiers[tier].rarityWeights) as Array<[Rarity, number]>;
  return rng.weighted(entries.filter(([, w]) => w > 0), ([, w]) => w)[0];
}

// ---------------------------------------------------------------- 精煉

export function refineChance(refine: number, cfg: BalanceConfig): number {
  const R = cfg.crafting.refine;
  return Math.max(R.minChance, 1 - R.dropPerLevel * refine);
}

export function refineCost(item: Item, cfg: BalanceConfig): { iron: number; gold: number } {
  const R = cfg.crafting.refine;
  const r = item.refine ?? 0;
  return {
    iron: R.ironBase + R.ironPerRefine * r,
    gold: Math.round(goldPerFight(item.itemLevel, cfg) * R.goldFights * (1 + r * 0.5)),
  };
}

/** 精煉成功後的新裝備。純函式,回傳新物件。 */
export function applyRefine(item: Item, cfg: BalanceConfig): Item {
  const R = cfg.crafting.refine;
  const next = (item.refine ?? 0) + 1;
  if (next > R.max) throw new Error('already at max refine');
  const grow = (v: number) => (v > 0 ? Math.max(v + 1, Math.round(v * (1 + R.bonusPct))) : 0);
  const out: Item = {
    ...item,
    refine: next,
    minDamage: grow(item.minDamage),
    maxDamage: grow(item.maxDamage),
    armor: grow(item.armor),
    attrs: { ...item.attrs },
    sellValue: Math.round(item.sellValue * 1.2) + 1,
  };
  if (out.slot === 'weapon' && out.maxDamage < out.minDamage) out.maxDamage = out.minDamage;
  // 戒指與護符沒有傷害與護甲,每級精煉直接加強第一項屬性;其他裝備每 3 級加 1 點
  const first = (Object.keys(out.attrs) as Array<keyof Item['attrs']>)[0];
  if (first && (out.slot === 'ring' || out.slot === 'amulet' || next % 3 === 0)) {
    out.attrs[first] = (out.attrs[first] ?? 0) + 1;
  }
  return out;
}

// ---------------------------------------------------------------- 材料掉落

export function rollMaterialDrop(rng: Rng, cfg: BalanceConfig, enemyLevel: number, boss: boolean): Partial<Materials> | null {
  const M = cfg.materials;
  if (!rng.chance(boss ? M.bossDropChance : M.dropChance)) return null;
  const kinds = MATERIALS.map((k) => [k, M.weights[k]] as const);
  const kind = rng.weighted(kinds, ([, w]) => w)[0];
  const cap = 1 + Math.floor(enemyLevel / 12) + (boss ? 1 : 0);
  const out: Partial<Materials> = { [kind]: rng.int(1, cap) };
  if (boss) out.essence = (out.essence ?? 0) + 1;
  return out;
}
