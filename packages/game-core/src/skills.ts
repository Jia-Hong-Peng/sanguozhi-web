import type { BalanceConfig } from './config';

/**
 * 兵法:職業、技能與戰術(行動判斷)。
 * 設計參考榮譽聖殿(HOF)的職業轉職、技能樹、SP 與「行動判斷」,
 * 但技能、職業、名稱與數值全部是為三國背景重新原創的。
 */

export type SkillSchool = 'phys' | 'magic';

export type SkillTarget =
  | 'enemy' // 一名敵人(依攻擊優先與嘲諷選擇)
  | 'lowest_enemy' // 生命最低的敵人
  | 'enemies_n' // 隨機 n 名不同的敵人
  | 'all_enemies'
  | 'self'
  | 'ally' // 最需要的友軍
  | 'allies';

export type BuffStat = 'dmg' | 'armor' | 'agi';

export interface SkillDef {
  id: string;
  name: string;
  desc: string;
  /** 戰鬥開始時每個單位的 SP 是滿的,出手花 SP */
  sp: number;
  /** 使用後要隔幾回合才能再用 */
  cd?: number;
  school: SkillSchool;
  target: SkillTarget;
  /** target = enemies_n 時的人數 */
  n?: number;
  /** 每名目標打幾下(預設 1) */
  hits?: number;
  /** 傷害倍率(百分比)。沒有就是不造成傷害的技能 */
  pow?: number;
  /** 無視多少比例的護甲(0–1) */
  pierce?: number;
  /** 治療:生命上限的比例,另加智慧的加成 */
  heal?: { pct: number };
  /** 自損:使用時損失的生命上限比例 */
  selfHpCost?: number;
  /** 增益(目標是友軍/自己)或減益(目標是敵人)。pct 為正數,方向由技能目標決定 */
  effect?: { stat: BuffStat; pct: number; rounds: number };
  /** 第二個效果,例如「破甲 + 提高自己傷害」 */
  selfEffect?: { stat: BuffStat; pct: number; rounds: number };
  dot?: { pct: number; rounds: number };
  hot?: { pct: number; rounds: number };
  stun?: { chance: number; rounds: number };
  taunt?: number;
  /** 奪取敵人 SP(最大 SP 的比例) */
  spDrain?: number;
  /** 回復自己 SP(最大 SP 的比例) */
  spGain?: number;
  /** 解除目標身上的持續傷害 */
  cleanse?: boolean;
}

export type SkillTable = ReadonlyMap<string, SkillDef>;

// ---------------------------------------------------------------- 戰術(行動判斷)

export const TACTIC_CONDS = [
  'always',
  'self_hp_le',
  'self_hp_ge',
  'ally_low_le',
  'ally_avg_le',
  'sp_ge',
  'sp_le',
  'foes_ge',
  'foes_le',
  'allies_le',
  'foe_low_le',
  'round_le',
  'round_ge',
  'round_every',
  'chance',
] as const;
export type TacticCond = (typeof TACTIC_CONDS)[number];

export interface Tactic {
  cond: TacticCond;
  /** 條件的數值。always 不使用 */
  value: number;
  skill: string;
}

export interface TacticCondInfo {
  label: string;
  unit: string;
  /** 是否需要數值 */
  needsValue: boolean;
  min: number;
  max: number;
}

export const TACTIC_INFO: Record<TacticCond, TacticCondInfo> = {
  always: { label: '一律', unit: '', needsValue: false, min: 0, max: 0 },
  self_hp_le: { label: '自己生命 ≤', unit: '%', needsValue: true, min: 1, max: 100 },
  self_hp_ge: { label: '自己生命 ≥', unit: '%', needsValue: true, min: 1, max: 100 },
  ally_low_le: { label: '有友軍生命 ≤', unit: '%', needsValue: true, min: 1, max: 100 },
  ally_avg_le: { label: '友軍平均生命 ≤', unit: '%', needsValue: true, min: 1, max: 100 },
  sp_ge: { label: '自己氣力 ≥', unit: '%', needsValue: true, min: 0, max: 100 },
  sp_le: { label: '自己氣力 ≤', unit: '%', needsValue: true, min: 0, max: 100 },
  foes_ge: { label: '存活的敵人 ≥', unit: '人', needsValue: true, min: 1, max: 10 },
  foes_le: { label: '存活的敵人 ≤', unit: '人', needsValue: true, min: 1, max: 10 },
  allies_le: { label: '存活的友軍 ≤', unit: '人', needsValue: true, min: 1, max: 10 },
  foe_low_le: { label: '有敵人生命 ≤', unit: '%', needsValue: true, min: 1, max: 100 },
  round_le: { label: '回合 ≤', unit: '', needsValue: true, min: 1, max: 40 },
  round_ge: { label: '回合 ≥', unit: '', needsValue: true, min: 1, max: 40 },
  round_every: { label: '每隔幾回合', unit: '回合', needsValue: true, min: 1, max: 20 },
  chance: { label: '機率', unit: '%', needsValue: true, min: 1, max: 100 },
};

