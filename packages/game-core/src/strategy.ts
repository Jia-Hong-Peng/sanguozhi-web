import type { BalanceConfig } from './config';
import type { Rng } from './rng';
import type { AttrRecord } from './types';

/**
 * 天下:勢力、城池內政、戰爭、謀略。全部是純函式,時間與亂數由呼叫端傳入。
 * 參考三國誌NET 的指令(農業、商業、徵兵、訓練、技術開發、城兵駐守、戰爭、挖角),
 * 數值與公式是本專案原創。
 */

export type CitySize = 'capital' | 'large' | 'medium' | 'small';
export const CITY_SIZES: readonly CitySize[] = ['capital', 'large', 'medium', 'small'];

export const COMMANDS = ['agri', 'commerce', 'tech', 'training', 'defense', 'draft', 'donate'] as const;
export type Command = (typeof COMMANDS)[number];
export const COMMAND_NAMES: Record<Command, string> = {
  agri: '農業',
  commerce: '商業',
  tech: '技術開發',
  training: '訓練',
  defense: '城兵駐守',
  draft: '徵兵',
  donate: '米施',
};
export const COMMAND_HINTS: Record<Command, string> = {
  agri: '提高農業,每小時多收糧。看體質與智慧。',
  commerce: '提高商業,每小時多收金。看魅力與智慧。',
  tech: '提高技術,軍隊戰力加成。看智慧。',
  training: '提高訓練度,軍隊戰力加成。看力量與敏捷。',
  defense: '加固城防,守城時加成。看體質與力量。',
  draft: '從城中募兵,花城裡的金。看魅力。',
  donate: '把自己的金幣捐給城池,提高民忠、換取貢獻。',
};

export type CityStat = 'agri' | 'commerce' | 'tech' | 'training' | 'defense' | 'loyalty';

export interface CityState {
  gold: number;
  food: number;
  troops: number;
  agri: number;
  commerce: number;
  tech: number;
  training: number;
  defense: number;
  loyalty: number;
}

const sizeOf = <T,>(table: Record<CitySize, T>, s: CitySize): T => table[s];

export const troopCap = (size: CitySize, cfg: BalanceConfig): number => sizeOf(cfg.strategy.troopCap, size);
const econMult = (size: CitySize, cfg: BalanceConfig): number => sizeOf(cfg.strategy.sizeEcon, size);

/** 初始的城池狀態。 */
export function initialCity(size: CitySize, cfg: BalanceConfig): CityState {
  const s = cfg.strategy.start[size];
  return { ...s };
}

/** 指令用到的屬性平均(用有效屬性,含裝備與藥)。 */
function attrFor(cmd: Command, a: AttrRecord): number {
  switch (cmd) {
    case 'agri':
      return (a.con + a.int) / 2;
    case 'commerce':
      return (a.cha + a.int) / 2;
    case 'tech':
      return a.int;
    case 'training':
      return (a.str + a.agi) / 2;
    case 'defense':
      return (a.con + a.str) / 2;
    case 'draft':
      return a.cha;
    case 'donate':
      return 0;
  }
}

/** 官階索引(0 = 士卒),由貢獻值決定。 */
export function rankIndex(contribution: number, cfg: BalanceConfig): number {
  let idx = 0;
  cfg.strategy.ranks.forEach((r, i) => {
    if (contribution >= r.contribution) idx = i;
  });
  return idx;
}
export const rankName = (idx: number, cfg: BalanceConfig): string => cfg.strategy.ranks[Math.min(idx, cfg.strategy.ranks.length - 1)]!.name;
export function nextRank(contribution: number, cfg: BalanceConfig): { name: string; contribution: number } | null {
  const i = rankIndex(contribution, cfg);
  const n = cfg.strategy.ranks[i + 1];
  return n ? { name: n.name, contribution: n.contribution } : null;
}

/** 一次內政指令對某個城池數值的增加量(越高越難加)。 */
export function commandGain(cmd: Exclude<Command, 'draft' | 'donate'>, attrs: AttrRecord, current: number, rankIdx: number, cfg: BalanceConfig): number {
  const raw = cfg.strategy.statGain * (0.5 + attrFor(cmd, attrs) / 100) * (1 + 0.05 * rankIdx);
  const room = Math.max(0.15, 1 - current / 110);
  return Math.min(100 - current, Math.max(0, raw * room));
}

