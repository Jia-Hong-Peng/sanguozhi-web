import { activeEvents, dailyCooldownMs, dailyReward, nextStreak, rankOf } from '@sgz/core';
import { jadeShop, jadeSkuById, seasonalEvents } from '@sgz/data';
import type { ConsumableService } from './consumables';
import { GameError } from './errors';
import type { Game } from './game';

type Row = Record<string, any>;

export const BOARDS = {
  level: { name: '等級', unit: '級' },
  fame: { name: '名望', unit: '' },
  wins: { name: '勝場', unit: '場' },
  dungeons: { name: '關隘通關', unit: '次' },
  achievements: { name: '成就', unit: '個' },
  guild: { name: '小隊(累計捐獻)', unit: '金幣' },
  guildwar: { name: '勢力戰(勝場)', unit: '場' },
} as const;
export type BoardKey = keyof typeof BOARDS;
export const isBoard = (k: string): k is BoardKey => k in BOARDS;

const LIMIT = 50;

/** 排行榜。只顯示角色名稱、等級與數值,不含帳號資訊。 */
export class LeaderboardService {
  constructor(private readonly g: Game) {}

  top(characterId: string, board: string) {
    if (!isBoard(board)) throw new GameError('BAD_BOARD', '找不到這個排行榜', 404);
    if (board === 'guild') return this.guilds(characterId, 'donated_total', 'guild');
    if (board === 'guildwar') return this.guilds(characterId, 'war_wins', 'guildwar');
    const value: Record<Exclude<BoardKey, 'guild' | 'guildwar'>, string> = {
      level: 'c.level',
      fame: 'c.fame',
      wins: 'c.wins',
      dungeons: '(SELECT COALESCE(SUM(p.completions), 0) FROM dungeon_progress p WHERE p.character_id = c.id)',
      achievements: '(SELECT COUNT(*) FROM achievements a WHERE a.character_id = c.id AND a.done_at IS NOT NULL)',
    };
    const v = value[board];
    // level 榜同級時用經驗排;其他榜同分時先到先贏
    const tie = board === 'level' ? 'c.exp DESC, c.created_at ASC' : 'c.created_at ASC';
    const sql = `
      WITH ranked AS (
        SELECT c.id, c.name, c.level, c.avatar, c.gender, c.fame, c.is_npc, ${v} AS value,
               ROW_NUMBER() OVER (ORDER BY ${v} DESC, ${tie}) AS rn,
               (SELECT g.name FROM guild_members m JOIN guilds g ON g.id = m.guild_id WHERE m.character_id = c.id) AS guild_name
        FROM characters c
      )
      SELECT * FROM ranked WHERE rn <= ${LIMIT} OR id = ? ORDER BY rn`;
    const rows = this.g.db.prepare(sql).all(characterId) as Row[];
    const fmt = (r: Row) => ({
      rank: r.rn as number,
      id: r.id as string,
      name: r.name as string,
      level: r.level as number,
      avatar: r.avatar as number,
      gender: r.gender as string,
      title: rankOf(r.fame).name,
      guild: (r.guild_name ?? null) as string | null,
      value: r.value as number,
      isMe: r.id === characterId,
      npc: r.is_npc === 1,
    });
    const all = rows.map(fmt);
    return {
      board,
      name: BOARDS[board].name,
      unit: BOARDS[board].unit,
      entries: all.filter((e) => e.rank <= LIMIT),
      me: all.find((e) => e.isMe) ?? null,
      boards: Object.entries(BOARDS).map(([key, b]) => ({ key, name: b.name })),
    };
  }

  private guilds(characterId: string, col: 'donated_total' | 'war_wins', board: 'guild' | 'guildwar') {
    const rows = this.g.db
      .prepare(
        `SELECT g.id, g.name, g.${col} AS score, c.name AS leader,
                (SELECT COUNT(*) FROM guild_members m WHERE m.guild_id = g.id) AS members,
                ROW_NUMBER() OVER (ORDER BY g.${col} DESC, g.created_at) AS rn
         FROM guilds g JOIN characters c ON c.id = g.leader_id ORDER BY rn LIMIT ${LIMIT}`,
      )
      .all() as Row[];
    const mine = this.g.db.prepare('SELECT guild_id FROM guild_members WHERE character_id = ?').get(characterId) as { guild_id: string } | undefined;
    const entries = rows.map((r) => ({
      rank: r.rn as number,
      id: r.id as string,
      name: r.name as string,
      level: 0,
      avatar: 0,
      gender: 'male',
      title: `${r.members} 人 · 隊長 ${r.leader}`,
      guild: null as string | null,
      value: r.score as number,
      isMe: r.id === mine?.guild_id,
    }));
    return { board, name: BOARDS[board].name, unit: BOARDS[board].unit, entries, me: entries.find((e) => e.isMe) ?? null, boards: Object.entries(BOARDS).map(([key, b]) => ({ key, name: b.name })) };
  }
}

