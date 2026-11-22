import type { BalanceConfig } from './config';

/** 升到下一級所需經驗。 */
export function expToNext(level: number, cfg: BalanceConfig): number {
  const { expCoef, expExponent, expMin } = cfg.level;
  return Math.max(expMin, Math.round(expCoef * Math.pow(level, expExponent)));
}

export function maxHp(level: number, con: number, cfg: BalanceConfig): number {
  const { base, perLevel, quad, perCon } = cfg.hp;
  return Math.floor(base + perLevel * level + quad * level * level + perCon * con);
}

export interface ExpGain {
  level: number;
  exp: number;
  levelsGained: number;
}

/** 加經驗並處理連續升級。滿級後經驗固定為 0。 */
export function addExp(level: number, exp: number, gain: number, cfg: BalanceConfig): ExpGain {
  if (gain < 0 || !Number.isFinite(gain)) throw new Error('gain must be a non-negative number');
  let lv = level;
  let e = exp + Math.floor(gain);
  let gained = 0;
  while (lv < cfg.level.max) {
    const need = expToNext(lv, cfg);
    if (e < need) break;
    e -= need;
    lv += 1;
    gained += 1;
  }
  if (lv >= cfg.level.max) e = 0;
  return { level: lv, exp: e, levelsGained: gained };
}
