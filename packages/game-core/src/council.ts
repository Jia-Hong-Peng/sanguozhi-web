import type { BalanceConfig } from './config';
import { goldPerFight } from './consumables';

/** 評定的考核等第:甲、乙、丙、丁。 */
export type CouncilGrade = 'a' | 'b' | 'c' | 'd';
export const COUNCIL_GRADE_NAMES: Record<CouncilGrade, string> = { a: '甲', b: '乙', c: '丙', d: '丁' };
export type CouncilPledgeId = 'safe' | 'normal' | 'vow';

/** 這種領命方式實際要做幾次(至少 1)。 */
export function councilTarget(amount: number, pledge: CouncilPledgeId, cfg: BalanceConfig): number {
  return Math.max(1, Math.round(amount * cfg.council.pledges[pledge].target));
}

/** 依完成比例評等;超過 over.at 倍算「超額」。 */
export function councilGrade(progress: number, target: number, cfg: BalanceConfig): { grade: CouncilGrade; over: boolean; great: boolean } {
  const ratio = target > 0 ? progress / target : 0;
  const G = cfg.council.grades;
  const grade: CouncilGrade = ratio >= G.a.min ? 'a' : ratio >= G.b.min ? 'b' : ratio >= G.c.min ? 'c' : 'd';
  return { grade, over: ratio >= cfg.council.over.at, great: ratio >= cfg.council.great.at };
}

/** 器重帶來的賞賜加成(戰功與金幣)。 */
export function councilFavorMult(favor: number, cfg: BalanceConfig): number {
  return 1 + Math.max(0, Math.min(cfg.council.favor.max, favor)) * cfg.council.favor.rewardPerPoint;
}

export interface CouncilOutcome {
  grade: CouncilGrade;
  over: boolean;
  /** 大功(比超額更多) */
  great: boolean;
  /** 立了軍令狀卻沒到乙等 */
  vowFailed: boolean;
  /** 戰功(負的是罰;沒仕官的人由呼叫端忽略) */
  merit: number;
  fame: number;
  gold: number;
  /** 玉石(原本酒館任務與每週試煉給的,併到這裡) */
  jade: number;
  /** 器重的增減 */
  favor: number;
  /** 這次有沒有屬性歷練 */
  growth: boolean;
}

/**
 * 一期差事的考核結果。純函式:完成數、目標、領命方式、目前的器重、等級、有沒有仕官。
 * 沒仕官的人拿不到戰功,名望改成乘上 wandererFameMult。
 */
export function councilOutcome(
  input: { progress: number; target: number; pledge: CouncilPledgeId; favor: number; level: number; inFaction: boolean; bonus?: number },
  cfg: BalanceConfig,
): CouncilOutcome {
  const C = cfg.council;
  const { grade, over, great } = councilGrade(input.progress, input.target, cfg);
  const P = C.pledges[input.pledge];
  const vowFailed = input.pledge === 'vow' && (grade === 'c' || grade === 'd');
  if (vowFailed) {
    return { grade, over: false, great: false, vowFailed: true, merit: -C.vowFail.merit, fame: 0, gold: 0, jade: 0, favor: -C.vowFail.favor, growth: false };
  }
  const gm = grade === 'd' ? 0 : C.grades[grade].mult;
  // bonus:這件差事本身的賞賜權重(成本高的差事多一些)乘上志向的本行加成
  const mult = gm * P.reward * (great ? C.great.mult : over ? C.over.mult : 1) * (input.bonus ?? 1);
  const fav = councilFavorMult(input.favor, cfg);
  const favor = grade === 'a' ? (input.pledge === 'vow' ? C.favor.vowA : C.favor.a) : grade === 'b' ? C.favor.b : grade === 'c' ? C.favor.c : C.favor.d;
  return {
    grade,
    over,
    great,
    vowFailed: false,
    merit: input.inFaction ? Math.round(C.reward.merit * mult * fav) : 0,
    fame: Math.round(C.reward.fame * mult * (input.inFaction ? 1 : C.reward.wandererFameMult)),
    gold: Math.round(goldPerFight(input.level, cfg) * C.reward.goldFights * mult * fav),
    jade: Math.round(C.reward.jade * mult),
    favor,
    growth: grade === 'a' && P.growth,
  };
}
