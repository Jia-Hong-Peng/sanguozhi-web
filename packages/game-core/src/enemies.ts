import type { BalanceConfig } from './config';
import { addExp, expToNext, maxHp } from './progression';
import type { Rng } from './rng';
import { generateItem, itemAvailableAt, rollRarity, type Affix, type ItemTemplate } from './equipment';
import type { AttrRecord, Combatant, Item } from './types';

/** 敵人是資料:不寫個別怪物的程式。 */
export interface EnemyDef {
  id: string;
  name: string;
  description: string;
  regionId: string;
  levelMin: number;
  levelMax: number;
  unlockLevel: number;
  /** 兵種標籤(顯示用),實際差異來自 mods */
  tag: string;
  mods: {
    hp: number;
    dmg: number;
    armor: number;
    attrs?: Partial<AttrRecord>;
  };
  expMult: number;
  goldMult: number;
  dropMult: number;
  lootBonus: number;
  fame: number;
  boss?: boolean;
  /** 圖示代號 */
  art: string;
}

export function buildEnemyCombatant(def: EnemyDef, level: number, cfg: BalanceConfig): Combatant {
  const E = cfg.enemy;
  const attrBase = E.attrBase + E.attrPerLevel * level + E.attrQuad * level * level;
  const attrs = {} as AttrRecord;
  for (const a of ['str', 'dex', 'agi', 'con', 'cha', 'int'] as const) {
    attrs[a] = Math.max(1, Math.round(attrBase * (def.mods.attrs?.[a] ?? 1)));
  }
  const avg = (E.weaponBase + E.weaponPerLevel * level + E.weaponQuad * level * level) * def.mods.dmg;
  const spread = cfg.loot.weaponSpread;
  const minDamage = Math.max(1, Math.round(avg * (1 - spread)));
  const maxDamage = Math.max(minDamage, Math.round(avg * (1 + spread)));
  return {
    name: def.name,
    level,
    maxHp: Math.max(1, Math.floor(maxHp(level, attrs.con, cfg) * def.mods.hp * E.hpMult)),
    attrs,
    minDamage,
    maxDamage,
    armor: Math.round((E.armorBase + E.armorPerLevel * level + E.armorQuad * level * level) * def.mods.armor),
    block: 0,
    crit: 0,
  };
}

export interface Rewards {
  exp: number;
  gold: number;
  fame: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** 勝利獎勵。打比自己低很多級的敵人,獎勵會遞減,避免無腦刷低級怪。 */
export function computeRewards(
  rng: Rng,
  cfg: BalanceConfig,
  def: EnemyDef,
  enemyLevel: number,
  playerLevel: number,
): Rewards {
  const R = cfg.rewards;
  const diff = clamp(1 + 0.15 * (enemyLevel - playerLevel), 0.15, 1.5);
  const expShare = 1 / (R.fightsBase + R.fightsSlope * enemyLevel);
  const exp = Math.max(1, Math.round(expToNext(enemyLevel, cfg) * expShare * def.expMult * diff));
  const goldBase = R.goldBase + R.goldPerLevel * enemyLevel;
  const gold = Math.max(
    1,
    Math.round(goldBase * def.goldMult * rng.range(1 - R.goldVariance, 1 + R.goldVariance) * Math.max(0.4, diff)),
  );
  const fame = diff >= 0.6 ? def.fame : 0;
  return { exp, gold, fame };
}

/** 擲掉落。沒掉就回傳 null。 */
export function rollLoot(
  rng: Rng,
  cfg: BalanceConfig,
  def: EnemyDef,
  enemyLevel: number,
  templates: readonly ItemTemplate[],
  affixes: readonly Affix[],
  newId: () => string,
  /** 活動等造成的掉落率倍率 */
  dropBoost = 1,
): Item | null {
  if (!rng.chance(Math.min(1, cfg.loot.dropChance * def.dropMult * dropBoost))) return null;
  const itemLevel = Math.max(1, enemyLevel + rng.int(-1, 1));
  const pool = templates.filter((t) => itemAvailableAt(t, itemLevel));
  if (pool.length === 0) return null;
  const template = rng.weighted(pool, (t) => t.weight * cfg.loot.slotWeight[t.slot]);
  const rarity = rollRarity(rng, cfg, def.lootBonus);
  return generateItem(rng, cfg, affixes, { id: newId(), template, itemLevel, rarity });
}

export { addExp };
