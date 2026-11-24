import type { MaterialKind, SeasonalEvent } from '@sgz/core';

// ------------------------------------------------------------------ 成就

export type AchievementMetric =
  | 'wins' // 贏得戰鬥(累計)
  | 'kills' // 擊敗敵人(累計)
  | 'bosses' // 擊敗首領(累計)
  | 'level' // 等級
  | 'dungeons' // 通關關隘(累計)
  | 'crafts' // 鍛造裝備(累計)
  | 'refine' // 精煉到的最高等級
  | 'unique' // 取得神器(累計)
  | 'mercs' // 招募部將(累計)
  | 'auction_sold' // 拍賣成交(累計)
  | 'fame' // 名望
  | 'arena' // 擂台最佳名次(進度 = 22 − 名次,名次越前進度越高)
  | 'guild' // 加入小隊
  | 'login' // 最長連續簽到天數
  | 'traits' // 學會的招牌特技數
  | 'pupils' // 有名師的門生數
  | 'close_bonds' // 結為知交的歷史人物數
  | 'assists' // 請過助陣的名將數(不同人)
  | 'dungeon_kinds'; // 通關過幾座不同的關隘

export interface AchievementDef {
  id: string;
  name: string;
  description: string;
  category: '戰鬥' | '成長' | '收藏' | '交易' | '社群';
  metric: AchievementMetric;
  target: number;
  reward: { jade: number; gold: number };
}

const a = (
  id: string,
  category: AchievementDef['category'],
  name: string,
  description: string,
  metric: AchievementMetric,
  target: number,
  jade: number,
  gold = 0,
): AchievementDef => ({ id, category, name, description, metric, target, reward: { jade, gold } });

export const achievements: AchievementDef[] = [
  a('win_10', '戰鬥', '初出茅廬', '贏得 10 場戰鬥', 'wins', 10, 1, 200),
  a('win_100', '戰鬥', '身經百戰', '贏得 100 場戰鬥', 'wins', 100, 3, 2000),
  a('win_1000', '戰鬥', '萬人敵', '贏得 1,000 場戰鬥', 'wins', 1000, 10, 20000),
  a('kill_50', '戰鬥', '除暴安良', '擊敗 50 名敵人', 'kills', 50, 1, 500),
  a('kill_500', '戰鬥', '橫掃荒野', '擊敗 500 名敵人', 'kills', 500, 4, 5000),
  a('boss_1', '戰鬥', '斬將', '擊敗 1 名首領', 'bosses', 1, 2, 500),
  a('boss_10', '戰鬥', '屠龍者', '擊敗 10 名首領', 'bosses', 10, 5, 5000),
  a('boss_50', '戰鬥', '首領剋星', '擊敗 50 名首領', 'bosses', 50, 12, 30000),
  a('arena_10', '戰鬥', '擂台新銳', '在比武擂台排進前 10 名', 'arena', 12, 3, 3000),
  a('arena_1', '戰鬥', '天下第一', '在比武擂台奪得第 1 名', 'arena', 21, 10, 30000),
  a('lv_10', '成長', '嶄露頭角', '到達 10 級', 'level', 10, 1, 500),
  a('lv_20', '成長', '名動一方', '到達 20 級', 'level', 20, 3, 3000),
  a('lv_30', '成長', '一代名將', '到達 30 級', 'level', 30, 6, 12000),
  a('lv_40', '成長', '威震天下', '到達 40 級', 'level', 40, 10, 40000),
  a('fame_500', '成長', '郡中名士', '名望達到 500', 'fame', 500, 2, 2000),
  a('fame_4000', '成長', '海內名士', '名望達到 4,000', 'fame', 4000, 8, 20000),
  a('dungeon_1', '戰鬥', '探幽', '通關 1 次關隘', 'dungeons', 1, 2, 1000),
  a('dungeon_20', '戰鬥', '關隘常客', '通關 20 次關隘', 'dungeons', 20, 8, 15000),
  a('dungeon_all', '戰鬥', '踏遍雄關', '五座關隘都通關過', 'dungeon_kinds', 5, 10, 30000),
  a('assist_1', '戰鬥', '並肩作戰', '請 1 位名將助陣闖關隘', 'assists', 1, 2, 2000),
  a('assist_5', '戰鬥', '群英相助', '請過 5 位不同的名將助陣', 'assists', 5, 8, 20000),
  a('trait_1', '成長', '登堂入室', '拜師學會 1 個招牌特技', 'traits', 1, 2, 2000),
  a('trait_4', '成長', '博採眾長', '拜師學會 4 個招牌特技', 'traits', 4, 6, 15000),
  a('pupil_1', '成長', '桃李初成', '請名師帶出 1 名門生', 'pupils', 1, 3, 3000),
  a('pupil_4', '成長', '門生滿堂', '請名師帶出 4 名門生', 'pupils', 4, 8, 20000),
  a('close_1', '社群', '莫逆之交', '和 1 位歷史人物結為知交', 'close_bonds', 1, 3, 3000),
  a('close_5', '社群', '交遊天下', '和 5 位歷史人物結為知交', 'close_bonds', 5, 10, 30000),
  a('craft_1', '收藏', '鐵匠學徒', '鍛造 1 件裝備', 'crafts', 1, 1, 300),
  a('craft_30', '收藏', '鑄劍名匠', '鍛造 30 件裝備', 'crafts', 30, 5, 8000),
  a('refine_5', '收藏', '精益求精', '把一件裝備精煉到 +5', 'refine', 5, 2, 2000),
  a('refine_10', '收藏', '登峰造極', '把一件裝備精煉到 +10', 'refine', 10, 8, 20000),
  a('unique_1', '收藏', '名器入手', '取得 1 件神器', 'unique', 1, 6, 10000),
  a('merc_1', '社群', '招兵買馬', '招募第 1 名部將', 'mercs', 1, 1, 300),
  a('merc_8', '社群', '帳下濟濟', '招募 8 名部將', 'mercs', 8, 4, 6000),
  a('auction_1', '交易', '初試牛刀', '在拍賣行賣出 1 件物品', 'auction_sold', 1, 1, 500),
  a('auction_20', '交易', '奇貨可居', '在拍賣行賣出 20 件物品', 'auction_sold', 20, 5, 10000),
  a('guild_1', '社群', '歸屬', '加入一個小隊', 'guild', 1, 1, 500),
  a('login_7', '社群', '七日不輟', '連續簽到 7 天', 'login', 7, 3, 2000),
];

