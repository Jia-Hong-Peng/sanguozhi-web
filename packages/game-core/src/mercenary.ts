import { effectiveAttrs } from './attributes';
import type { BalanceConfig } from './config';
import { goldPerFight } from './consumables';
import type { PartyUnit } from './party';
import { expToNext, maxHp } from './progression';
import { ATTRS, type AttrRecord, type Equipped, type Role, type TargetPriority } from './types';

export interface Mercenary {
  id: string;
  name: string;
  role: Role;
  level: number;
  exp: number;
  priority: TargetPriority;
}

/** 部將的基礎能力(不含裝備):取敵人的成長曲線,乘上整體倍率與職位係數。 */
export function mercenaryBase(role: Role, level: number, cfg: BalanceConfig) {
  const E = cfg.enemy;
  const R = cfg.mercenary.roles[role];
  const P = cfg.mercenary.powerMult;
  const raw = E.attrBase + E.attrPerLevel * level + E.attrQuad * level * level;
  const attrs = {} as AttrRecord;
  for (const a of ATTRS) attrs[a] = Math.max(1, Math.round(raw * P * (R.attrs[a] ?? 1)));
  const weapon = (E.weaponBase + E.weaponPerLevel * level + E.weaponQuad * level * level) * P * R.dmg;
  const armor = (E.armorBase + E.armorPerLevel * level + E.armorQuad * level * level) * P * R.armor;
  return { attrs, weapon, armor };
}

/** 帶裝備的部將戰鬥單位。裝備是加成,疊在基礎能力上。 */
export function buildMercenaryUnit(m: Mercenary, equipped: Equipped, cfg: BalanceConfig, hp?: number): PartyUnit {
  const base = mercenaryBase(m.role, m.level, cfg);
  const attrs = { ...base.attrs };
  let armor = base.armor;
  let block = 0;
  let crit = 0;
  for (const it of Object.values(equipped)) {
    if (!it) continue;
    for (const a of ATTRS) attrs[a] += it.attrs[a] ?? 0;
    armor += it.armor;
    block = Math.max(block, it.block);
    crit += it.crit;
  }
  const spread = cfg.loot.weaponSpread;
  let min = Math.max(1, Math.round(base.weapon * (1 - spread)));
  let max = Math.max(min, Math.round(base.weapon * (1 + spread)));
  const w = equipped.weapon;
  if (w) {
    min += w.minDamage;
    max += w.maxDamage;
  }
  const maxHpValue = Math.max(1, Math.floor(maxHp(m.level, attrs.con, cfg) * cfg.mercenary.roles[m.role].hp));
  return {
    name: m.name,
    level: m.level,
    maxHp: maxHpValue,
    hp: hp === undefined ? maxHpValue : Math.min(maxHpValue, Math.max(0, hp)),
    attrs,
    minDamage: min,
    maxDamage: max,
    armor: Math.round(armor),
    block,
    crit,
    role: m.role,
    priority: m.priority,
  };
}

export function hireCost(level: number, cfg: BalanceConfig): number {
  return Math.round(goldPerFight(level, cfg) * cfg.mercenary.hireFights);
}

export function trainCostForMerc(level: number, cfg: BalanceConfig): number {
  return Math.round(goldPerFight(level + 1, cfg) * cfg.mercenary.trainFights);
}

/** 部將升級所需經驗:比玩家少一些。 */
export function mercExpToNext(level: number, cfg: BalanceConfig): number {
  return Math.max(5, Math.round(expToNext(level, cfg) * 0.6));
}

/** 部將加經驗;等級不能超過玩家等級。 */
export function addMercExp(level: number, exp: number, gain: number, cap: number, cfg: BalanceConfig) {
  let lv = level;
  let e = exp + Math.max(0, Math.floor(gain));
  while (lv < cap && lv < cfg.level.max) {
    const need = mercExpToNext(lv, cfg);
    if (e < need) break;
    e -= need;
    lv += 1;
  }
  if (lv >= cap) e = Math.min(e, mercExpToNext(lv, cfg) - 1);
  return { level: lv, exp: Math.max(0, e) };
}

export { effectiveAttrs };
