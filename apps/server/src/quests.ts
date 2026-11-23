import { randomUUID } from 'node:crypto';
import { createRng, firstFreeCell, generateItem, itemAvailableAt, type Item } from '@sgz/core';
import { affixes, itemTemplates, questById, quests, type QuestDef } from '@sgz/data';
import { GameError } from './errors';
import type { GameEvent } from './events';
import type { Game } from './game';

interface QuestRow {
  template_id: string;
  progress: number;
  status: 'active' | 'ready' | 'claimed';
  accepted_at: number;
  claimed_at: number | null;
}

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

export class QuestService {
  constructor(private readonly g: Game) {
    // 任務系統只訂閱事件,不被戰鬥程式直接呼叫
    g.events.on((e) => this.onEvent(e));
  }

  private repeatMs(q: QuestDef): number {
    return Math.round(((q.repeatMinutes ?? 0) * 60_000) / Math.max(0.0001, this.g.cfg.gameSpeed));
  }

  private onEvent(e: GameEvent): void {
    const rows = this.g.db
      .prepare("SELECT template_id, progress FROM quests WHERE character_id = ? AND status = 'active'")
      .all(e.characterId) as Array<{ template_id: string; progress: number }>;
    for (const row of rows) {
      const q = questById.get(row.template_id);
      if (!q) continue;
      const d = delta(q, e);
      if (!d) continue;
      const next = Math.min(q.amount, 'add' in d ? row.progress + d.add : Math.max(row.progress, d.set));
      this.g.db
        .prepare("UPDATE quests SET progress = ?, status = ? WHERE character_id = ? AND template_id = ? AND status = 'active'")
        .run(next, next >= q.amount ? 'ready' : 'active', e.characterId, row.template_id);
    }
  }

  list(characterId: string) {
    const r = this.g.loadChar(characterId);
    const now = this.g.now();
    const rows = new Map(
      (this.g.db.prepare('SELECT * FROM quests WHERE character_id = ?').all(characterId) as unknown as QuestRow[]).map((x) => [x.template_id, x]),
    );
    const view = (q: QuestDef, state: string, progress: number, extra: Record<string, unknown> = {}) => ({
      id: q.id,
      title: q.title,
      description: q.description,
      type: q.type,
      amount: q.amount,
      progress,
      levelReq: q.levelReq,
      rewards: q.rewards,
      repeatable: !!q.repeatMinutes,
      state,
      ...extra,
    });
    const out = quests
      .map((q) => {
        const row = rows.get(q.id);
        if (row?.status === 'active') return view(q, 'active', row.progress);
        if (row?.status === 'ready') return view(q, 'ready', q.amount);
        if (row?.status === 'claimed') {
          if (q.repeatMinutes) {
            const again = (row.claimed_at ?? 0) + this.repeatMs(q);
            if (now >= again) return r.level >= q.levelReq ? view(q, 'available', 0) : null;
            return view(q, 'cooldown', q.amount, { availableAt: again });
          }
          return view(q, 'claimed', q.amount);
        }
        return r.level >= q.levelReq ? view(q, 'available', 0) : null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    const activeCount = out.filter((x) => x.state === 'active' || x.state === 'ready').length;
    return { serverTime: now, maxActive: this.g.cfg.quests.maxActive, activeCount, quests: out };
  }

  accept(characterId: string, questId: string, key?: string) {
    const q = questById.get(questId);
    if (!q) throw new GameError('NOT_FOUND', '找不到這個任務', 404);
    this.g.run(characterId, key, () => {
      const r = this.g.loadChar(characterId);
      this.g.requireInCity(r);
      if (r.level < q.levelReq) throw new GameError('LEVEL_TOO_LOW', `需要等級 ${q.levelReq}`);
      const now = this.g.now();
      const row = this.g.db.prepare('SELECT * FROM quests WHERE character_id = ? AND template_id = ?').get(characterId, questId) as unknown as QuestRow | undefined;
      if (row && row.status !== 'claimed') throw new GameError('ALREADY_ACTIVE', '這個任務已經接了');
      if (row && !q.repeatMinutes) throw new GameError('ALREADY_DONE', '這個任務你已經完成了');
      if (row && now < (row.claimed_at ?? 0) + this.repeatMs(q)) throw new GameError('COOLDOWN', '這個任務還不能再接');
      const act = this.g.db
        .prepare("SELECT COUNT(*) AS n FROM quests WHERE character_id = ? AND status IN ('active', 'ready')")
        .get(characterId) as { n: number };
      if (act.n >= this.g.cfg.quests.maxActive) throw new GameError('TOO_MANY', `最多同時進行 ${this.g.cfg.quests.maxActive} 個任務`);
      // 「到達等級」類任務,接下時就以目前等級計算
      const start = q.type === 'level' ? Math.min(q.amount, r.level) : 0;
      const status = start >= q.amount ? 'ready' : 'active';
      this.g.db
        .prepare(
          'INSERT INTO quests (character_id, template_id, progress, status, accepted_at, claimed_at) VALUES (?, ?, ?, ?, ?, NULL) ON CONFLICT(character_id, template_id) DO UPDATE SET progress = excluded.progress, status = excluded.status, accepted_at = excluded.accepted_at, claimed_at = NULL',
        )
        .run(characterId, questId, start, status, now);
      return { ok: true };
    });
    return this.list(characterId);
  }

  claim(characterId: string, questId: string, key?: string) {
    const q = questById.get(questId);
    if (!q) throw new GameError('NOT_FOUND', '找不到這個任務', 404);
    const res = this.g.run(characterId, key, () => {
      let item: Item | null = null;
      const r = this.g.loadChar(characterId);
      this.g.requireInCity(r);
      // 先確認背包有位置,再改狀態(狀態改了就不能反悔)
      let cell = null as ReturnType<typeof firstFreeCell>;
      if (q.rewards.item) {
        cell = firstFreeCell(this.g.bagCells(this.g.loadItems(characterId)), this.g.cfg);
        if (!cell) throw new GameError('BAG_FULL', '背包已滿,請先整理背包再領獎');
      }
      // 狀態轉換是條件更新:只有 ready 才能領,同一個任務只會領到一次
      const res = this.g.db
        .prepare("UPDATE quests SET status = 'claimed', claimed_at = ? WHERE character_id = ? AND template_id = ? AND status = 'ready'")
        .run(this.g.now(), characterId, questId);
      if (Number(res.changes) !== 1) throw new GameError('NOT_READY', '這個任務還不能領獎');
      this.g.award(characterId, { gold: q.rewards.gold, exp: q.rewards.exp, jade: q.rewards.jade ?? 0 });
      if (q.rewards.item && cell) {
        const lvl = this.g.loadChar(characterId).level;
        const rng = createRng(this.g.seedSource());
        const slotPool = itemTemplates.filter((t) => !t.unique && (!q.rewards.item!.slot || t.slot === q.rewards.item!.slot));
        let pool = slotPool.filter((t) => itemAvailableAt(t, lvl));
        if (pool.length === 0) pool = slotPool.slice(-3);
        const template = rng.weighted(pool, (t) => t.weight);
        const itemLevel = Math.min(Math.max(lvl, template.minLevel), template.maxLevel);
        item = generateItem(rng, this.g.cfg, affixes, { id: randomUUID(), template, itemLevel, rarity: q.rewards.item.rarity });
        this.g.insertItem(characterId, item, { location: 'bag', page: cell.page, cell: cell.cell });
      }
      return { item };
    });
    return { quests: this.list(characterId), character: this.g.getOverview(characterId), item: res.item };
  }
}
