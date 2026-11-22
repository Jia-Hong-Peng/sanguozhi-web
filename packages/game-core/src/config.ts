import type { Rarity, Slot } from './types';

/** 所有平衡數值。公式只讀這個物件,不在程式裡寫死。 */
export interface BalanceConfig {
  /** 遊戲速度倍率。只影響:點數回復、生命回復。 */
  gameSpeed: number;
  level: { max: number; expCoef: number; expExponent: number; expMin: number };
  attributes: {
    start: number;
    trainCapBase: number;
    trainCapPerLevel: number;
    trainCost: { base: number; growth: number; exponent: number };
  };
  hp: {
    base: number;
    perLevel: number;
    perCon: number;
    regenPctPerHour: number;
    regenPerInt: number;
    /** 生命低於最大生命的這個比例時,不能出征(避免白白浪費點數) */
    minFightPct: number;
  };
  points: { expedition: { max: number; regenMinutes: number } };
  combat: {
    baseHit: number;
    hitSpread: number;
    minHit: number;
    maxHit: number;
    armorPerLevel: number;
    armorBase: number;
    armorCap: number;
    blockReduction: number;
    blockCap: number;
    blockPerStr: number;
    baseCrit: number;
    critCap: number;
    critMult: number;
    doubleMax: number;
    doubleBase: number;
    doublePerLevel: number;
    strDamage: number;
    maxRounds: number;
    minDamage: number;
  };
  unarmed: { min: number; max: number };
  enemy: {
    /** 敵人屬性 = attrBase + attrPerLevel × 等級 + attrQuad × 等級² */
    attrBase: number;
    attrPerLevel: number;
    attrQuad: number;
    weaponBase: number;
    weaponPerLevel: number;
    weaponQuad: number;
    armorBase: number;
    armorPerLevel: number;
    armorQuad: number;
    /** 全體敵人的生命倍率 */
    hpMult: number;
  };
  rewards: {
    /** 同等級敵人升一級需要打幾場:fightsBase + fightsSlope × 等級 */
    fightsBase: number;
    fightsSlope: number;
    goldBase: number;
    goldPerLevel: number;
    goldVariance: number;
    fameBase: number;
  };
  loot: {
    dropChance: number;
    rarityWeights: Record<Rarity, number>;
    rarityMult: Record<Rarity, number>;
    sellMult: Record<Rarity, number>;
    modCount: Record<Rarity, [number, number]>;
    /** 部位係數:武器傷害、防具護甲的相對大小 */
    slotCoef: Record<Slot, number>;
    /** 掉落時各部位被抽到的相對權重(乘上範本自己的權重) */
    slotWeight: Record<Slot, number>;
    attrPerLevel: number;
    critPerLevel: number;
    critBase: number;
    critMax: number;
    armorAffixPerLevel: number;
    weaponPerLevel: number;
    armorPerLevel: number;
    weaponSpread: number;
  };
  shop: {
    /** 買價 = priceBase × 物品等級^priceExponent × 稀有度倍率 × 部位係數 */
    priceBase: number;
    priceExponent: number;
    slotPrice: Record<Slot, number>;
    /** 賣給商人的價格 = 買價 × sellRatio */
    sellRatio: number;
    stockSize: { weaponsmith: number; armorsmith: number; general: number };
    refreshMinutes: number;
    /** 商店物品等級 = 玩家等級 + 城池加成 + [lo, hi] 內隨機 */
    levelSpread: [number, number];
    rarityWeights: Record<Rarity, number>;
  };
  consumables: {
    /** 藥品價格 = (goldBase + goldPerLevel × 玩家等級) × priceMult */
    heal: Record<'small' | 'medium' | 'large', { pct: number; priceMult: number }>;
    buff: { minutes: number; amountBase: number; amountPerLevel: number; priceMult: number };
    stackMax: number;
  };
  travel: { goldPerHop: number; goldPerLevel: number; minutesPerHop: number };
  arena: {
    unlockLevel: number;
    cooldownWinMinutes: number;
    cooldownLossMinutes: number;
    maxRanksAbove: number;
    rewardMult: number;
    fameBase: number;
    fameRankJump: number;
  };
  quests: { maxActive: number };
  inventory: { pages: number; cols: number; rows: number };
  start: { gold: number; jade: number };
}
