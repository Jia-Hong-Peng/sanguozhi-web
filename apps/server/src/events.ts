/** 遊戲事件。任務、成就、統計都訂閱這些事件,不被 UI 或戰鬥程式直接呼叫。 */
export type GameEvent =
  | { type: 'MonsterDefeated'; characterId: string; enemyId: string; boss: boolean }
  | { type: 'BattleWon'; characterId: string; source: 'expedition' | 'arena' | 'dungeon' | 'war' }
  | { type: 'ExpeditionCompleted'; characterId: string }
  | { type: 'ItemObtained'; characterId: string; count: number }
  | { type: 'LevelReached'; characterId: string; level: number }
  | { type: 'ArenaWon'; characterId: string }
  | { type: 'DungeonCompleted'; characterId: string; dungeonId: string }
  | { type: 'ItemCrafted'; characterId: string }
  | { type: 'ItemRefined'; characterId: string; level: number }
  | { type: 'UniqueObtained'; characterId: string }
  | { type: 'MercHired'; characterId: string }
  | { type: 'AuctionSold'; characterId: string }
  | { type: 'GuildWar'; characterId: string; won: boolean }
  | { type: 'ClassChosen'; characterId: string; tier: 0 | 1 }
  | { type: 'SkillLearned'; characterId: string }
  | { type: 'FactionJoined'; characterId: string }
  | { type: 'FactionLeft'; characterId: string }
  | { type: 'GovCommand'; characterId: string; command?: string }
  | { type: 'WarFought'; characterId: string; won: boolean }
  | { type: 'WarWon'; characterId: string }
  | { type: 'IntrigueDone'; characterId: string }
  | { type: 'OfficerRecruited'; characterId: string }
  | { type: 'GuildJoined'; characterId: string }
  | { type: 'FameChanged'; characterId: string; fame: number }
  | { type: 'ArenaRank'; characterId: string; rank: number }
  | { type: 'DailyClaimed'; characterId: string; streak: number }
  | { type: 'SparDone'; characterId: string; targetId: string; won: boolean }
  | { type: 'Arrived'; characterId: string; cityId: string; at: number }
  | { type: 'StoryClaimed'; characterId: string; questId: string; giver: string }
  | { type: 'Visited'; characterId: string; figureId: string }
  | { type: 'RivalDuel'; characterId: string; figureId: string; won: boolean };

export type Handler = (e: GameEvent) => void;

/** 同步事件匯流排。處理器在發出事件的同一個交易內執行,所以狀態一起提交或一起回滾。 */
export class EventBus {
  private handlers: Handler[] = [];
  on(h: Handler): void {
    this.handlers.push(h);
  }
  emit(e: GameEvent): void {
    for (const h of this.handlers) h(e);
  }
}
