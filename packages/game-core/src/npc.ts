import type { BalanceConfig } from './config';
import type { MaterialKind } from './types';

/**
 * NPC(江湖客):讓單人也有人氣的模擬玩家。
 * 全部是純函式,時間由呼叫端傳進來,伺服器不需要排程器。
 */

/** NPC 等級隨時間趨近上限(飽和成長):越久越接近 cap,永遠不超過。 */
export function npcLevelAt(startLevel: number, cap: number, elapsedRealHours: number, gameSpeed: number, cfg: BalanceConfig): number {
  const t = Math.max(0, elapsedRealHours) * Math.max(0.0001, gameSpeed);
  const lv = startLevel + (cap - startLevel) * (1 - Math.exp(-t / cfg.npc.growthHours));
  return Math.max(startLevel, Math.min(cap, Math.floor(lv)));
}

/** NPC 的名望與勝場由等級推出,讓排行榜看起來合理。 */
export function npcFame(level: number): number {
  return Math.round(level * level * 2);
}
export function npcWins(level: number, jitter: number): number {
  return Math.max(0, Math.round(level * 6 + jitter));
}

/** NPC 願意為一件裝備出的最高價(店面價的一個比例,低於店面價,所以不會有套利)。 */
export function npcBidCeiling(shopPrice: number, cfg: BalanceConfig): number {
  return Math.floor(shopPrice * cfg.npc.buyFraction);
}

/** NPC 上架一件裝備的起標價:店面價乘上一個落在加價區間的係數(0..1 的亂數 r)。 */
export function npcListPrice(shopPrice: number, r: number, cfg: BalanceConfig): { start: number; buyout: number } {
  const [lo, hi] = cfg.npc.listMarkup;
  const start = Math.max(1, Math.round(shopPrice * (lo + (hi - lo) * r)));
  return { start, buyout: Math.round(start * cfg.npc.buyoutMult) };
}

/** 材料的公道單價。NPC 買單價不高於公道價 × buyMaterialMax 的玩家上架;自己上架在公道價附近。 */
export function materialFairUnit(kind: MaterialKind, cfg: BalanceConfig): number {
  return cfg.npc.materialPrice[kind];
}

/** 一個 tick 週期的毫秒數(遊戲速度越快,NPC 越活躍)。 */
export function npcTickMs(cfg: BalanceConfig): number {
  return (cfg.npc.tickMinutes * 60_000) / Math.max(0.0001, cfg.gameSpeed);
}

/** 從上次 tick 到現在要補幾輪(有上限,避免伺服器停很久後一次做太多)。 */
export function npcRounds(lastTickAt: number | null, now: number, cfg: BalanceConfig): number {
  if (lastTickAt === null) return 1;
  return Math.min(cfg.npc.maxCatchUp, Math.floor((now - lastTickAt) / npcTickMs(cfg)));
}
