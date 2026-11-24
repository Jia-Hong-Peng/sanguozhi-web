import { RANKS } from '@sgz/core';
import { cities, dungeonById } from '@sgz/data';
import type { Game } from './game';

type Row = Record<string, any>;
const cityName = (id: string | null): string | null => (id ? (cities.find((c) => c.id === id)?.name ?? id) : null);

/**
 * 年表:玩家做過、值得記下來的事,和劇本裡的歷史大事分開。
 * 寫入點:城池易主(war.ts)、有獎勵的勢力戰(guildwar.ts)、第一位結為知交(bonds.ts),
 * 以及這裡訂閱的「全服第一位」:通關某座關隘、達到某個名望稱號。
 */
export class ChronicleService {
  constructor(private readonly g: Game) {
    g.events.on((e) => {
      if (e.type === 'DungeonCompleted') {
        if (g.isNpc(e.characterId)) return;
        const d = dungeonById.get(e.dungeonId);
        const name = g.loadChar(e.characterId).name as string;
        g.addChronicle('first', `${name}成為第一位通關「${d?.name ?? e.dungeonId}」的人。`, { characterId: e.characterId, uniq: `dungeon:${e.dungeonId}` });
      } else if (e.type === 'FameChanged') {
        if (g.isNpc(e.characterId)) return;
        for (const t of RANKS) {
          if (t.fame < g.cfg.chronicle.fameFirstFrom || e.fame < t.fame) continue;
          const name = g.loadChar(e.characterId).name as string;
          g.addChronicle('first', `${name}成為第一位被稱為「${t.name}」的人。`, { characterId: e.characterId, uniq: `fame:${t.fame}` });
        }
      }
    });
  }

  private view(x: Row) {
    return { id: x.id as number, at: x.at as number, year: x.year as number, month: x.month as number, kind: x.kind as string, cityName: cityName(x.city_id as string | null), text: x.text as string };
  }

  /** 最近的年表。 */
  list(limit = this.g.cfg.chronicle.pageSize) {
    return (this.g.db.prepare('SELECT * FROM chronicle ORDER BY id DESC LIMIT ?').all(limit) as Row[]).map((x) => this.view(x));
  }

  /** 這座城最近發生的事。 */
  forCity(cityId: string, limit = this.g.cfg.chronicle.cityShow) {
    return (this.g.db.prepare('SELECT * FROM chronicle WHERE city_id = ? ORDER BY id DESC LIMIT ?').all(cityId, limit) as Row[]).map((x) => this.view(x));
  }
}
