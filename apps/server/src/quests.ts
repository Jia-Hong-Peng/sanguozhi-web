import type { QuestDef } from '@sgz/data';
import type { GameEvent } from './events';

/** 這個事件對這種任務的進度影響。回傳 null 代表沒有影響。 */
export function delta(q: Pick<QuestDef, 'type' | 'target'>, e: GameEvent): { add: number } | { set: number } | null {
  switch (q.type) {
    case 'kill':
      return e.type === 'MonsterDefeated' && (q.target === 'any' || q.target === e.enemyId) ? { add: 1 } : null;
    case 'boss':
      return e.type === 'MonsterDefeated' && e.boss && (q.target === '' || q.target === e.enemyId) ? { add: 1 } : null;
    case 'win':
      return e.type === 'BattleWon' ? { add: 1 } : null;
    case 'expedition':
      return e.type === 'ExpeditionCompleted' ? { add: 1 } : null;
    case 'item':
      return e.type === 'ItemObtained' ? { add: e.count } : null;
    case 'level':
      return e.type === 'LevelReached' ? { set: e.level } : null;
    case 'arena':
      return e.type === 'ArenaWon' ? { add: 1 } : null;
    case 'dungeon':
      return e.type === 'DungeonCompleted' && (q.target === 'any' || q.target === e.dungeonId) ? { add: 1 } : null;
    case 'craft':
      return e.type === 'ItemCrafted' ? { add: 1 } : null;
    case 'war':
      return e.type === 'WarFought' ? { add: 1 } : null;
    case 'gov':
      return e.type === 'GovCommand' ? { add: 1 } : null;
    case 'intrigue':
      return e.type === 'IntrigueDone' ? { add: 1 } : null;
    case 'spar':
      return e.type === 'SparDone' && (q.target === 'any' || e.targetId === `fig:${q.target}` || e.targetId === `npc:${q.target}`) ? { add: 1 } : null;
    case 'reach':
      return null; // 由劇情任務在查看與領獎時依目前所在城檢查
  }
}
