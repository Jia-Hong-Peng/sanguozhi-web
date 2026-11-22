import type { BalanceConfig } from './config';
import type { Attr } from './types';

export type ConsumableDef =
  | { kind: string; name: string; description: string; type: 'heal'; size: 'small' | 'medium' | 'large' }
  | { kind: string; name: string; description: string; type: 'buff'; attr: Attr };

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
  const mult = def.type === 'heal' ? cfg.consumables.heal[def.size].priceMult : cfg.consumables.buff.priceMult;
  return Math.max(1, Math.round(unit * mult));
}

export interface Effect {
  attr: Attr;
  amount: number;
  expiresAt: number;
}

/** 目前有效的暫時加成(依屬性加總,過期的不算)。 */
export function activeTemporary(effects: readonly Effect[], now: number): Partial<Record<Attr, number>> {
  const out: Partial<Record<Attr, number>> = {};
  for (const e of effects) {
    if (e.expiresAt > now) out[e.attr] = (out[e.attr] ?? 0) + e.amount;
  }
  return out;
}
