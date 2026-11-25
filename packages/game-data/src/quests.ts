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
