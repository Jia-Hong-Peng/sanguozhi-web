import type { BalanceConfig } from './config';
import { GRADES, type Grade } from './mercenary';
import type { PartyUnit } from './party';
import type { Rng } from './rng';

/**
 * 招牌特技:歷史人物各有一個,玩家可以向交情夠深的人物拜師學會「可傳授」的那些。
 * 全部是被動的戰鬥效果,只在隊伍戰鬥(關隘、參戰、勢力戰)生效;單挑不看特技。
 * 這裡只有純函式;特技表在 @sgz/data。
 */
export interface TraitFx {
  /** 自己造成的傷害 + */
  dmg?: number;
  /** 自己的護甲 + */
  armor?: number;
  /** 自己的敏捷 + */
  agi?: number;
  /** 自己的氣力上限 + */
  sp?: number;
  /** 全隊(含自己)造成的傷害 +;同一隊只取最高的一個 */
  allyDmg?: number;
  /** 全隊(含自己)的護甲 +;同一隊只取最高的一個 */
  allyArmor?: number;
  /** 開場幾回合內(`traits.openRounds`)傷害 + */
  openDmg?: number;
  /** 自己生命低於門檻(`traits.lowHpBelow`)時傷害 + */
  lowHpDmg?: number;
  /** 對生命低於門檻(`traits.executeBelow`)的敵人傷害 + */
  execute?: number;
  /** 每次輪到自己時回復的生命上限比例 */
  regen?: number;
  /** 每回合額外回復的氣力上限比例 */
  spRegen?: number;
  /** 受到的直接傷害 −(持續傷害不算) */
  taken?: number;
  /** 自己施放的治療量 + */
  heal?: number;
  /** 不會被震懾 */
  stunImmune?: boolean;
}

export type TraitStat = 'wins' | 'bosses' | 'dungeons' | 'fame' | 'level';

export interface TraitDef {
  id: string;
  name: string;
  /** 一句話的來歷(原創) */
  lore: string;
  fx: TraitFx;
  /** 可傳授:玩家可以拜師學會。不可傳授的是獨門招牌 */
  teachable: boolean;
  /** 拜師要先做到的事(只有可傳授的才有) */
  need?: { stat: TraitStat; count: number };
}

export const TRAIT_STAT_TEXT: Record<TraitStat, (n: number) => string> = {
  wins: (n) => `出征獲勝 ${n} 場`,
  bosses: (n) => `擊敗首領 ${n} 次`,
  dungeons: (n) => `通關關隘 ${n} 次`,
  fame: (n) => `名望 ${n}`,
  level: (n) => `等級 ${n}`,
};

const NUM_KEYS = ['dmg', 'armor', 'agi', 'sp', 'openDmg', 'lowHpDmg', 'execute', 'regen', 'spRegen', 'heal'] as const;

/** 把幾個特技的效果合成一份:一般效果相加;全隊光環取最高;減傷相乘,不會疊到免傷。 */
export function mergeFx(list: readonly TraitFx[]): TraitFx {
  const out: TraitFx = {};
  for (const fx of list) {
    for (const k of NUM_KEYS) if (fx[k]) out[k] = (out[k] ?? 0) + fx[k]!;
    if (fx.allyDmg) out.allyDmg = Math.max(out.allyDmg ?? 0, fx.allyDmg);
    if (fx.allyArmor) out.allyArmor = Math.max(out.allyArmor ?? 0, fx.allyArmor);
    if (fx.taken) out.taken = out.taken ? 1 - (1 - out.taken) * (1 - fx.taken) : fx.taken;
    if (fx.stunImmune) out.stunImmune = true;
  }
  return out;
}