/** 簽到與季節活動。 */
export class DailyService {
  constructor(private readonly g: Game) {
    // 每個遊戲日的第一場勝利、第一道內政指令各給一點玉石(在同一個交易裡,用唯一鍵保證一天只給一次)
    g.events.on((e) => {
      if (e.type === 'BattleWon') this.first(e.characterId, 'win', g.cfg.daily.firstWinJade);
      else if (e.type === 'GovCommand') this.first(e.characterId, 'gov', g.cfg.daily.firstGovJade);
    });
  }

  private first(characterId: string, kind: 'win' | 'gov', jade: number): void {
    if (jade <= 0 || this.g.isNpc(characterId)) return;
    const ins = this.g.db.prepare('INSERT OR IGNORE INTO daily_firsts (character_id, kind, day_key) VALUES (?, ?, ?)').run(characterId, kind, this.g.dayKey());
    if (Number(ins.changes) === 1) this.g.db.prepare('UPDATE characters SET jade = jade + ? WHERE id = ?').run(jade, characterId);
  }

  /** 今天的首勝、首次內政領過了沒。 */
  firsts(characterId: string) {
    const rows = this.g.db.prepare('SELECT kind FROM daily_firsts WHERE character_id = ? AND day_key = ?').all(characterId, this.g.dayKey()) as Array<{ kind: string }>;
    const D = this.g.cfg.daily;
    return { win: { done: rows.some((r) => r.kind === 'win'), jade: D.firstWinJade }, gov: { done: rows.some((r) => r.kind === 'gov'), jade: D.firstGovJade } };
  }

  /** 目前進行中的活動。 */
  events() {
    const d = this.g.date();
    return { month: d.month, season: d.season, active: activeEvents(seasonalEvents, d.month), all: seasonalEvents };
  }

  state(characterId: string) {
    const r = this.g.loadChar(characterId);
    const now = this.g.now();
    const last: number | null = r.daily_last_at ?? null;
    const readyAt = last === null ? 0 : last + dailyCooldownMs(this.g.cfg);
    const streak = nextStreak(r.daily_streak, last, now, this.g.cfg);
    const ev = this.events();
    return {
      serverTime: now,
      available: now >= readyAt,
      readyAt,
      currentStreak: r.daily_streak as number,
      bestStreak: r.daily_best as number,
      preview: dailyReward(r.level, streak, this.g.cfg),
      month: ev.month,
      season: ev.season,
      events: ev.active.map((e) => ({ id: e.id, name: e.name, description: e.description, goldMult: e.goldMult, expMult: e.expMult, dropMult: e.dropMult })),
      upcoming: seasonalEvents.map((e) => ({ id: e.id, name: e.name, months: e.months, active: e.months.includes(ev.month) })),
      firsts: this.firsts(characterId),
    };
  }

  claim(characterId: string, key?: string) {
    const res = this.g.run(characterId, key, () => {
      const r = this.g.loadChar(characterId);
      const now = this.g.now();
      const last: number | null = r.daily_last_at ?? null;
      const streak = nextStreak(r.daily_streak, last, now, this.g.cfg);
      const reward = dailyReward(r.level, streak, this.g.cfg);
      const cd = dailyCooldownMs(this.g.cfg);
      // 條件更新:冷卻沒到就不會成功,同時送出兩次也只會領一次
      const upd = this.g.db
        .prepare('UPDATE characters SET daily_last_at = ?, daily_streak = ?, daily_best = MAX(daily_best, ?) WHERE id = ? AND (daily_last_at IS NULL OR daily_last_at <= ?)')
        .run(now, streak, streak, characterId, now - cd);
      if (Number(upd.changes) !== 1) throw new GameError('NOT_READY', '今天已經簽到過了');
      this.g.award(characterId, { gold: reward.gold, jade: reward.jade });
      this.g.events.emit({ type: 'DailyClaimed', characterId, streak });
      return { reward };
    });
    return { reward: res.reward, daily: this.state(characterId), character: this.g.getOverview(characterId) };
  }
}

