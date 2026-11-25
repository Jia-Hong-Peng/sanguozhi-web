import type { BalanceConfig } from './config';
import type { Attr, Role } from './types';

/**
 * 人物事件的純函式:拜訪、結義、宿敵。
 * 這裡只算數字(交情、經驗、機率、鬥志),文字與存檔由資料與伺服器負責。
 */

export const VISIT_KINDS = ['chat', 'learn', 'gift'] as const;
export type VisitKind = (typeof VISIT_KINDS)[number];
export const VISIT_KIND_NAMES: Record<VisitKind, string> = { chat: '敘談', learn: '請益', gift: '贈禮' };

/** 人物的定位對應到他能指點的屬性(請益的領悟、結義的信物、了結宿怨的長進都用這個)。 */
export const ROLE_ATTR: Record<Role, Attr> = { dps: 'str', tank: 'con', healer: 'cha', support: 'int' };

/** 這次拜訪增加多少交情(不受每日上限限制,但一位人物一天只能拜訪一次)。 */
export function visitBond(kind: VisitKind, cfg: BalanceConfig): number {
  return cfg.relations.visit[kind];
}

/** 贈禮要花多少金幣:依自己的等級(用「幾場出征的金幣」換算)。 */
export function visitGiftCost(goldPerFight: number, cfg: BalanceConfig): number {
  return Math.max(1, Math.round(goldPerFight * cfg.relations.visit.giftGoldFights));
}

/** 請益得到的經驗:升級所需經驗的一個比例,交情越深他教得越多。 */
export function visitLearnExp(expToNext: number, tier: number, cfg: BalanceConfig): number {
  const V = cfg.relations.visit;
  return Math.max(1, Math.round(expToNext * V.learnExpPct * (1 + V.learnTierBonus * Math.max(0, tier))));
}

/** 請益時「領悟」(屬性歷練 +1)的機率:交情到相熟才有。 */
export function visitInsightChance(tier: number, cfg: BalanceConfig): number {
  const t = cfg.relations.visit.insight;
  return t[Math.min(t.length - 1, Math.max(0, tier))] ?? 0;
}

/** 結義的對象是兄姊還是弟妹:他的等級不低於你就是兄姊。 */
export function swornTitle(figureGender: string, elder: boolean): string {
  if (figureGender === 'female') return elder ? '義姊' : '義妹';
  return elder ? '義兄' : '義弟';
}

/** 鬥志:敗給這位宿敵幾次,之後的對決自己的生命與傷害就提高多少(有上限;贏了不會消失,一直留到這段恩怨結束)。 */
export function rivalResolve(lossStreak: number, cfg: BalanceConfig): number {
  const R = cfg.relations.rival;
  return Math.min(R.resolveMax, Math.max(0, lossStreak) * R.resolvePerLoss);
}

/** 認輸(放棄宿敵)要賠多少名望。 */
export function rivalAbandonFame(fame: number, cfg: BalanceConfig): number {
  const R = cfg.relations.rival;
  return Math.min(Math.max(0, fame), Math.max(R.abandonFameMin, Math.round(fame * R.abandonFamePct)));
}