export const achievementById = new Map(achievements.map((x) => [x.id, x]));

// ------------------------------------------------------------------ 季節活動

/**
 * 遊戲曆的月份活動。現實 1 小時 = 遊戲 1 日,所以一個月約 30 個現實小時。
 * 倍率只加在出征、擂台、關隘的獎勵上,不影響價格與掉落品質。
 */
export const seasonalEvents: SeasonalEvent[] = [
  { id: 'new_year', name: '新春慶典', description: '正月佳節,街上張燈結綵,各地賞金加倍發放。', months: [1], goldMult: 1.25, expMult: 1, dropMult: 1 },
  { id: 'spring_drill', name: '春季演武', description: '春暖花開,各營操練正酣,歷練所得更豐。', months: [3, 4], goldMult: 1, expMult: 1.2, dropMult: 1 },
  { id: 'summer_hunt', name: '夏季圍獵', description: '山林茂密,獵物肥美,出征更容易收穫裝備。', months: [6, 7], goldMult: 1, expMult: 1, dropMult: 1.25 },
  { id: 'autumn_harvest', name: '秋收', description: '五穀豐登,市集興旺,戰利品換得更多金幣。', months: [9, 10], goldMult: 1.2, expMult: 1, dropMult: 1 },
  { id: 'winter_review', name: '冬閱兵', description: '年終校閱,練兵不輟,歷練與賞金都略有加成。', months: [12], goldMult: 1.1, expMult: 1.15, dropMult: 1 },
];

// ------------------------------------------------------------------ 玉石商人

export type JadeSku =
  | { id: string; name: string; description: string; cost: number; kind: 'materials'; give: Partial<Record<MaterialKind, number>> }
  | { id: string; name: string; description: string; cost: number; kind: 'consumable'; consumable: string; count: number }
  | { id: string; name: string; description: string; cost: number; kind: 'roster'; max: number }
  | { id: string; name: string; description: string; cost: number; kind: 'rename' }
  /** 清掉名將助陣與名師帶門生的冷卻(沒有人在冷卻時不能買) */
  | { id: string; name: string; description: string; cost: number; kind: 'cooldown' };

/** 玉石只能從任務、關隘、成就與簽到取得,不能花錢買。商人賣的都是方便,不是戰力。 */
export const jadeShop: JadeSku[] = [
  { id: 'essence_pack', name: '精華包', description: '精華 ×5,鍛造精鍛與神鍛用。', cost: 4, kind: 'materials', give: { essence: 5 } },
  { id: 'material_pack', name: '材料包', description: '鐵礦 ×20、皮革 ×20、玉屑 ×10。', cost: 3, kind: 'materials', give: { iron: 20, leather: 20, jade: 10 } },
  { id: 'heal_pack', name: '大型金創藥 ×5', description: '五瓶一服回滿的金創藥。', cost: 3, kind: 'consumable', consumable: 'heal_large', count: 5 },
  { id: 'essence_crate', name: '精華箱', description: '精華 ×25,一次備足神鍛與神兵譜要用的量。', cost: 18, kind: 'materials', give: { essence: 25 } },
  { id: 'boon_exp_pack', name: '兵書摘要 ×3', description: '三份兵書摘要:用了之後一小時內經驗 +10%。', cost: 5, kind: 'consumable', consumable: 'boon_exp', count: 3 },
  { id: 'boon_gold_pack', name: '行商路引 ×3', description: '三份行商路引:用了之後一小時內金幣 +10%。', cost: 5, kind: 'consumable', consumable: 'boon_gold', count: 3 },
  { id: 'boon_drop_pack', name: '尋寶圖 ×3', description: '三份尋寶圖:用了之後一小時內掉寶 +15%。', cost: 6, kind: 'consumable', consumable: 'boon_drop', count: 3 },
  { id: 'invitation', name: '催請帖', description: '備一份厚禮,讓幫過你的名將與名師立刻再有空(清掉助陣與帶門生的冷卻)。', cost: 10, kind: 'cooldown' },
  { id: 'roster_slot', name: '擴編名冊', description: '部將名冊上限 +1(最多 +4)。', cost: 15, kind: 'roster', max: 4 },
  { id: 'rename', name: '改名帖', description: '改一次武將名稱。', cost: 20, kind: 'rename' },
];

export const jadeSkuById = new Map(jadeShop.map((s) => [s.id, s]));