/** 徵兵:募到的人數(上限是城池容量與城裡的金)。 */
export function draftAmount(attrs: AttrRecord, rankIdx: number, st: CityState, size: CitySize, cfg: BalanceConfig): number {
  const want = Math.round(cfg.strategy.draftBase * (0.6 + attrFor('draft', attrs) / 100) * (1 + 0.05 * rankIdx));
  const byRoom = Math.max(0, troopCap(size, cfg) - st.troops);
  const byGold = Math.floor(st.gold / cfg.strategy.draftGold);
  return Math.max(0, Math.min(want, byRoom, byGold));
}

/** 新兵的訓練度很低,會把全城平均拉下來。 */
export function trainingAfterDraft(training: number, troops: number, drafted: number, cfg: BalanceConfig): number {
  if (drafted <= 0) return training;
  return (training * troops + cfg.strategy.recruitTraining * drafted) / (troops + drafted);
}

export function commandContribution(cmd: Command, goldDonated: number, cfg: BalanceConfig): number {
  if (cmd === 'donate') return Math.floor(goldDonated / cfg.strategy.donateGoldPerContribution);
  return cfg.strategy.contribution[cmd];
}

/** 米施:捐出的金幣提高多少民忠。 */
export function donateLoyalty(gold: number, size: CitySize, cfg: BalanceConfig): number {
  return Math.min(10, (gold / cfg.strategy.donateGoldPerLoyalty) / econMult(size, cfg));
}

/** 城池在一段時間內的自然變化。hours 是遊戲小時(已乘上遊戲速度)。 */
export function cityTick(st: CityState, size: CitySize, hours: number, cfg: BalanceConfig): CityState {
  if (hours <= 0) return st;
  const S = cfg.strategy;
  const m = econMult(size, cfg);
  const out = { ...st };
  out.gold = Math.min(S.goldCap, st.gold + st.commerce * S.goldPerCommerce * m * hours * (0.5 + st.loyalty / 100));
  const upkeep = st.troops * S.foodPerTroop * hours;
  let food = st.food + st.agri * S.foodPerAgri * m * hours * (0.5 + st.loyalty / 100) - upkeep;
  if (food < 0) {
    food = 0;
    out.troops = Math.floor(st.troops * Math.pow(1 - S.starveRate, hours));
  }
  out.food = Math.min(S.foodCap, food);
  // 民忠往穩定值(60)靠攏;技術、訓練、城防緩慢折舊
  out.loyalty = st.loyalty + (S.loyaltyBase - st.loyalty) * Math.min(1, S.loyaltyDrift * hours);
  const decay = Math.min(1, S.decayPerHour * hours);
  out.training = Math.max(S.minTraining, st.training - st.training * decay);
  out.defense = Math.max(S.minDefense, st.defense - st.defense * decay);
  return out;
}

/** 薪俸(每天一次)。 */
export function salaryFor(rankIdx: number, level: number, cfg: BalanceConfig): number {
  return Math.round(cfg.strategy.salaryBase * (1 + rankIdx) * (1 + level / 25));
}

// ---------------------------------------------------------------- 戰爭

export function troopPower(troops: number, training: number, tech: number): number {
  return Math.max(0, troops) * (0.5 + training / 200) * (1 + tech / 200);
}

export function attackPower(troops: number, training: number, tech: number, bonus: number): number {
  return troopPower(troops, training, tech) * (1 + bonus);
}

export function defensePower(troops: number, training: number, tech: number, defense: number, size: CitySize, bonus: number, cfg: BalanceConfig): number {
  const W = cfg.strategy.war;
  const walls = defense * W.wallPerPoint * econMult(size, cfg);
  return (troopPower(troops, training, tech) + walls) * (1 + bonus) * W.defenderEdge;
}

/** 勢力越大,進攻越吃力(追趕機制):進攻方比防守方多一座城,戰力減 catchUp。 */
export function dominancePenalty(attackerCities: number, defenderCities: number, cfg: BalanceConfig): number {
  const W = cfg.strategy.war;
  return Math.min(W.catchUpMax, Math.max(0, (attackerCities - defenderCities) * W.catchUpPerCity));
}

