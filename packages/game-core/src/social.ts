import type { BalanceConfig } from './config';
import { goldPerFight } from './consumables';

// ------------------------------------------------------------------ 拍賣

/** 目前要出價的最低金額。 */
export function auctionMinBid(startPrice: number, currentBid: number, cfg: BalanceConfig): number {
  if (currentBid <= 0) return startPrice;
  return Math.max(currentBid + 1, Math.ceil(currentBid * (1 + cfg.auction.minIncrementPct)));
}

export function auctionListingFee(startPrice: number, cfg: BalanceConfig): number {
  return Math.max(1, Math.round(startPrice * cfg.auction.listingFeePct));
}

export interface SaleSplit {
  fee: number;
  sellerGets: number;
}

export function auctionSaleSplit(price: number, cfg: BalanceConfig): SaleSplit {
  const fee = Math.floor(price * cfg.auction.saleFeePct);
  return { fee, sellerGets: price - fee };
}

export function auctionDurationMs(hours: number, cfg: BalanceConfig): number {
  return Math.round((hours * 3_600_000) / Math.max(0.0001, cfg.gameSpeed));
}

/** 結標前有人出價時,新的結標時間。超過延長次數就不再延長。 */
export function antiSnipe(endsAt: number, now: number, extendsUsed: number, cfg: BalanceConfig): { endsAt: number; extended: boolean } {
  const window = Math.round((cfg.auction.antiSnipeMinutes * 60_000) / Math.max(0.0001, cfg.gameSpeed));
  if (endsAt - now <= window && extendsUsed < cfg.auction.antiSnipeMaxExtends) return { endsAt: endsAt + window, extended: true };
  return { endsAt, extended: false };
}

// ------------------------------------------------------------------ 公會

/** 累計捐獻對應的公會等級(1 起算)。 */
export function guildLevel(donatedTotal: number, cfg: BalanceConfig): number {
  const G = cfg.guild;
  let lv = 1;
  while (lv < G.maxLevel && donatedTotal >= G.levelDonation * Math.pow(lv, G.levelExponent)) lv += 1;
  return lv;
}

export function guildNextLevelAt(level: number, cfg: BalanceConfig): number | null {
  const G = cfg.guild;
  return level >= G.maxLevel ? null : Math.round(G.levelDonation * Math.pow(level, G.levelExponent));
}

export function guildCapacity(level: number, cfg: BalanceConfig): number {
  return cfg.guild.baseMembers + cfg.guild.membersPerLevel * (level - 1);
}

/** 公會等級對獎勵的加成(1 級 = 0)。 */
export function guildBonus(level: number, cfg: BalanceConfig): { gold: number; exp: number } {
  return { gold: cfg.guild.goldBonusPerLevel * (level - 1), exp: cfg.guild.expBonusPerLevel * (level - 1) };
}

// ------------------------------------------------------------------ 簽到

export interface DailyReward {
  gold: number;
  jade: number;
  streak: number;
}

/** 簽到獎勵。streak 是這次簽到之後的連續天數。 */
export function dailyReward(level: number, streak: number, cfg: BalanceConfig): DailyReward {
  const D = cfg.daily;
  const base = goldPerFight(level, cfg) * D.goldFights;
  const bonus = 1 + D.streakBonusPct * (Math.min(streak, D.streakCap) - 1);
  return {
    gold: Math.round(base * bonus),
    jade: streak % D.jadeEvery === 0 ? D.jadeAmount : 0,
    streak,
  };
}

/** 這次簽到後的連續天數。間隔太久歸零。 */
export function nextStreak(prevStreak: number, lastAt: number | null, now: number, cfg: BalanceConfig): number {
  if (lastAt === null) return 1;
  const gap = now - lastAt;
  const reset = (cfg.daily.resetHours * 3_600_000) / Math.max(0.0001, cfg.gameSpeed);
  return gap > reset ? 1 : prevStreak + 1;
}

export function dailyCooldownMs(cfg: BalanceConfig): number {
  return Math.round((cfg.daily.cooldownHours * 3_600_000) / Math.max(0.0001, cfg.gameSpeed));
}

// ------------------------------------------------------------------ 季節活動

export interface SeasonalEvent {
  id: string;
  name: string;
  description: string;
  /** 遊戲曆的月份(1–12) */
  months: number[];
  goldMult: number;
  expMult: number;
  /** 掉落率倍率 */
  dropMult: number;
}

export function activeEvents(events: readonly SeasonalEvent[], month: number): SeasonalEvent[] {
  return events.filter((e) => e.months.includes(month));
}

/** 同時進行的活動疊加(乘法)。 */
export function eventMultipliers(events: readonly SeasonalEvent[], month: number): { gold: number; exp: number; drop: number } {
  const act = activeEvents(events, month);
  return {
    gold: act.reduce((m, e) => m * e.goldMult, 1),
    exp: act.reduce((m, e) => m * e.expMult, 1),
    drop: act.reduce((m, e) => m * e.dropMult, 1),
  };
}
