import type { BalanceConfig } from './config';
import { ATTRS, type Attr, type AttrRecord, type Equipped } from './types';

export interface AttrDetail {
  base: number;
  trained: number;
  /** 評定的屬性歷練 */
  growth: number;
  equipment: number;
  temporary: number;
  effective: number;
  cap: number;
  nextCost: number | null;
}

export function zeroAttrs(): AttrRecord {
  return { str: 0, dex: 0, agi: 0, con: 0, cha: 0, int: 0 };
}

/** 訓練上限:隨等級提高。 */
export function trainCap(level: number, cfg: BalanceConfig): number {
  return cfg.attributes.trainCapBase + cfg.attributes.trainCapPerLevel * level;
}

/** 已訓練 trained 點的屬性,再訓練 1 點需要多少金幣。 */
export function trainCost(trained: number, cfg: BalanceConfig): number {
  const { base, growth, exponent } = cfg.attributes.trainCost;
  return Math.max(1, Math.round(base * Math.pow(1 + trained * growth, exponent)));
}

export function equipmentAttrBonus(equipped: Equipped): AttrRecord {
  const total = zeroAttrs();
  for (const item of Object.values(equipped)) {
    if (!item) continue;
    for (const a of ATTRS) total[a] += item.attrs[a] ?? 0;
  }
  return total;
}

export interface AttrInput {
  level: number;
  /** 每項屬性已訓練的點數 */
  trained: AttrRecord;
  equipped: Equipped;
  temporary?: Partial<AttrRecord>;
  /** 評定的屬性歷練(只影響明細的顯示;戰鬥端把它併進 trained 傳進來) */
  growth?: Partial<AttrRecord>;
}

export function attributeDetails(input: AttrInput, cfg: BalanceConfig): Record<Attr, AttrDetail> {
  const bonus = equipmentAttrBonus(input.equipped);
  const cap = trainCap(input.level, cfg);
  const out = {} as Record<Attr, AttrDetail>;
  for (const a of ATTRS) {
    const trained = input.trained[a];
    const growth = input.growth?.[a] ?? 0;
    const base = cfg.attributes.start + trained + growth;
    const temporary = input.temporary?.[a] ?? 0;
    out[a] = {
      base: cfg.attributes.start,
      trained,
      growth,
      equipment: bonus[a],
      temporary,
      effective: base + bonus[a] + temporary,
      cap,
      nextCost: trained >= cap ? null : trainCost(trained, cfg),
    };
  }
  return out;
}

export function effectiveAttrs(input: AttrInput, cfg: BalanceConfig): AttrRecord {
  const d = attributeDetails(input, cfg);
  const out = zeroAttrs();
  for (const a of ATTRS) out[a] = d[a].effective;
  return out;
}

export type TrainFailure = 'cap' | 'gold';

export type TrainCheck =
  | { ok: true; cost: number; newTrained: number }
  | { ok: false; reason: TrainFailure; cost: number | null };

/** 檢查能不能訓練。不改任何資料。 */
export function checkTrain(
  trained: number,
  level: number,
  gold: number,
  cfg: BalanceConfig,
): TrainCheck {
  if (trained >= trainCap(level, cfg)) return { ok: false, reason: 'cap', cost: null };
  const cost = trainCost(trained, cfg);
  if (gold < cost) return { ok: false, reason: 'gold', cost };
  return { ok: true, cost, newTrained: trained + 1 };
}
