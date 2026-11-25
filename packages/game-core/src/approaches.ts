import type { BalanceConfig } from './config';

/**
 * 人物主動來往的純函式:來信、登門、求助。
 * 這裡只算「今天會不會有人來找你」與「是誰」的權重;內容與結算由資料與伺服器負責。
 */

export const APPROACH_KINDS = ['letter', 'call', 'plea'] as const;
export type ApproachKind = (typeof APPROACH_KINDS)[number];
export const APPROACH_KIND_NAMES: Record<ApproachKind, string> = { letter: '來信', call: '登門', plea: '求助' };

/**
 * 今天有人來找你的機率:認識的人越多越常有;有義兄弟或宿敵再高一點。
 * @param known 相識以上、而且還在場上的人物數
 */
export function approachChance(known: number, opts: { sworn: boolean; rival: boolean }, cfg: BalanceConfig): number {
  const A = cfg.approaches;
  if (known <= 0 && !opts.rival) return 0;
  const v = A.chanceBase + A.chancePerKnown * Math.max(0, known) + (opts.sworn ? A.chanceSworn : 0) + (opts.rival ? A.chanceRival : 0);
  return Math.min(A.chanceMax, v);
}

/** 挑「是誰來找你」時的權重:交情越深越常來,義兄弟加倍;宿敵固定一個權重(和交情無關)。 */
export function approachWeight(tier: number, opts: { sworn: boolean; rival: boolean }, cfg: BalanceConfig): number {
  const A = cfg.approaches;
  if (opts.rival) return A.weightRival;
  const base = A.weightTier[Math.min(A.weightTier.length - 1, Math.max(0, tier))] ?? 0;
  return base * (opts.sworn ? A.weightSwornMult : 1);
}
