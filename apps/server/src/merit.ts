import type { GameEvent } from './events';
import type { Game } from './game';

/**
 * 戰功:出征、擂台、關隘的勝利替所屬勢力累積戰功。戰功就是官階用的貢獻值(faction_members.contribution),
 * 所以和內政、參戰、謀略累積在同一條官階上。沒仕官的人不累積(也不受任何限制)。
 * 處理器在發出事件的同一個交易內執行。
 */
export class MeritService {
  constructor(private readonly g: Game) {
    g.events.on((e) => this.onEvent(e));
  }

  private amount(e: GameEvent): number {
    const M = this.g.cfg.merit;
    switch (e.type) {
      case 'BattleWon':
        return e.source === 'expedition' ? M.expeditionWin : e.source === 'arena' ? M.arenaWin : e.source === 'dungeon' ? M.dungeonStageWin : 0;
      case 'DungeonCompleted':
        return M.dungeonClear;
      case 'MonsterDefeated':
        return e.boss ? M.bossKill : 0;
      default:
        return 0;
    }
  }

  private onEvent(e: GameEvent): void {
    const n = this.amount(e);
    if (n <= 0 || !('characterId' in e)) return;
    this.g.db.prepare('UPDATE faction_members SET contribution = contribution + ? WHERE character_id = ?').run(n, e.characterId);
  }
}
