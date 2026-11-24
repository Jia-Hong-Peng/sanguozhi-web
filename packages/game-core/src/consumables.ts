import type { BalanceConfig } from './config';
import { ATTRS, type Attr } from './types';

export type ConsumableDef =
  | { kind: string; name: string; description: string; type: 'heal'; size: 'small' | 'medium' | 'large' }
  | { kind: string; name: string; description: string; type: 'buff'; attr: Attr }
  /** 奇策:一段時間內出征、擂台、關隘的經驗、金幣或掉寶提高(不是屬性) */
  | { kind: string; name: string; description: string; type: 'boon'; boon: Boon };

export const BOONS = ['exp', 'gold', 'drop'] as const;
export type Boon = (typeof BOONS)[number];
export const BOON_NAMES: Record<Boon, string> = { exp: '經驗', gold: '金幣', drop: '掉寶' };
/** 奇策存在效果表裡用的代號 */
export const boonKey = (b: Boon) => `boon_${b}`;

/** 回復量(最大生命的比例)。 */
export function healAmount(def: Extract<ConsumableDef, { type: 'heal' }>, maxHpValue: number, cfg: BalanceConfig): number {
  return Math.floor(maxHpValue * cfg.consumables.heal[def.size].pct);
}

export function buffAmount(level: number, cfg: BalanceConfig): number {
  const b = cfg.consumables.buff;
  return Math.max(1, Math.round(b.amountBase + b.amountPerLevel * level));
}

/** 一場同等級出征大約賺多少金幣,藥品價格以此為單位。 */
export function goldPerFight(level: number, cfg: BalanceConfig): number {
  return cfg.rewards.goldBase + cfg.rewards.goldPerLevel * level;
}

export function consumablePrice(def: ConsumableDef, level: number, cfg: BalanceConfig): number {
  const unit = goldPerFight(level, cfg);
  const mult = def.type === 'heal' ? cfg.consumables.heal[def.size].priceMult : def.type === 'boon' ? cfg.consumables.boon.priceMult : cfg.consumables.buff.priceMult;
  return Math.max(1, Math.round(unit * mult));
}

export interface Effect {
  /** 屬性,或奇策的代號(boon_exp 等) */
  attr: Attr | string;
  amount: number;
  expiresAt: number;
}

/** 目前有效的暫時加成(依屬性加總,過期的不算)。 */
export function activeTemporary(effects: readonly Effect[], now: number): Partial<Record<Attr, number>> {
  const out: Partial<Record<Attr, number>> = {};
  for (const e of effects) {
    if (e.expiresAt > now && (ATTRS as readonly string[]).includes(e.attr)) out[e.attr as Attr] = (out[e.attr as Attr] ?? 0) + e.amount;
  }
  return out;
}

/** 目前有效的奇策:經驗、金幣、掉寶各提高多少(比例,沒有就是 0)。 */
export function activeBoons(effects: readonly Effect[], now: number): Record<Boon, number> {
  const out: Record<Boon, number> = { exp: 0, gold: 0, drop: 0 };
  for (const e of effects) for (const b of BOONS) if (e.expiresAt > now && e.attr === boonKey(b)) out[b] = e.amount / 100;
  return out;
}