const NAME_BAD = /[<>&"'\\\s]/;

/** 玉石商人。玉石只能從任務、關隘、成就與簽到取得。 */
export class JadeService {
  constructor(
    private readonly g: Game,
    private readonly consumables: ConsumableService,
  ) {}

  list(characterId: string) {
    const r = this.g.loadChar(characterId);
    return {
      jade: r.jade as number,
      rosterBonus: r.roster_bonus as number,
      skus: jadeShop.map((s) => ({
        id: s.id,
        name: s.name,
        description: s.description,
        cost: s.cost,
        kind: s.kind,
        soldOut: (s.kind === 'roster' && r.roster_bonus >= s.max) || (s.kind === 'cooldown' && this.coolingCount(characterId) === 0),
      })),
    };
  }

  /** 還在冷卻中的名將(助陣)與名師(帶門生)有幾筆。 */
  private coolingCount(characterId: string): number {
    const now = this.g.now();
    const n = (sql: string) => (this.g.db.prepare(sql).get(characterId, now) as { n: number }).n;
    return n('SELECT COUNT(*) AS n FROM assist_cooldowns WHERE character_id = ? AND until > ?') + n('SELECT COUNT(*) AS n FROM mentor_cooldowns WHERE character_id = ? AND until > ?');
  }

  buy(characterId: string, skuId: string, opts: { name?: string } = {}, key?: string) {
    const sku = jadeSkuById.get(skuId);
    if (!sku) throw new GameError('NOT_FOUND', '找不到這項商品', 404);
    let newName = '';
    if (sku.kind === 'rename') {
      newName = String(opts.name ?? '').trim();
      if (newName.length < 2 || newName.length > 8) throw new GameError('BAD_NAME', '武將名稱需為 2–8 個字');
      if (NAME_BAD.test(newName)) throw new GameError('BAD_NAME', '名稱含有不允許的字元');
    }
    this.g.run(characterId, key, () => {
      const r = this.g.loadChar(characterId);
      if (sku.kind === 'roster' && r.roster_bonus >= sku.max) throw new GameError('SOLD_OUT', '名冊已經擴編到上限');
      if (sku.kind === 'cooldown' && this.coolingCount(characterId) === 0) throw new GameError('SOLD_OUT', '現在沒有哪位名將或名師在休息,不需要催請');
      if (sku.kind === 'rename' && this.g.db.prepare('SELECT 1 FROM characters WHERE name = ? AND id != ?').get(newName, characterId)) {
        throw new GameError('NAME_TAKEN', '這個名稱已經有人使用', 409);
      }
      const pay = this.g.db.prepare('UPDATE characters SET jade = jade - ? WHERE id = ? AND jade >= ?').run(sku.cost, characterId, sku.cost);
      if (Number(pay.changes) !== 1) throw new GameError('NOT_ENOUGH_JADE', `玉石不足,需要 ${sku.cost} 玉石`);
      switch (sku.kind) {
        case 'materials':
          this.g.addMaterials(characterId, sku.give);
          break;
        case 'consumable': {
          const owned = this.consumables.counts(characterId)[sku.consumable] ?? 0;
          if (owned + sku.count > this.g.cfg.consumables.stackMax) throw new GameError('STACK_FULL', `最多只能帶 ${this.g.cfg.consumables.stackMax} 個`);
          this.consumables.add(characterId, sku.consumable, sku.count);
          break;
        }
        case 'roster': {
          const u = this.g.db.prepare('UPDATE characters SET roster_bonus = roster_bonus + 1 WHERE id = ? AND roster_bonus < ?').run(characterId, sku.max);
          if (Number(u.changes) !== 1) throw new GameError('SOLD_OUT', '名冊已經擴編到上限');
          break;
        }
        case 'rename':
          this.g.db.prepare('UPDATE characters SET name = ? WHERE id = ?').run(newName, characterId);
          break;
        case 'cooldown':
          // 把冷卻歸零而不是刪掉:助陣的紀錄還要用來算「請過幾位不同的名將」的成就
          this.g.db.prepare('UPDATE assist_cooldowns SET until = 0 WHERE character_id = ?').run(characterId);
          this.g.db.prepare('UPDATE mentor_cooldowns SET until = 0 WHERE character_id = ?').run(characterId);
          break;
      }
      return { ok: true };
    });
    return { shop: this.list(characterId), character: this.g.getOverview(characterId) };
  }
}
