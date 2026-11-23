import type { BalanceConfig } from './config';
import { createRng } from './rng';
import type { Combatant } from './types';
import { expToNext } from './progression';

/** 武將在城裡可以安排的行程。 */
export const ACTIVITIES = ['drill', 'rest', 'trade', 'patrol', 'gossip'] as const;
export type Activity = (typeof ACTIVITIES)[number];

export const ACTIVITY_NAMES: Record<Activity, string> = {
  drill: '閉關練武',
  rest: '靜養',
  trade: '市井經商',
  patrol: '巡視城防',
  gossip: '打聽消息',
};

export const ACTIVITY_HINTS: Record<Activity, string> = {
  drill: '關起門來練功,時間到得到一些經驗。',
  rest: '安心養傷,時間到恢復一部分生命。',
  trade: '到市集走動做點小買賣,賺些金幣(魅力越高賺越多)。',
  patrol: '仕官者專用:在自己勢力的城池巡視,加固城防、安定民心,並累積功勳。',
  gossip: '到酒肆茶棚打聽,時間到取得相鄰城池的情報(至少 2 小時)。',
};

/** 進行中的行程在動態裡的說法(別人看到的)。 */
export const ACTIVITY_DOING: Record<Activity, string> = {
  drill: '正在閉關練武',
  rest: '正在靜養',
  trade: '正在市集做買賣',
  patrol: '正在巡視城防',
  gossip: '正在酒肆打聽消息',
};

export interface ActivityReward {
  exp: number;
  gold: number;
  /** 生命回復量 */
  heal: number;
  contribution: number;
  defense: number;
  loyalty: number;
  intel: boolean;
}

/** 行程完成時的獎勵。hours 是「遊戲小時」。 */
export function activityReward(kind: Activity, hours: number, level: number, cha: number, maxHp: number, cfg: BalanceConfig): ActivityReward {
  const C = cfg.city;
  const none: ActivityReward = { exp: 0, gold: 0, heal: 0, contribution: 0, defense: 0, loyalty: 0, intel: false };
  switch (kind) {
    case 'drill':
      return { ...none, exp: Math.max(1, Math.round(expToNext(level, cfg) * C.drillExpPct * hours)) };
    case 'rest':
      return { ...none, heal: Math.round(maxHp * C.restHealPct * hours) };
    case 'trade':
      return { ...none, gold: Math.round((C.tradeBase + C.tradePerLevel * level) * (1 + cha * C.tradePerCha) * hours) };
    case 'patrol':
      return { ...none, contribution: Math.round(C.patrolContribution * hours * 10) / 10, defense: C.patrolDefense * hours, loyalty: C.patrolLoyalty * hours };
    case 'gossip':
      return { ...none, intel: hours >= C.gossipMinHours };
  }
}

/** 遊戲小時換成真實毫秒(遊戲速度會縮短)。 */
export function activityMs(hours: number, cfg: BalanceConfig): number {
  return Math.round((hours * 3_600_000) / Math.max(0.0001, cfg.gameSpeed));
}

export function hashName(name: string): number {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * NPC(江湖客)此刻在哪座城、在做什麼。不寫資料庫:由名字與時間決定,
 * 每個 stayHours 遊戲小時換一個地方,所以每座城每隔一陣子都會有不同的人經過。
 */
export function npcSpot(name: string, worldHours: number, cityIds: string[], cfg: BalanceConfig): { cityId: string; activity: Activity } {
  const slot = Math.floor(worldHours / cfg.city.npcStayHours);
  const rng = createRng((hashName(name) ^ Math.imul(slot + 1, 0x9e3779b1)) >>> 0);
  return {
    cityId: cityIds[rng.int(0, cityIds.length - 1)]!,
    activity: (['drill', 'rest', 'trade', 'gossip'] as const)[rng.int(0, 3)]!,
  };
}

/** NPC 此刻說的話:由名字與時間決定,所以同一段時間裡每個人看到的一樣。 */
export function npcSays(name: string, worldHours: number, lines: string[], cfg: BalanceConfig): string {
  if (lines.length === 0) return '';
  const slot = Math.floor(worldHours / Math.max(1, cfg.city.npcStayHours / 2));
  const i = (hashName(name) + slot * 7) % lines.length;
  return lines[i]!.replace('{n}', String(3 + ((hashName(name) + slot) % 3)));
}

/** 切磋的 NPC 對手:以玩家自己的數值為底,依「NPC 等級 ÷ 玩家等級」縮放(限制在區間內),所以勢均力敵、高等級的更強。 */
export function sparOpponent(base: Combatant, npcName: string, npcLevel: number, playerLevel: number, cfg: BalanceConfig): { combatant: Combatant; ratio: number } {
  const raw = npcLevel / Math.max(1, playerLevel);
  const ratio = Math.min(cfg.city.sparNpcMax, Math.max(cfg.city.sparNpcMin, raw));
  const sc = (v: number) => Math.max(1, Math.round(v * ratio));
  return {
    ratio,
    combatant: { ...base, name: npcName, level: npcLevel, maxHp: sc(base.maxHp), hp: sc(base.maxHp), minDamage: sc(base.minDamage), maxDamage: sc(base.maxDamage), armor: Math.round(base.armor * ratio) },
  };
}
