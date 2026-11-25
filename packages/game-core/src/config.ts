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
  /** 行動力:出征、關隘、內政、謀略、參戰共用的一個資源池。關隘每打一關花 dungeonStageCost 點。 */
  points: { action: { max: number; regenMinutes: number }; dungeonStageCost: number };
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
    /** 奇策:持續時間、各種效果的百分比、價格倍率 */
    boon: { minutes: number; pct: Record<'exp' | 'gold' | 'drop', number>; priceMult: number };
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
  quests: { maxActive: number; storyMaxActive: number };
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
    /** 小隊等級 n 需要的累計捐獻 = levelDonation × n^levelExponent */
    levelDonation: number;
    levelExponent: number;
    /** 每級小隊等級,成員的金幣與經驗獎勵加成 */
    goldBonusPerLevel: number;
    expBonusPerLevel: number;
    messageMax: number;
    messageCooldownSeconds: number;
    minDonation: number;
  };
  /** 天下:勢力、內政、戰爭、謀略 */
  strategy: {
    joinMinLevel: number;
    /** 離開勢力後多少小時內不能再仕官(遊戲速度會縮短) */
    rejoinHours: number;
    ranks: Array<{ name: string; contribution: number }>;
    /** 一次指令提高的基礎值(再乘上屬性、官階與餘裕) */
    statGain: number;
    draftBase: number;
    draftGold: number;
    recruitTraining: number;
    contribution: Record<'agri' | 'commerce' | 'tech' | 'training' | 'defense' | 'draft', number>;
    donateGoldPerContribution: number;
    donateGoldPerLoyalty: number;
    minDonate: number;
    goldPerCommerce: number;
    foodPerAgri: number;
    foodPerTroop: number;
    starveRate: number;
    goldCap: number;
    foodCap: number;
    loyaltyBase: number;
    loyaltyDrift: number;
    decayPerHour: number;
    minTraining: number;
    minDefense: number;
    salaryBase: number;
    salaryHours: number;
    sizeEcon: Record<'capital' | 'large' | 'medium' | 'small', number>;
    troopCap: Record<'capital' | 'large' | 'medium' | 'small', number>;
    start: Record<'capital' | 'large' | 'medium' | 'small', { gold: number; food: number; troops: number; agri: number; commerce: number; tech: number; training: number; defense: number; loyalty: number }>;
    war: {
      /** 進軍後多少真實小時才開戰(遊戲速度會縮短) */
      durationHours: number;
      commitFrac: number;
      commitMin: number;
      defenderEdge: number;
      wallPerPoint: number;
      noise: number;
      lossBase: number;
      minWinnerLoss: number;
      catchUpPerCity: number;
      catchUpMax: number;
      bonusPerWin: number;
      bonusCap: number;
      maxFightsPerPlayer: number;
      fightPoints: number;
      /** 能發起進軍的最低官階索引 */
      declareRank: number;
      /** 同一勢力同時最多幾場進行中的戰爭 */
      perFactionActive: number;
      cooldownHours: number;
      minTroopsToAttack: number;
      /** 攻下城池後,城池數值剩下幾成;搶走多少成的金與糧 */
      captureKeep: number;
      lootFrac: number;
      /** 戰勝的一方,參戰者額外貢獻 */
      victoryContribution: number;
      /** 參戰贏一場得到的貢獻 */
      fightContribution: number;
      /** 小隊對手的強度係數 */
      squadPower: number;
    };
    intrigue: {
      points: number;
      goldBase: number;
      baseChance: number;
      perInt: number;
      cooldownMinutes: number;
      failHpPct: number;
      intelPoints: number;
      intelMinutes: number;
      rumor: [number, number];
      arson: [number, number];
      discord: [number, number];
      contribution: number;
    };
    poach: { goldPerLevel: number; baseChance: number; chaDiv: number; minChance: number; maxChance: number; points: number; failLossFrac: number; absentHours: number; gradeCost: Record<'C' | 'B' | 'A' | 'S', number> };
    /** NPC 勢力每輪宣戰的機率、城池每輪自然成長 */
    ai: { warChance: number; growthPerRound: number; maxActiveWars: number };
  };
  /** NPC(江湖客):讓單人也有人氣的模擬玩家 */
  npc: {
    /** 每隔幾分鐘(真實時間,除以遊戲速度)NPC 動一輪 */
    tickMinutes: number;
    /** 伺服器停機或沒人上線後,一次最多補幾輪 */
    maxCatchUp: number;
    /** 等級飽和成長的時間常數(遊戲小時) */
    growthHours: number;
    /** 同時最多幾件 NPC 的拍賣、幾筆 NPC 的市集上架 */
    maxAuctions: number;
    maxMarket: number;
    /** 每輪每個名額的行動機率 */
    listChance: number;
    bidChance: number;
    marketChance: number;
    chatChance: number;
    /** 玩家的拍賣上架至少過了幾分鐘,NPC 才會看一眼(避免瞬間被買走) */
    minAgeMinutes: number;
    /** NPC 願意出的最高價 = 店面價 × buyFraction */
    buyFraction: number;
    /** NPC 上架的起標價 = 店面價 × 這個區間;直購價 = 起標價 × buyoutMult */
    listMarkup: [number, number];
    buyoutMult: number;
    /** 材料公道單價,NPC 只收單價不高於 公道價 × buyMaterialMax 的玩家上架 */
    materialPrice: Record<'iron' | 'leather' | 'jade' | 'essence', number>;
    buyMaterialMax: number;
    /** 傳聞最多保留幾筆 */
    feedMax: number;
  };
  daily: {
    /** 簽到金幣 = goldFights × 一場同等級出征的金幣 */
    goldFights: number;
    streakBonusPct: number;
    streakCap: number;
    /** 每連續簽到這麼多天,多給玉石 */
    jadeEvery: number;
    jadeAmount: number;
    /** 每個遊戲日第一場勝利、第一道內政指令各給多少玉石(讓不打關隘的人也有玉石) */
    firstWinJade: number;
    firstGovJade: number;
    /** 兩次簽到至少間隔(小時) */
    cooldownHours: number;
    /** 超過這麼久沒簽到,連續天數歸零(小時) */
    resetHours: number;
  };
  /** 每週試煉:一週幾個遊戲日;首次通關的額外獎勵(玉石、名望依第幾座關隘遞增;金幣是幾場出征) */
  trial: { weekDays: number; jadeBase: number; jadePerDungeon: number; fameBase: number; famePerDungeon: number; goldFights: number };
  /** 評定:每隔幾個遊戲日領一件差事,期末考核 */
  council: {
    /** 一期幾個遊戲日 */
    periodDays: number;
    /** 一次拿出幾件差事;器重到 favor.extraAt 之後多一件 */
    proposals: number;
    /** 「照常領命、甲等」的基準賞賜:戰功、名望、金幣(幾場出征);沒仕官的人名望乘上 wandererFameMult */
    reward: { merit: number; fame: number; goldFights: number; wandererFameMult: number };
    /** 各等第的完成比例門檻與賞賜倍率(不到丙等就是丁等,沒有賞賜) */
    grades: { a: { min: number; mult: number }; b: { min: number; mult: number }; c: { min: number; mult: number } };
    /** 超額:完成比例到 at 倍,賞賜再乘 mult */
    over: { at: number; mult: number };
    /** 大功:完成比例到 at 倍,賞賜改乘 mult(取代超額的倍率) */
    great: { at: number; mult: number };
    /** 領命方式:份量倍率、賞賜倍率、甲等有沒有屬性歷練 */
    pledges: Record<'safe' | 'normal' | 'vow', { target: number; reward: number; growth: boolean }>;
    /** 軍令狀沒到乙等:扣的戰功與器重 */
    vowFail: { merit: number; favor: number };
    /** 器重:上限、各等第的增減、幾點可以重議、幾點多一件差事、每點的賞賜加成、換主公時留下的比例 */
    favor: { max: number; a: number; b: number; c: number; d: number; vowA: number; rerollAt: number; extraAt: number; rewardPerPoint: number; changeKeep: number };
    /** 每項屬性靠歷練最多加幾點 */
    growthCap: number;
  };
  /** 志向:改志的冷卻(遊戲日)、各階的獎勵(金幣是幾場出征)、每達成一階本行評定差事多多少賞賜 */
  ambition: { switchDays: number; stage: { goldFights: number[]; jade: number[]; fame: number[] }; councilBonusPerStage: number };
  /** 助陣:請知交的名將陪闖一趟關隘 */
  assist: {
    /** 需要的交情階級 */
    tier: number;
    /** 同一位名將幫完一趟後,隔幾個遊戲日才能再請 */
    cooldownDays: number;
    /** 名將沒有玩家給的裝備,用這組係數代替 */
    gear: { hp: number; dmg: number; armor: number };
  };
  /** 勢力戰:小隊之間的隊伍戰 */
  guildWar: {
    teamMax: number;
    cooldownHours: number;
    shieldHours: number;
    /** 勝方真人出戰者的獎勵 = goldFights × 一場同等級出征的金幣 */
    goldFights: number;
    fame: number;
    /** 勝方真人出戰者替自己勢力累積的戰功 */
    contribution: number;
    /** 同一組對手在這段時間內只有第一場有獎勵 */
    rewardCooldownHours: number;
    /** 同一個人在 rewardCooldownHours 內最多領幾次勢力戰獎勵(擋「開很多小隊輪流送勝場」) */
    rewardsPerPerson: number;
    /** NPC 小隊替身的「裝備」係數(部將公式沒有裝備) */
    npcGear: { hp: number; dmg: number; armor: number };
  };
  /** 兵法:職業、技能與戰術 */
  skills: {
    /** 戰鬥氣力上限 = (base + perLevel × 等級 + perInt × 智慧) × 職業係數 */
    sp: { base: number; perLevel: number; perInt: number };
    /** 技能點:從 startLevel 級起,每級 perLevel 點 */
    points: { startLevel: number; perLevel: number };
    respecGoldPerLevel: number;
    /** 選擇本職的等級、轉職的等級(進階職業各自有需求,見 game-data) */
    chooseLevel: number;
    /** 部將依職位的氣力係數 */
    roleCoe: Record<'tank' | 'dps' | 'healer' | 'support', number>;
    /** 部將每隔多少等級自動學會一招(依職位的技能順序) */
    mercUnlockEvery: number;
    /** 法術吃到多少護甲減傷(1 = 和物理一樣,0.5 = 只算一半)。法術不會落空、不能格擋,所以這個值決定法術對高護甲目標有多痛 */
    magicArmor: number;
  };
  party: {
    maxRounds: number;
    /** 每次行動後回復的氣力比例(最大氣力) */
    spRegen: number;
    /** 防守方有盾兵時,一次攻擊直接打向盾兵的機率 */
    tauntChance: number;
    /** 隊友生命比例低於這個值,軍醫才會治療 */
    healThreshold: number;
    /** 治療量 = healPerInt × 智慧 + healPct × 目標最大生命 */
    healPerInt: number;
    healPct: number;
    /** 軍師每 buffEvery 回合鼓舞一次,持續 buffRounds 回合,全隊傷害 +buffPct */
    /** 先攻的隨機量:先攻值 = 敏捷 ×(1 ± 這個比例)。0 = 敏捷高的一定先動 */
    initiativeJitter: number;
    /** 同一種屬性的增益(減益)是否相乘疊加。false = 只取最強的一個 */
    stackBuffs: boolean;
    /** 同一回合內,同一個人第二次以後被技能治療的效果倍率(1 = 不打折) */
    healRepeat: number;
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
  /** 日曆:起始年與「現實幾小時 = 遊戲一天」(再除以 gameSpeed)。決定歷史大事多久發生一次。 */
  calendar: { startYear: number; realHoursPerGameDay: number };
  /** 城中行程:武將在城裡安排的事 */
  city: {
    durationsHours: number[];
    /** 閉關:每遊戲小時獲得「本級升級所需經驗」的比例 */
    drillExpPct: number;
    /** 靜養:每遊戲小時回復最大生命的比例 */
    restHealPct: number;
    tradeBase: number;
    tradePerLevel: number;
    tradePerCha: number;
    patrolContribution: number;
    patrolDefense: number;
    patrolLoyalty: number;
    gossipMinHours: number;
    /** 打聽到的情報有效時間(分鐘,遊戲速度會縮短) */
    gossipIntelMinutes: number;
    /** NPC 每隔幾遊戲小時換一座城 */
    npcStayHours: number;
    /** 同城名冊最多列出幾位真人 */
    rosterMax: number;
    chatMax: number;
    chatCooldownSeconds: number;
    chatKeep: number;
    chatShow: number;
    /** 結伴:伴侶在同一座城時,行程獎勵加成 */
    companionBonus: number;
    inviteMinutes: number;
    /** 切磋:同一對手冷卻(分鐘)、每日上限、經驗比例與敗者係數、NPC 對手的縮放範圍 */
    sparCooldownMinutes: number;
    sparDailyMax: number;
    sparExpPct: number;
    sparLossFactor: number;
    sparNpcMin: number;
    sparNpcMax: number;
    /** 定居:改家鄉要花的金幣(每級)、冷卻(遊戲小時)、在家靜養的加成 */
    homeGoldPerLevel: number;
    homeCooldownHours: number;
    homeRestBonus: number;
    /** 行程日誌最多回傳幾筆 */
    logShow: number;
  };
  /** 戰功與官階特權:戰鬥勝利替所屬勢力累積戰功(= 官階的貢獻值),官階帶來實際好處 */
  merit: {
    expeditionWin: number;
    arenaWin: number;
    dungeonStageWin: number;
    dungeonClear: number;
    bossKill: number;
    /** 完成一個劇情任務(含分支與任務鏈) */
    storyQuest: number;
    /** 時代的主角勢力,期間內所有戰功(戰鬥、劇情任務、勢力戰)乘上這個倍率 */
    eraFactionMult: number;
    /** 每 2 個官階多幾個部將名額 */
    rosterPerTwoRanks: number;
    /** 在自己勢力的城池,商店、醫館、客棧每個官階折扣幾成,上限 */
    discountPerRank: number;
    discountCap: number;
  };
  /** 人物主動來往:來信、登門、求助 */
  approaches: {
    /** 每個遊戲日擲一次:基本機率、每多認識一位(相識以上、還在場)加多少、有義兄弟或宿敵各加多少、上限 */
    chanceBase: number;
    chancePerKnown: number;
    chanceSworn: number;
    chanceRival: number;
    chanceMax: number;
    /** 同時最多幾件還沒了結(等你回應的加上進行中的) */
    maxOpen: number;
    /** 同一位人物隔幾個遊戲日才會再來 */
    figureCooldownDays: number;
    /** 等你回應的期限(遊戲日),依種類 */
    openDays: { letter: number; call: number; plea: number };
    /** 挑人的權重:依交情階級 0–3;義兄弟乘上倍率;宿敵固定 */
    weightTier: [number, number, number, number];
    weightSwornMult: number;
    weightRival: number;
    /** 往來紀錄顯示最近幾筆 */
    show: number;
    /**
     * 往事:人物來找你時會提起的事。
     * recallDays 上一次來往幾個遊戲日內還會被提起;favoredAt 當場了結時交情加到多少算「待他很厚」;
     * giftDays 送禮幾日內會被提起;absentDays 相熟以上、幾日沒登門算久未見面;
     * regularVisits 拜訪幾次算常客;oldDays 相識幾日算舊識。
     */
    memory: { recallDays: number; favoredAt: number; giftDays: number; absentDays: number; regularVisits: number; oldDays: number };
  };
  /** 人物事件:拜訪、結義、宿敵 */
  relations: {
    visit: {
      /** 拜訪一次花多少行動力(義兄弟免費) */
      ap: number;
      /** 一個遊戲日最多拜訪幾位(同一位一天一次) */
      perDay: number;
      /** 三種方式各增加多少交情(不受交情的每日上限限制) */
      chat: number;
      learn: number;
      gift: number;
      /** 贈禮的花費:幾場同等級出征的金幣 */
      giftGoldFights: number;
      /** 請益的經驗:升級所需經驗的比例;每一階交情再多 learnTierBonus */
      learnExpPct: number;
      learnTierBonus: number;
      /** 請益時領悟(屬性歷練 +1)的機率,依交情階級 0–3 */
      insight: [number, number, number, number];
      /** 敘談時聽到風聲(下一件歷史大事)的機率,相識以上才有 */
      rumor: number;
    };
    sworn: {
      /** 最多結義幾位 */
      max: number;
      /** 交情至少要多少 */
      minPoints: number;
      /** 祭禮的花費:幾場同等級出征的金幣 */
      goldFights: number;
      /** 結義時得到的屬性歷練(他的定位對應的屬性) */
      growth: number;
      /** 義兄弟助陣之後隔幾天可以再請(一般是 assist.cooldownDays) */
      assistCooldownDays: number;
      /** 義兄弟離世時的遺贈:名望與金幣(幾場出征) */
      mournFame: number;
      mournGoldFights: number;
    };
    rival: {
      /** 對決贏幾場算了結 */
      winsNeeded: number;
      /** 對決一次花多少行動力 */
      ap: number;
      /** 鬥志:每敗一場,之後對決自己的生命與傷害多這麼多(累積到恩怨結束);上限 resolveMax */
      resolvePerLoss: number;
      resolveMax: number;
      /** 對決的經驗是一般切磋的幾倍 */
      expMult: number;
      /** 了結宿怨的獎勵 */
      settle: { fame: number; jade: number; bond: number; growth: number };
      /** 認輸賠的名望:比例與下限 */
      abandonFamePct: number;
      abandonFameMin: number;
      /** 了結或認輸之後,隔幾個遊戲日才能再立宿敵 */
      cooldownDays: number;
    };
  };
  /** 交情:玩家與歷史人物的關係(三國人生第一期) */
  bonds: {
    /** 相識、相熟、知交的交情門檻 */
    tiers: [number, number, number];
    max: number;
    /** 同一位人物每 24 遊戲小時最多增加多少(劇情任務不受限) */
    dailyCap: number;
    spar: number;
    sparWin: number;
    story: number;
    /** 在他所在的城領取行程獎勵:每遊戲小時 */
    activityPerHour: number;
    encounter: number;
    /** 和他同勢力時的倍率 */
    sameFactionMult: number;
    /** 請教:相識以上,在他所在的城閉關練武、或和他切磋,經驗加成 */
    consultExpBonus: number;
    /** 品級 A、S 的人物要有這麼多名望才開始累積交情 */
    fameGate: { A: number; S: number };
    /** 第一位和某人物成為知交的玩家記入年表 */
    chronicleTier: number;
  };
  /** 見聞:行程、切磋、抵達時有機率遇到的小事 */
  encounters: {
    activityPerHour: number;
    activityMax: number;
    arrive: number;
    spar: number;
    /** 每 24 遊戲小時最多幾件 */
    dailyMax: number;
    /** 城內頁顯示最近幾件 */
    show: number;
  };
  /** 年表:玩家做過的事 */
  chronicle: { cityShow: number; pageSize: number; fameFirstFrom: number };
  /** 招牌特技與拜師 */
  traits: {
    /** 每個特技槽開放的等級 */
    slotLevels: number[];
    /** 拜師需要的交情階級(2 = 相熟) */
    learnTier: number;
    /** 「開場」效果持續的回合數 */
    openRounds: number;
    /** 「背水」效果:自己生命低於這個比例時生效 */
    lowHpBelow: number;
    /** 「追擊」效果:敵人生命低於這個比例時生效 */
    executeBelow: number;
  };
  /** 拔擢:發現可造之材、請名師培養成部將 */
  prospects: {
    /** 發現的機率:打贏首領、通關關隘、參戰獲勝 */
    /** 發現可造之材的機率:擊敗首領、通關關隘、參戰獲勝、遇到一件見聞 */
    find: { boss: number; dungeon: number; war: number; encounter: number };
    /** 同時最多保留幾名(含培養中的) */
    maxHeld: number;
    /** 同時最多培養幾名 */
    maxTraining: number;
    /** 培養要幾個遊戲小時 */
    trainHours: number;
    /** 請名將當名師需要的交情階級(2 = 相熟) */
    mentorTier: number;
    /** 同一位名師帶完一名門生後,要隔幾個遊戲日(24 遊戲小時)才能再帶 */
    mentorCooldownDays: number;
    /** 出師時的等級比玩家低幾級 */
    levelGap: number;
    /** 資質權重 [庸才, 良才, 英才, 奇才] */
    grades: { self: number[]; low: number[]; high: number[] };
    /** 師承:學到名師招牌特技的機率 */
    inherit: { teachable: number; signature: number; closeMult: number };
  };
  /** 同門連鎖(隊伍戰鬥)。power 設為 0 就整個關閉 */
  chain: { chance: number; closeChance: number; power: number };
  /** 醫館與客棧:花金幣補血 */
  care: {
    /** 醫館:治療到「最大生命的幾成」可選的檔位 */
    clinicSteps: number[];
    /** 醫館:補滿整條生命要花幾場同等級出征的金幣(依實際補的比例計價,至少 1 金幣) */
    clinicGoldFights: number;
    /** 醫館治療關隘中的部將:每名部將補滿生命要花幾場同等級出征的金幣 */
    partyGoldFights: number;
    /** 客棧:住一晚的金幣(以同等級出征場數計)、回復最大生命的比例、補回的出征點數、冷卻(分鐘,遊戲速度會縮短) */
    innGoldFights: number;
    innHealPct: number;
    innApRestore: number;
    innCooldownMinutes: number;
  };
  inventory: { pages: number; cols: number; rows: number };
  start: { gold: number; jade: number };
}
