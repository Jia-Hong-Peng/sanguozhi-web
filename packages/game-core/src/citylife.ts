import type { BalanceConfig } from './config';
import { createRng } from './rng';
import type { Combatant } from './types';

/** 江湖客此刻在做什麼(只是名冊上的一句話)。 */
export const NPC_DOINGS = ['drill', 'rest', 'trade', 'gossip'] as const;
export type NpcDoing = (typeof NPC_DOINGS)[number];
export const NPC_DOING: Record<NpcDoing, string> = {
  drill: '正在閉關練武',
  rest: '正在靜養',
  trade: '正在市集做買賣',
  gossip: '正在酒肆打聽消息',
};

export function hashName(name: string): number {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * NPC(江湖客)此刻在哪座城、在做什麼。不寫資料庫:由名字與時間決定,
 * 每個 stayHours 遊戲小時換一個地方,所以每座城每隔一陣子都會有不同的人經過。
 */
export function npcSpot(name: string, worldHours: number, cityIds: string[], cfg: BalanceConfig): { cityId: string; doing: NpcDoing } {
  const slot = Math.floor(worldHours / cfg.city.npcStayHours);
  const rng = createRng((hashName(name) ^ Math.imul(slot + 1, 0x9e3779b1)) >>> 0);
  return {
    cityId: cityIds[rng.int(0, cityIds.length - 1)]!,
    doing: NPC_DOINGS[rng.int(0, 3)]!,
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
