import type { AttrRecord, MaterialKind, Rarity, Role, Slot } from './types';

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
    /** 生命的二次項:等級平方 × 係數,讓高等級的戰鬥不會太短 */
    quad: number;
    perCon: number;
    regenPctPerHour: number;
    regenPerInt: number;
    /** 生命低於最大生命的這個比例時,不能出征(避免白白浪費點數) */
    minFightPct: number;
  };
  points: { expedition: { max: number; regenMinutes: number }; dungeon: { max: number; regenMinutes: number } };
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
    /** 武器傷害與護甲的二次項:物品等級平方 × 係數,讓高等級裝備跟得上敵人 */
    weaponQuad: number;
    armorQuad: number;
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
  /** 玩家之間的材料市集 */
  market: { maxListings: number; saleFeePct: number; maxQty: number; maxPrice: number };
  /** 防洗錢:同一組買賣雙方在視窗時間內最多成交幾次(拍賣與市集共用) */
  trade: { pairLimit: number; windowHours: number };
  auction: {
    durationsHours: number[];
    maxListings: number;
    /** 上架費 = 起標價 × listingFeePct(不退) */
    listingFeePct: number;
    /** 成交手續費 = 成交價 × saleFeePct(從賣家所得扣除) */
    saleFeePct: number;
    /** 每次加價至少是目前出價的這個比例 */
    minIncrementPct: number;
    /** 結標前這幾分鐘內有人出價,結標時間延長同樣長度 */
    antiSnipeMinutes: number;
    antiSnipeMaxExtends: number;
    maxPrice: number;
  };
  guild: {
    minLevel: number;
    createCost: number;
    nameMin: number;
    nameMax: number;
    baseMembers: number;
    membersPerLevel: number;
    maxLevel: number;
    /** 公會等級 n 需要的累計捐獻 = levelDonation × n^levelExponent */
    levelDonation: number;
    levelExponent: number;
    /** 每級公會等級,成員的金幣與經驗獎勵加成 */
    goldBonusPerLevel: number;
    expBonusPerLevel: number;
    messageMax: number;
    messageCooldownSeconds: number;
    minDonation: number;
  };
  daily: {
    /** 簽到金幣 = goldFights × 一場同等級出征的金幣 */
    goldFights: number;
    streakBonusPct: number;
    streakCap: number;
    /** 每連續簽到這麼多天,多給玉石 */
    jadeEvery: number;
    jadeAmount: number;
    /** 兩次簽到至少間隔(小時) */
    cooldownHours: number;
    /** 超過這麼久沒簽到,連續天數歸零(小時) */
    resetHours: number;
  };
  party: {
    maxRounds: number;
    /** 防守方有盾兵時,一次攻擊直接打向盾兵的機率 */
    tauntChance: number;
    /** 隊友生命比例低於這個值,軍醫才會治療 */
    healThreshold: number;
    /** 治療量 = healPerInt × 智慧 + healPct × 目標最大生命 */
    healPerInt: number;
    healPct: number;
    /** 軍師每 buffEvery 回合鼓舞一次,持續 buffRounds 回合,全隊傷害 +buffPct */
    buffEvery: number;
    buffRounds: number;
    buffPct: number;
    /** 首領「橫掃」:每 cleaveEvery 回合攻擊所有人,傷害乘上 cleaveFactor */
    cleaveEvery: number;
    cleaveFactor: number;
    /** 首領「狂暴」:生命低於 enrageBelow 時傷害 ×enrageMult */
    enrageBelow: number;
    enrageMult: number;
  };
  mercenary: {
    maxRoster: number;
    maxParty: number;
    minLevel: number;
    /** 部將的基礎能力 = 敵人曲線 × powerMult × 職位係數,再加上裝備 */
    powerMult: number;
    /** 招募費用 = hireFights × 一場同等級出征的金幣 */
    hireFights: number;
    /** 升 1 級的訓練費用 = trainFights × 一場同等級出征的金幣 */
    trainFights: number;
    /** 部將從隊伍副本獲得的經驗 = 玩家獲得的 × expShare */
    expShare: number;
    recruitRefreshMinutes: number;
    candidates: number;
    roles: Record<Role, { hp: number; dmg: number; armor: number; attrs: Partial<AttrRecord> }>;
  };
  dungeon: {
    /** 關隘敵人的等級 = clamp(玩家等級, 關隘最低等級, 最低等級 + levelSpan) */
    levelSpan: number;
    /** 每打一關,倒下的部將以這個比例的生命被救起 */
    reviveHpPct: number;
    /** 關隘敵人相對於同等級一般敵人的額外倍率(關隘是隊伍戰鬥,要打得比單挑難) */
    hpMult: number;
    dmgMult: number;
    /** 難度階級:通關上一階才能挑戰下一階。power 乘在關隘敵人的 power 上;reward 乘經驗與金幣;loot 乘玉石與材料;unique 乘神器機率 */
    tiers: Array<{ name: string; power: number; reward: number; loot: number; unique: number }>;
  };
  materials: {
    dropChance: number;
    bossDropChance: number;
    weights: Record<MaterialKind, number>;
  };
  crafting: {
    /** 拆解獲得的主要材料 = max(1, round(物品等級 × dismantlePerLevel × 稀有度倍率)) */
    dismantlePerLevel: number;
    essenceYield: Record<Rarity, number>;
    /** 鍛造配方的材料數量 = base × (1 + level × perLevel) */
    recipePerLevel: number;
    /** 鍛造金幣 = goldFights × 一場同等級出征的金幣 */
    goldFights: number;
    tiers: Record<'normal' | 'fine' | 'master', { rarityWeights: Record<Rarity, number>; essence: number; ironMult: number }>;
    refine: {
      max: number;
      dropPerLevel: number;
      minChance: number;
      /** 每級精煉提高的傷害與護甲(原始數值的百分比) */
      bonusPct: number;
      ironBase: number;
      ironPerRefine: number;
      goldFights: number;
    };
  };
  inventory: { pages: number; cols: number; rows: number };
  start: { gold: number; jade: number };
}
