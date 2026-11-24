import type { BalanceConfig } from './config';

/**
 * 交情與見聞的純函式。
 * 交情:玩家對每位歷史人物一個 0–100 的數值,分成素昧、相識、相熟、知交四階。
 * 見聞:行程、切磋、抵達時有機率遇到的小事;機率與種子都由這裡算,伺服器只負責存檔。
 */

export const BOND_TIER_NAMES = ['素昧', '相識', '相熟', '知交'] as const;

/** 交情階級:0 素昧、1 相識、2 相熟、3 知交。 */
export function bondTier(points: number, cfg: BalanceConfig): number {
  let t = 0;
  for (const need of cfg.bonds.tiers) if (points >= need) t++;
  return t;
}

/** 到下一階還要的交情門檻;已是最高階則為 null。 */
export function bondNextAt(points: number, cfg: BalanceConfig): number | null {
  return cfg.bonds.tiers.find((need) => points < need) ?? null;
}

/** 品級 A、S 的人物需要的名望;其他品級為 0。 */
export function bondFameGate(grade: string, cfg: BalanceConfig): number {
  if (grade === 'S') return cfg.bonds.fameGate.S;
  if (grade === 'A') return cfg.bonds.fameGate.A;
  return 0;
}

/**
 * 這次能增加多少交情:套用同勢力倍率與每日上限。
 * @param todayGain 這位人物今天已經增加的量
 * @param capped 是否受每日上限限制(劇情任務不受限)
 */
export function bondGain(base: number, opts: { sameFaction: boolean; todayGain: number; points: number; capped: boolean }, cfg: BalanceConfig): number {
  const B = cfg.bonds;
  let v = base * (opts.sameFaction ? B.sameFactionMult : 1);
  if (opts.capped) v = Math.min(v, Math.max(0, B.dailyCap - opts.todayGain));
  v = Math.min(v, Math.max(0, B.max - opts.points));
  return Math.max(0, Math.round(v * 10) / 10);
}

export type EncounterTrigger = 'activity' | 'arrive' | 'spar';

/** 這次觸發遇到見聞的機率。 */
export function encounterChance(trigger: EncounterTrigger, hours: number, cfg: BalanceConfig): number {
  const E = cfg.encounters;
  if (trigger === 'arrive') return E.arrive;
  if (trigger === 'spar') return E.spar;
  return Math.min(E.activityMax, E.activityPerHour * Math.max(0, hours));
}

/** 把一段文字變成 32 位元種子(FNV-1a)。同樣的文字永遠得到同樣的種子。 */
export function seedOf(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
