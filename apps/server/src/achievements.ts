import { achievementById, achievements, type AchievementDef, type AchievementMetric } from '@sgz/data';
import type { GameEvent } from './events';
import type { Game } from './game';

/** 這個事件對哪種指標有什麼影響。 */
function metricDelta(e: GameEvent): Array<{ metric: AchievementMetric; add?: number; set?: number }> {
  switch (e.type) {
    case 'BattleWon':
      return [{ metric: 'wins', add: 1 }];
    case 'MonsterDefeated':
      return e.boss ? [{ metric: 'kills', add: 1 }, { metric: 'bosses', add: 1 }] : [{ metric: 'kills', add: 1 }];
    case 'LevelReached':
      return [{ metric: 'level', set: e.level }];
    case 'DungeonCompleted':
      return [{ metric: 'dungeons', add: 1 }];
    case 'ItemCrafted':
      return [{ metric: 'crafts', add: 1 }];
    case 'ItemRefined':
      return [{ metric: 'refine', set: e.level }];
    case 'UniqueObtained':
      return [{ metric: 'unique', add: 1 }];
    case 'MercHired':
      return [{ metric: 'mercs', add: 1 }];
    case 'AuctionSold':
      return [{ metric: 'auction_sold', add: 1 }];
    case 'FameChanged':
      return [{ metric: 'fame', set: e.fame }];
    case 'ArenaRank':
      return [{ metric: 'arena', set: 22 - e.rank }];
    case 'GuildJoined':
      return [{ metric: 'guild', add: 1 }];
    case 'DailyClaimed':
      return [{ metric: 'login', set: e.streak }];
    default:
      return [];
  }
}

export class AchievementService {
  constructor(private readonly g: Game) {
    g.events.on((e) => this.onEvent(e));
  }

  private onEvent(e: GameEvent): void {
    for (const d of metricDelta(e)) {
      for (const a of achievements.filter((x) => x.metric === d.metric)) this.bump(e.characterId, a, d);
    }
  }

  private bump(characterId: string, a: AchievementDef, d: { add?: number; set?: number }): void {
    const row = this.g.db
      .prepare('SELECT progress, done_at FROM achievements WHERE character_id = ? AND achievement_id = ?')
      .get(characterId, a.id) as { progress: number; done_at: number | null } | undefined;
    const prev = row?.progress ?? 0;
    const next = d.add !== undefined ? prev + d.add : Math.max(prev, d.set ?? 0);
    if (row && next === prev) return;
    const done = row?.done_at ?? (next >= a.target ? this.g.now() : null);
    this.g.db
      .prepare(
        'INSERT INTO achievements (character_id, achievement_id, progress, done_at, claimed_at) VALUES (?, ?, ?, ?, NULL) ON CONFLICT(character_id, achievement_id) DO UPDATE SET progress = excluded.progress, done_at = excluded.done_at',
      )
      .run(characterId, a.id, next, done);
  }

  /** 從目前的角色狀態補算(讓這個系統上線前就存在的存檔也能拿到成就)。 */
  private sync(characterId: string): void {
    const r = this.g.loadChar(characterId);
    const put = (metric: AchievementMetric, value: number) => {
      if (value <= 0) return;
      for (const a of achievements.filter((x) => x.metric === metric)) this.bump(characterId, a, { set: value });
    };
    put('level', r.level);
    put('fame', r.fame);
    put('arena', r.arena_rank < 21 ? 22 - r.arena_rank : 0);
    put('login', r.daily_best);
    const dg = this.g.db.prepare('SELECT COALESCE(SUM(completions), 0) AS n FROM dungeon_progress WHERE character_id = ?').get(characterId) as { n: number };
    put('dungeons', dg.n);
    const mc = this.g.db.prepare('SELECT COUNT(*) AS n FROM mercenaries WHERE character_id = ?').get(characterId) as { n: number };
    put('mercs', mc.n);
    const gd = this.g.db.prepare('SELECT COUNT(*) AS n FROM guild_members WHERE character_id = ?').get(characterId) as { n: number };
    put('guild', gd.n);
    const rf = this.g.db.prepare("SELECT COALESCE(MAX(json_extract(data, '$.refine')), 0) AS n FROM items WHERE character_id = ?").get(characterId) as { n: number };
    put('refine', rf.n);
    put('wins', r.wins);
    // 三國人生的成就:都從現有的資料算,不另外記事件
    const one = (sql: string, ...args: Array<string | number>) => (this.g.db.prepare(sql).get(...args) as { n: number }).n;
    put('traits', one('SELECT COUNT(*) AS n FROM character_traits WHERE character_id = ?', characterId));
    put('pupils', one('SELECT COUNT(*) AS n FROM mercenaries WHERE character_id = ? AND mentor IS NOT NULL', characterId));
    put('close_bonds', one('SELECT COUNT(*) AS n FROM bonds WHERE character_id = ? AND points >= ?', characterId, this.g.cfg.bonds.tiers[2]!));
    put('assists', one('SELECT COUNT(*) AS n FROM assist_cooldowns WHERE character_id = ?', characterId));
    put('dungeon_kinds', one('SELECT COUNT(*) AS n FROM dungeon_progress WHERE character_id = ? AND completions > 0', characterId));
  }

  list(characterId: string) {
    this.g.run(characterId, undefined, () => {
      this.sync(characterId);
      return { ok: true };
    });
    const rows = new Map(
      (this.g.db.prepare('SELECT * FROM achievements WHERE character_id = ?').all(characterId) as Array<Record<string, any>>).map((r) => [r.achievement_id as string, r]),
    );
    const out = achievements.map((a) => {
      const r = rows.get(a.id);
      const progress = Math.min(a.target, r?.progress ?? 0);
      return {
        id: a.id,
        name: a.name,
        description: a.description,
        category: a.category,
        target: a.target,
        progress,
        reward: a.reward,
        done: !!r?.done_at,
        claimed: !!r?.claimed_at,
      };
    });
    return {
      achievements: out,
      done: out.filter((x) => x.done).length,
      total: out.length,
      unclaimed: out.filter((x) => x.done && !x.claimed).length,
    };
  }

  /**
   * 把已達成、還沒發的成就獎勵全部發掉,回傳要告訴玩家的話。必須在交易內呼叫。
   * 成就不用自己去領:玩家打開畫面時順手結算。
   */
  settle(characterId: string): string[] {
    if (this.g.isNpc(characterId)) return [];
    this.sync(characterId);
    const rows = this.g.db.prepare('SELECT achievement_id FROM achievements WHERE character_id = ? AND done_at IS NOT NULL AND claimed_at IS NULL').all(characterId) as Array<{ achievement_id: string }>;
    const out: string[] = [];
    for (const r of rows) {
      const a = achievementById.get(r.achievement_id);
      if (!a) continue;
      // 條件更新:只有「已達成、未發」才會成功,獎勵只會發一次
      const res = this.g.db
        .prepare('UPDATE achievements SET claimed_at = ? WHERE character_id = ? AND achievement_id = ? AND done_at IS NOT NULL AND claimed_at IS NULL')
        .run(this.g.now(), characterId, a.id);
      if (Number(res.changes) !== 1) continue;
      this.g.award(characterId, { gold: a.reward.gold, jade: a.reward.jade });
      const parts = [a.reward.gold ? `金幣 +${a.reward.gold.toLocaleString()}` : null, a.reward.jade ? `玉石 +${a.reward.jade}` : null].filter(Boolean);
      out.push(`達成成就「${a.name}」${parts.length > 0 ? `:${parts.join('、')}` : ''}`);
    }
    return out;
  }
}