export const MAX_TACTICS = 6;

export function normalizeTactic(t: { cond?: unknown; value?: unknown; skill?: unknown }): Tactic | null {
  if (typeof t.cond !== 'string' || !(TACTIC_CONDS as readonly string[]).includes(t.cond)) return null;
  if (typeof t.skill !== 'string' || t.skill.length === 0 || t.skill.length > 40) return null;
  const info = TACTIC_INFO[t.cond as TacticCond];
  let v = Math.floor(Number(t.value));
  if (!info.needsValue) v = 0;
  else if (!Number.isFinite(v)) return null;
  else v = Math.min(info.max, Math.max(info.min, v));
  return { cond: t.cond as TacticCond, value: v, skill: t.skill };
}

// ---------------------------------------------------------------- 氣力(SP)與技能點

/** 戰鬥中的氣力上限。coe 是職業的氣力係數。 */
export function maxSpFor(level: number, int: number, coe: number, cfg: BalanceConfig): number {
  const S = cfg.skills.sp;
  return Math.max(0, Math.round((S.base + S.perLevel * level + S.perInt * int) * coe));
}

/** 目前等級總共拿到的技能點。 */
export function skillPointsAt(level: number, cfg: BalanceConfig): number {
  const S = cfg.skills.points;
  return Math.max(0, level - S.startLevel + 1) * S.perLevel;
}

export function respecCost(level: number, cfg: BalanceConfig): number {
  return Math.round(cfg.skills.respecGoldPerLevel * level);
}

// ---------------------------------------------------------------- 預設戰術

const damageScore = (s: SkillDef) => (s.pow ?? 0) * (s.hits ?? 1) * (s.target === 'enemies_n' ? (s.n ?? 1) * 0.6 : 1);

/**
 * 依已學會的技能產生一組合理的預設戰術,讓玩家不用設定也能打。
 * 優先順序:療傷 → 解毒 → 嘲諷 → 增益 → 氣力 → 減益 → 範圍傷害 → 單體傷害。
 */
export function defaultTactics(learned: readonly string[], table: SkillTable): Tactic[] {
  const have = learned.map((id) => table.get(id)).filter((s): s is SkillDef => !!s);
  const rules: Array<{ cat: string; t: Tactic }> = [];
  const add = (cat: string, cond: TacticCond, value: number, s: SkillDef) => rules.push({ cat, t: { cond, value, skill: s.id } });

  const heals = have.filter((s) => s.heal && !s.cleanse);
  const bestHeal = (target: SkillDef['target']) => heals.filter((s) => s.target === target).sort((a, b) => b.heal!.pct - a.heal!.pct)[0];
  const selfHeal = bestHeal('self');
  const allyHeal = bestHeal('ally');
  const groupHeal = bestHeal('allies');
  if (selfHeal) add('heal', 'self_hp_le', 45, selfHeal);
  if (allyHeal) add('heal', 'ally_low_le', 55, allyHeal);
  if (groupHeal) add('heal', 'ally_avg_le', 65, groupHeal);
  for (const s of have.filter((x) => x.cleanse).slice(0, 1)) add('cleanse', 'always', 0, s);
  for (const s of have.filter((x) => x.taunt).slice(0, 1)) add('taunt', 'always', 0, s);
  for (const s of have.filter((x) => (x.effect || x.hot) && (x.target === 'self' || x.target === 'allies' || x.target === 'ally') && !x.heal && !x.cleanse).slice(0, 1)) add('buff', 'always', 0, s);
  for (const s of have.filter((x) => x.spGain).slice(0, 1)) add('sp', 'sp_le', 35, s);
  for (const s of have.filter((x) => (x.effect || x.dot) && !x.pow && (x.target === 'enemy' || x.target === 'all_enemies')).slice(0, 1)) add('debuff', 'always', 0, s);
  const dmg = have.filter((x) => x.pow && ['enemy', 'lowest_enemy', 'enemies_n', 'all_enemies'].includes(x.target));
  const aoe = dmg.filter((x) => x.target === 'all_enemies' || x.target === 'enemies_n').sort((a, b) => damageScore(b) - damageScore(a))[0];
  if (aoe) add('aoe', 'foes_ge', 3, aoe);
  const single = dmg.filter((x) => x !== aoe).sort((a, b) => damageScore(b) - damageScore(a));
  if (single[0]) add('dmg', 'always', 0, single[0]);
  if (single[1]) add('dmg', 'always', 0, single[1]);
  for (const cat of ['debuff', 'sp', 'buff', 'taunt', 'cleanse']) {
    while (rules.length > MAX_TACTICS) {
      const i = rules.findIndex((r) => r.cat === cat);
      if (i < 0) break;
      rules.splice(i, 1);
    }
  }
  return rules.slice(0, MAX_TACTICS).map((r) => r.t);
}
