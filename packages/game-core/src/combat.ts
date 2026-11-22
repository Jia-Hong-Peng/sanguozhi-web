import type { BalanceConfig } from './config';
import { createRng, type Rng } from './rng';
import type { CombatResult, Combatant, RoundEvent } from './types';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function hitChance(att: Combatant, def: Combatant, cfg: BalanceConfig): number {
  const c = cfg.combat;
  const total = att.attrs.dex + def.attrs.agi;
  const diff = total > 0 ? (att.attrs.dex - def.attrs.agi) / total : 0;
  return clamp(c.baseHit + c.hitSpread * diff, c.minHit, c.maxHit);
}

export function armorReduction(armor: number, attackerLevel: number, cfg: BalanceConfig): number {
  const c = cfg.combat;
  const r = armor / (armor + c.armorPerLevel * attackerLevel + c.armorBase);
  return clamp(r, 0, c.armorCap);
}

export function blockChance(def: Combatant, cfg: BalanceConfig): number {
  const c = cfg.combat;
  if (def.block <= 0) return 0;
  return Math.min(c.blockCap, def.block + c.blockPerStr * def.attrs.str);
}

export function critChance(att: Combatant, cfg: BalanceConfig): number {
  return Math.min(cfg.combat.critCap, cfg.combat.baseCrit + att.crit);
}

export function doubleChance(att: Combatant, cfg: BalanceConfig): number {
  const c = cfg.combat;
  const cha = att.attrs.cha;
  return (c.doubleMax * cha) / (cha + c.doubleBase + c.doublePerLevel * att.level);
}

/** 一次攻擊。只讀取雙方資料與亂數,不寫入任何狀態。 */
/** 一次攻擊(命中、傷害、格擋、暴擊)。單挑與隊伍戰鬥共用。dmgMult 是額外的傷害倍率(增益、狂暴等)。 */
export function resolveAttack(
  att: Combatant,
  def: Combatant,
  rng: Rng,
  cfg: BalanceConfig,
  dmgMult = 1,
): { kind: RoundEvent['kind']; damage: number; blocked: boolean; crit: boolean } {
  const c = cfg.combat;
  if (!rng.chance(hitChance(att, def, cfg))) {
    return { kind: att.attrs.dex < def.attrs.agi ? 'dodge' : 'miss', damage: 0, blocked: false, crit: false };
  }
  let raw = rng.int(att.minDamage, Math.max(att.minDamage, att.maxDamage)) * (1 + c.strDamage * att.attrs.str) * dmgMult;
  raw *= 1 - armorReduction(def.armor, att.level, cfg);
  const blocked = rng.chance(blockChance(def, cfg));
  if (blocked) raw *= 1 - c.blockReduction;
  const crit = rng.chance(critChance(att, cfg));
  if (crit) raw *= c.critMult;
  const damage = Math.max(c.minDamage, Math.floor(raw));
  return { kind: 'hit', damage, blocked, crit };
}

export interface CombatInput {
  seed: number;
  attacker: Combatant;
  defender: Combatant;
  config: BalanceConfig;
}

export function runCombat(input: CombatInput): CombatResult {
  const { attacker: a, defender: d, config: cfg } = input;
  const rng = createRng(input.seed);
  let hpA = Math.min(a.maxHp, Math.max(0, Math.floor(a.hp ?? a.maxHp)));
  let hpD = Math.min(d.maxHp, Math.max(0, Math.floor(d.hp ?? d.maxHp)));
  const events: RoundEvent[] = [];

  // 先手:敏捷高者;相同則隨機一次
  const aFirst = a.attrs.agi === d.attrs.agi ? rng.chance(0.5) : a.attrs.agi > d.attrs.agi;
  const order: Array<'a' | 'd'> = aFirst ? ['a', 'd'] : ['d', 'a'];

  let round = 0;
  while (round < cfg.combat.maxRounds && hpA > 0 && hpD > 0) {
    round += 1;
    for (const who of order) {
      if (hpA <= 0 || hpD <= 0) break;
      const att = who === 'a' ? a : d;
      const def = who === 'a' ? d : a;
      const swings = 1 + (rng.chance(doubleChance(att, cfg)) ? 1 : 0);
      for (let i = 0; i < swings; i++) {
        if (hpA <= 0 || hpD <= 0) break;
        const r = resolveAttack(att, def, rng, cfg);
        if (who === 'a') hpD = Math.max(0, hpD - r.damage);
        else hpA = Math.max(0, hpA - r.damage);
        events.push({
          round,
          actor: who,
          kind: r.kind,
          damage: r.damage,
          blocked: r.blocked,
          crit: r.crit,
          double: i === 1,
          hpA,
          hpD,
        });
      }
    }
  }

  let winner: 'a' | 'd';
  let timedOut = false;
  if (hpD <= 0 && hpA > 0) winner = 'a';
  else if (hpA <= 0 && hpD > 0) winner = 'd';
  else if (hpA <= 0 && hpD <= 0) winner = 'd';
  else {
    timedOut = true;
    const pa = hpA / a.maxHp;
    const pd = hpD / d.maxHp;
    winner = pa > pd ? 'a' : 'd'; // 相同則守方勝
  }
  return { winner, rounds: round, timedOut, events, finalHp: { a: hpA, d: hpD } };
}
