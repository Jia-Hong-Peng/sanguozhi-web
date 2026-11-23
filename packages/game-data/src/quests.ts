import type { Rarity, Slot } from '@sgz/core';

export type QuestType =
  | 'kill' // 擊敗指定敵人(target = 敵人 id;'any' = 任何敵人)
  | 'win' // 贏得戰鬥(出征與擂台都算)
  | 'expedition' // 完成出征(勝敗都算)
  | 'item' // 取得掉落物品
  | 'level' // 到達等級
  | 'arena' // 擊敗擂台對手
  | 'boss' // 擊敗首領
  | 'dungeon' // 通關關隘(target = 關隘 id;'any' = 任何關隘)
  | 'craft' // 鍛造裝備
  | 'war' // 參加戰場
  | 'gov' // 下內政指令
  | 'intrigue' // 施展謀略
  | 'spar' // 切磋(target = 人物 id;'any' = 任何對手)
  | 'reach'; // 抵達城池(target = 城池 id)

export interface QuestReward {
  gold: number;
  exp: number;
  jade?: number;
  /** 保證給一件裝備;物品等級為領獎當下的玩家等級 */
  item?: { rarity: Rarity; slot?: Slot };
}

export interface QuestDef {
  id: string;
  title: string;
  description: string;
  type: QuestType;
  target: string;
  amount: number;
  levelReq: number;
  rewards: QuestReward;
  /** 領獎後多久可以再接(分鐘,受遊戲速度影響)。沒有就是只能做一次。 */
  repeatMinutes?: number;
}

/** 酒館的任務布告欄。同時最多進行 2 個。 */
export const quests: QuestDef[] = [
  { id: 'q_rats', title: '糧倉除害', description: '新野的糧倉鬧鼠患,替掌櫃的清掉 6 隻野鼠。', type: 'kill', target: 'rat', amount: 6, levelReq: 1, rewards: { gold: 60, exp: 20 } },
  { id: 'q_first_wins', title: '初試身手', description: '出征贏得 5 場戰鬥,證明你不是只會吹牛。', type: 'win', target: '', amount: 5, levelReq: 1, rewards: { gold: 50, exp: 15, item: { rarity: 'common', slot: 'weapon' } } },
  { id: 'q_boars', title: '野豬之患', description: '野豬毀了城外的田,幫農夫們趕走 5 頭野豬。', type: 'kill', target: 'boar', amount: 5, levelReq: 3, rewards: { gold: 120, exp: 50 } },
  { id: 'q_level5', title: '磨練', description: '練到 5 級再來找我。', type: 'level', target: '', amount: 5, levelReq: 1, rewards: { gold: 100, exp: 0, item: { rarity: 'uncommon', slot: 'chest' } } },
  { id: 'q_wolves', title: '狼群', description: '山狼夜裡叼走了牲口,獵殺 6 頭山狼。', type: 'kill', target: 'wolf', amount: 6, levelReq: 5, rewards: { gold: 220, exp: 110 } },
  { id: 'q_arena3', title: '擂台新秀', description: '到比武擂台擊敗 3 名對手,讓大家認識你。', type: 'arena', target: '', amount: 3, levelReq: 5, rewards: { gold: 250, exp: 120, jade: 1 } },
  { id: 'q_find_gear', title: '尋寶', description: '出征時搜到 3 件裝備(掉落物品)。', type: 'item', target: '', amount: 3, levelReq: 3, rewards: { gold: 150, exp: 60 } },
  { id: 'q_bandits', title: '清剿山賊', description: '官府懸賞:擊敗 8 名山賊小卒。', type: 'kill', target: 'bandit', amount: 8, levelReq: 7, rewards: { gold: 420, exp: 260 } },
  { id: 'q_tiger', title: '除虎', description: '荊州山道上有猛虎傷人,獵殺 3 頭猛虎。', type: 'kill', target: 'tiger', amount: 3, levelReq: 8, rewards: { gold: 480, exp: 300, item: { rarity: 'uncommon' } } },
  { id: 'q_chief', title: '擒賊先擒王', description: '擊敗盤踞荊州山道的山賊頭目。', type: 'boss', target: 'bandit_chief', amount: 1, levelReq: 10, rewards: { gold: 900, exp: 600, jade: 2, item: { rarity: 'rare', slot: 'weapon' } } },
  { id: 'q_level10', title: '嶄露頭角', description: '練到 10 級。', type: 'level', target: '', amount: 10, levelReq: 5, rewards: { gold: 300, exp: 0, item: { rarity: 'rare', slot: 'helmet' } } },
  { id: 'q_turban', title: '黃巾餘孽', description: '宛城的黃巾殘黨又在聚眾,擊敗 8 名黃巾兵。', type: 'kill', target: 'turban', amount: 8, levelReq: 11, rewards: { gold: 800, exp: 700 } },
  { id: 'q_win25', title: '身經百戰', description: '累計贏得 25 場戰鬥。', type: 'win', target: '', amount: 25, levelReq: 8, rewards: { gold: 700, exp: 500, jade: 1 } },
  { id: 'q_expedition15', title: '勤於出征', description: '完成 15 次出征。', type: 'expedition', target: '', amount: 15, levelReq: 5, rewards: { gold: 400, exp: 250 }, repeatMinutes: 720 },
  { id: 'q_turban_chief', title: '黃巾渠帥', description: '潁川道上的黃巾渠帥懸賞千金,取他首級。', type: 'boss', target: 'turban_chief', amount: 1, levelReq: 17, rewards: { gold: 2500, exp: 2200, jade: 3, item: { rarity: 'epic' } } },
  { id: 'q_arena10', title: '擂台常勝', description: '在比武擂台贏得 10 場。', type: 'arena', target: '', amount: 10, levelReq: 10, rewards: { gold: 1000, exp: 800, jade: 2 }, repeatMinutes: 1440 },
  { id: 'q_level20', title: '名動一方', description: '練到 20 級。', type: 'level', target: '', amount: 20, levelReq: 10, rewards: { gold: 1500, exp: 0, item: { rarity: 'epic', slot: 'chest' } } },
  { id: 'q_forge_first', title: '鐵匠學徒', description: '拆解不要的裝備,用材料鍛造 1 件新裝備。', type: 'craft', target: '', amount: 1, levelReq: 8, rewards: { gold: 300, exp: 200, item: { rarity: 'uncommon' } } },
  { id: 'q_cao_tomb', title: '疑塚探秘', description: '組好隊伍,通關曹操疑塚。', type: 'dungeon', target: 'cao_tomb', amount: 1, levelReq: 10, rewards: { gold: 1200, exp: 900, jade: 2, item: { rarity: 'rare' } } },
  { id: 'q_tomb_lord', title: '擊敗塚主', description: '在曹操疑塚的墓室裡擊敗塚主。', type: 'boss', target: 'cao_tomb:boss', amount: 1, levelReq: 10, rewards: { gold: 800, exp: 600, jade: 1 } },
  { id: 'q_altar', title: '搗毀祕壇', description: '通關黃巾祕壇。', type: 'dungeon', target: 'turban_altar', amount: 1, levelReq: 16, rewards: { gold: 3000, exp: 2400, jade: 3, item: { rarity: 'epic' } } },
  { id: 'q_any_kills', title: '日行一善', description: '擊敗任意 10 名敵人。', type: 'kill', target: 'any', amount: 10, levelReq: 1, rewards: { gold: 150, exp: 80 }, repeatMinutes: 360 },
];

export const questById = new Map(quests.map((q) => [q.id, q]));
