import type { BalanceConfig } from './config';

export interface PointState {
  points: number;
  /** 上次結算的絕對時間(毫秒)。 */
  updatedAt: number;
}

/**
 * 依經過的時間補算點數。
 * 回傳新的狀態;滿點時 updatedAt 直接跳到 now,避免滿了之後還在累積時間。
 */
export function regenPoints(
  state: PointState,
  now: number,
  max: number,
  regenMinutes: number,
  gameSpeed: number,
): PointState {
  if (state.points >= max) return { points: max, updatedAt: now };
  const interval = (regenMinutes * 60_000) / Math.max(0.0001, gameSpeed);
  const elapsed = Math.max(0, now - state.updatedAt);
  const gained = Math.floor(elapsed / interval);
  if (gained <= 0) return { points: state.points, updatedAt: state.updatedAt };
  const points = Math.min(max, state.points + gained);
  return { points, updatedAt: points >= max ? now : state.updatedAt + gained * interval };
}

export function regenExpeditionPoints(state: PointState, now: number, cfg: BalanceConfig): PointState {
  const { max, regenMinutes } = cfg.points.expedition;
  return regenPoints(state, now, max, regenMinutes, cfg.gameSpeed);
}

/** 距離下一點還要多少毫秒;已滿則為 null。 */
export function msToNextPoint(state: PointState, now: number, cfg: BalanceConfig): number | null {
  const { max, regenMinutes } = cfg.points.expedition;
  if (state.points >= max) return null;
  const interval = (regenMinutes * 60_000) / Math.max(0.0001, cfg.gameSpeed);
  return Math.max(0, state.updatedAt + interval - now);
}

/** 任何一種點數距離下一點的毫秒數;已滿為 null。 */
export function msToNextOf(state: PointState, now: number, max: number, regenMinutes: number, gameSpeed: number): number | null {
  if (state.points >= max) return null;
  const interval = (regenMinutes * 60_000) / Math.max(0.0001, gameSpeed);
  return Math.max(0, state.updatedAt + interval - now);
}

export interface HpState {
  hp: number;
  updatedAt: number;
}

/** 每小時回復最大生命的一定比例,智慧提高回復量。 */
export function regenHp(
  state: HpState,
  now: number,
  maxHpValue: number,
  intelligence: number,
  cfg: BalanceConfig,
): HpState {
  if (state.hp >= maxHpValue) return { hp: maxHpValue, updatedAt: now };
  const elapsedHours = Math.max(0, now - state.updatedAt) / 3_600_000;
  const perHour = maxHpValue * cfg.hp.regenPctPerHour * (1 + cfg.hp.regenPerInt * intelligence);
  const hp = Math.min(maxHpValue, state.hp + perHour * elapsedHours * cfg.gameSpeed);
  return { hp, updatedAt: now };
}

export function hpPerHour(maxHpValue: number, intelligence: number, cfg: BalanceConfig): number {
  return maxHpValue * cfg.hp.regenPctPerHour * (1 + cfg.hp.regenPerInt * intelligence) * cfg.gameSpeed;
}

/** 遊戲曆法:現實 1 小時 = 遊戲 1 日。 */
export interface GameDate {
  year: number;
  month: number;
  day: number;
  season: '春' | '夏' | '秋' | '冬';
}

export function gameDate(now: number, epoch: number, startYear: number, realHoursPerGameDay = 1): GameDate {
  const days = Math.floor(Math.max(0, now - epoch) / (realHoursPerGameDay * 3_600_000));
  const year = startYear + Math.floor(days / 360);
  const dayOfYear = days % 360;
  const month = Math.floor(dayOfYear / 30) + 1;
  const day = (dayOfYear % 30) + 1;
  // 起始日是「1 月 1 日 夏」,所以季節從夏開始輪替,每 3 個月一季。
  const seasons = ['夏', '秋', '冬', '春'] as const;
  const season = seasons[Math.floor((month - 1) / 3)] as GameDate['season'];
  return { year, month, day, season };
}
