import type { BalanceConfig } from './config';

/**
 * 人物主動來往的純函式:來信、登門、求助。
 * 這裡只算「今天會不會有人來找你」、「是誰」的權重,以及「他會提起你們之間的哪件事」;內容與結算由資料與伺服器負責。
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

// ------------------------------------------------------------ 往事

/**
 * 人物來找你時會提起的往事。前五種來自上一次來往的結果,後面來自你們之間的其他紀錄。
 * kept 守信、broken 失信、ignored 沒有回應、slighted 你的回應讓他不好受、favored 你待他很厚。
 * 順序就是優先順序:第一件成立的會被提起。
 */
export const RECALL_KEYS = ['kept', 'broken', 'ignored', 'slighted', 'favored', 'duel_won', 'duel_lost', 'gift', 'absent', 'sworn', 'regular', 'old'] as const;
export type RecallKey = (typeof RECALL_KEYS)[number];
export type PastKind = 'kept' | 'broken' | 'ignored' | 'slighted' | 'favored' | 'plain';

/** 上一次來往在這位人物心裡留下什麼:看結局,當場了結的再看交情的增減。 */
export function pastKind(status: string, bondDelta: number, cfg: BalanceConfig): PastKind {
  if (status === 'done') return 'kept';
  if (status === 'failed') return 'broken';
  if (status === 'expired') return 'ignored';
  if (bondDelta < 0) return 'slighted';
  if (bondDelta >= cfg.approaches.memory.favoredAt) return 'favored';
  return 'plain';
}

export interface ApproachMemory {
  /** 上一次了結的來往(沒有就是 null) */
  last: { kind: PastKind; daysAgo: number } | null;
  /** 最近一場宿敵對決是不是你贏(沒打過就是 null) */
  duelWon: boolean | null;
  /** 上次送禮是幾個遊戲日前 */
  giftDaysAgo: number | null;
  visits: number;
  /** 上次登門拜訪是幾個遊戲日前(沒去過就是 null) */
  daysSinceVisit: number | null;
  swornDays: number | null;
  knownDays: number;
  tier: number;
  rival: boolean;
}

/** 這件往事現在成不成立。 */
export function recallHolds(key: RecallKey, m: ApproachMemory, cfg: BalanceConfig): boolean {
  const M = cfg.approaches.memory;
  switch (key) {
    case 'kept':
    case 'broken':
    case 'ignored':
    case 'slighted':
    case 'favored':
      return !!m.last && m.last.kind === key && m.last.daysAgo <= M.recallDays;
    case 'duel_won':
      return m.rival && m.duelWon === true;
    case 'duel_lost':
      return m.rival && m.duelWon === false;
    case 'gift':
      return m.giftDaysAgo !== null && m.giftDaysAgo <= M.giftDays;
    case 'absent':
      return !m.rival && m.tier >= 2 && (m.daysSinceVisit ?? m.knownDays) >= M.absentDays;
    case 'sworn':
      return m.swornDays !== null && m.swornDays >= 1;
    case 'regular':
      return m.visits >= M.regularVisits;
    case 'old':
      return m.knownDays >= M.oldDays;
  }
}

/** 這次來往要提起哪一件往事:照優先順序,第一件成立的;都不成立就不提。 */
export function recallPick(m: ApproachMemory, cfg: BalanceConfig): RecallKey | null {
  for (const k of RECALL_KEYS) if (recallHolds(k, m, cfg)) return k;
  return null;
}