/** 一次進軍能派出多少兵(來源城池的一部分,不能掏空)。 */
export function commitTroops(sourceTroops: number, attackerCities: number, avgCities: number, cfg: BalanceConfig): number {
  const W = cfg.strategy.war;
  const frac = Math.max(W.commitMin, W.commitFrac - 0.04 * Math.max(0, attackerCities - avgCities));
  return Math.max(0, Math.floor(sourceTroops * frac));
}

export interface WarOutcome {
  attackerWins: boolean;
  /** 進攻方活下來的兵力 */
  attackerSurvivors: number;
  /** 防守方活下來的兵力(守城失敗時,他們會撤退) */
  defenderSurvivors: number;
  attackerPower: number;
  defenderPower: number;
  roll: number;
}

export function resolveWar(attackerPower: number, defenderPower: number, attackerTroops: number, defenderTroops: number, rng: Rng, cfg: BalanceConfig): WarOutcome {
  const W = cfg.strategy.war;
  const roll = 1 + (rng.next() * 2 - 1) * W.noise;
  const a = attackerPower * roll;
  const d = Math.max(1, defenderPower);
  const attackerWins = a > d;
  const ratio = attackerWins ? d / Math.max(1, a) : a / d; // 輸家與贏家的實力比,越接近 1 損失越慘重
  const winnerLoss = Math.min(0.85, Math.max(W.minWinnerLoss, W.lossBase * Math.pow(ratio, 0.8)));
  const loserLoss = attackerWins ? Math.min(1, 0.5 + 0.5 * ratio) : Math.min(1, 0.4 + 0.4 * ratio);
  return {
    attackerWins,
    attackerSurvivors: Math.floor(attackerTroops * (1 - (attackerWins ? winnerLoss : loserLoss))),
    defenderSurvivors: Math.floor(defenderTroops * (1 - (attackerWins ? loserLoss : winnerLoss))),
    attackerPower: Math.round(attackerPower),
    defenderPower: Math.round(defenderPower),
    roll,
  };
}

export const warBonusAfterFight = (current: number, cfg: BalanceConfig): number => Math.min(cfg.strategy.war.bonusCap, current + cfg.strategy.war.bonusPerWin);

// ---------------------------------------------------------------- 謀略與挖角

export const INTRIGUES = ['rumor', 'arson', 'discord'] as const;
export type Intrigue = (typeof INTRIGUES)[number];
export const INTRIGUE_NAMES: Record<Intrigue, string> = { rumor: '流言', arson: '縱火', discord: '離間' };
export const INTRIGUE_HINTS: Record<Intrigue, string> = {
  rumor: '散播流言,降低敵城的民忠(民忠低,收入少)。',
  arson: '夜裡放火,燒掉敵城一部分糧草。',
  discord: '離間軍心,降低敵城的訓練度。',
};

export function intrigueChance(int: number, target: CityState, cfg: BalanceConfig): number {
  const I = cfg.strategy.intrigue;
  const counter = (target.loyalty + target.defense) / 4;
  return Math.min(0.9, Math.max(0.1, I.baseChance + (int - counter) * I.perInt));
}

export function intrigueEffect(kind: Intrigue, rng: Rng, cfg: BalanceConfig): number {
  const [lo, hi] = cfg.strategy.intrigue[kind];
  return rng.range(lo, hi);
}

export const intrigueGold = (level: number, cfg: BalanceConfig): number => Math.round(cfg.strategy.intrigue.goldBase * (1 + level / 10));

export function poachCost(officerLevel: number, gradeMult: number, cfg: BalanceConfig): number {
  return Math.round(cfg.strategy.poach.goldPerLevel * officerLevel * gradeMult);
}
export function poachChance(cha: number, rankIdx: number, cfg: BalanceConfig): number {
  const P = cfg.strategy.poach;
  return Math.min(P.maxChance, Math.max(P.minChance, P.baseChance + cha / P.chaDiv + rankIdx * 0.03));
}

/** 戰報用的地名等不在這裡;這裡只算兵力在多少城之間的平均。 */
export const averageCities = (counts: number[]): number => (counts.length === 0 ? 0 : counts.reduce((s, n) => s + n, 0) / counts.length);