/** 把特技套到戰鬥單位上:常駐的數值直接改,其餘交給隊伍戰鬥引擎。沒有效果就回傳原物件。 */
export function applyTraits(unit: PartyUnit, fx: TraitFx): PartyUnit {
  if (Object.keys(fx).length === 0) return unit;
  const dm = 1 + (fx.dmg ?? 0);
  return {
    ...unit,
    minDamage: Math.max(1, Math.round(unit.minDamage * dm)),
    maxDamage: Math.max(1, Math.round(unit.maxDamage * dm)),
    armor: Math.round(unit.armor * (1 + (fx.armor ?? 0))),
    attrs: fx.agi ? { ...unit.attrs, agi: Math.round(unit.attrs.agi * (1 + fx.agi)) } : unit.attrs,
    maxSp: unit.maxSp === undefined ? undefined : Math.round(unit.maxSp * (1 + (fx.sp ?? 0))),
    // 單位本來就有效果(職業被動的減傷)時合併,不蓋掉
    fx: unit.fx ? mergeFx([unit.fx, fx]) : fx,
  };
}

/** 這個等級開了幾個特技槽。 */
export function traitSlotsAt(level: number, cfg: BalanceConfig): number {
  return cfg.traits.slotLevels.filter((need) => level >= need).length;
}

const pct = (v: number) => `${Math.round(v * 1000) / 10}%`;

/** 把效果寫成給玩家看的說明。數字直接來自資料,不會和實際效果不一致。 */
export function describeFx(fx: TraitFx, cfg: BalanceConfig): string {
  const T = cfg.traits;
  const out: string[] = [];
  if (fx.dmg) out.push(`傷害 +${pct(fx.dmg)}`);
  if (fx.armor) out.push(`護甲 +${pct(fx.armor)}`);
  if (fx.agi) out.push(`敏捷 +${pct(fx.agi)}`);
  if (fx.sp) out.push(`氣力上限 +${pct(fx.sp)}`);
  if (fx.allyDmg) out.push(`全隊傷害 +${pct(fx.allyDmg)}`);
  if (fx.allyArmor) out.push(`全隊護甲 +${pct(fx.allyArmor)}`);
  if (fx.openDmg) out.push(`前 ${T.openRounds} 回合傷害 +${pct(fx.openDmg)}`);
  if (fx.lowHpDmg) out.push(`自己生命低於 ${pct(T.lowHpBelow)} 時傷害 +${pct(fx.lowHpDmg)}`);
  if (fx.execute) out.push(`對生命低於 ${pct(T.executeBelow)} 的敵人傷害 +${pct(fx.execute)}`);
  if (fx.regen) out.push(`每回合回復 ${pct(fx.regen)} 生命`);
  if (fx.spRegen) out.push(`每回合多回復 ${pct(fx.spRegen)} 氣力`);
  if (fx.taken) out.push(`受到的傷害 −${pct(fx.taken)}`);
  if (fx.heal) out.push(`治療量 +${pct(fx.heal)}`);
  if (fx.stunImmune) out.push('不會被震懾');
  return out.join(',');
}

// ---------------------------------------------------------------- 拔擢、名師、師承、連鎖

/** 名師的種類:自己帶、良才以下的名師、英才以上的名師。 */
export type MentorKind = 'self' | 'low' | 'high';
export const mentorKind = (grade: string | null | undefined): MentorKind => (!grade ? 'self' : grade === 'A' || grade === 'S' ? 'high' : 'low');

/** 門生出師時的資質。權重依序是庸才、良才、英才、奇才。 */
export function rollProspectGrade(rng: Rng, kind: MentorKind, cfg: BalanceConfig): Grade {
  const w = cfg.prospects.grades[kind];
  return rng.weighted(GRADES, (g) => w[GRADES.indexOf(g)] ?? 0);
}

/** 門生學到名師招牌特技的機率。close = 我和名師的交情達到知交。 */
export function inheritChance(teachable: boolean, close: boolean, cfg: BalanceConfig): number {
  const I = cfg.prospects.inherit;
  return Math.min(1, (teachable ? I.teachable : I.signature) * (close ? I.closeMult : 1));
}

/** 同門連鎖的機率。close = 我和這位名師的交情達到知交。 */
export function chainChance(close: boolean, cfg: BalanceConfig): number {
  return close ? cfg.chain.closeChance : cfg.chain.chance;
}
