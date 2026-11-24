import { randomUUID } from 'node:crypto';
import {
  GRADE_NAMES,
  describeFx,
  rollGrade,
  type Grade,
  PRIORITIES,
  ROLES,
  ROLE_NAMES,
  addMercExp,
  buildMercenaryUnit,
  createRng,
  firstFreeCell,
  hireCost,
  mercExpToNext,
  trainCostForMerc,
  type Equipped,
  type Item,
  type Mercenary,
  type Role,
  type Slot,
  type TargetPriority,
  SLOTS,
} from '@sgz/core';
import { figureById, mercenaryNames, traitById } from '@sgz/data';
import { GameError } from './errors';
import type { Game } from './game';

type Row = Record<string, any>;

export interface Candidate {
  id: string;
  name: string;
  role: Role;
  level: number;
  grade: Grade;
}

/** 部將:在酒館招募,最多帶 4 人進關隘。可以穿裝備、設定攻擊優先順序。 */
export class MercenaryService {
  constructor(private readonly g: Game) {}

  loadMercs(characterId: string): Mercenary[] {
    const rows = this.g.db.prepare('SELECT * FROM mercenaries WHERE character_id = ? ORDER BY recruited_at, id').all(characterId) as Row[];
    return rows.map((r) => ({ id: r.id, name: r.name, role: r.role, level: r.level, exp: r.exp, priority: r.priority, grade: r.grade as Grade, mentor: (r.mentor as string | null) ?? null, traitId: (r.trait_id as string | null) ?? null }));
  }

  /** 每名部將身上的裝備。 */
  mercEquipment(characterId: string): Map<string, Equipped> {
    const rows = this.g.db.prepare("SELECT id, data, slot, merc_id FROM items WHERE character_id = ? AND location = 'merc'").all(characterId) as Row[];
    const out = new Map<string, Equipped>();
    for (const r of rows) {
      const e = out.get(r.merc_id) ?? {};
      e[r.slot as Slot] = { ...(JSON.parse(r.data) as Item), id: r.id };
      out.set(r.merc_id, e);
    }
    return out;
  }

  private ensureCandidates(characterId: string, level: number): { candidates: Candidate[]; refreshAt: number } {
    const now = this.g.now();
    const row = this.g.db.prepare('SELECT refresh_at, level, candidates FROM recruit_pool WHERE character_id = ?').get(characterId) as Row | undefined;
    if (row && now < row.refresh_at && Math.abs(row.level - level) < 3) {
      return { candidates: JSON.parse(row.candidates) as Candidate[], refreshAt: row.refresh_at };
    }
    const rng = createRng(this.g.seedSource());
    const n = this.g.cfg.mercenary.candidates;
    const candidates: Candidate[] = [];
    for (let i = 0; i < n; i++) {
      // 前四位保證四種職位各一,多的隨機
      const role = i < ROLES.length ? ROLES[i]! : rng.pick(ROLES);
      candidates.push({ id: randomUUID(), name: rng.pick(mercenaryNames[role]), role, level: Math.max(1, level - rng.int(0, 2)), grade: rollGrade(rng) });
    }
    const refreshAt = now + Math.round((this.g.cfg.mercenary.recruitRefreshMinutes * 60_000) / Math.max(0.0001, this.g.cfg.gameSpeed));
    this.g.db
      .prepare('INSERT INTO recruit_pool (character_id, refresh_at, level, candidates) VALUES (?, ?, ?, ?) ON CONFLICT(character_id) DO UPDATE SET refresh_at = excluded.refresh_at, level = excluded.level, candidates = excluded.candidates')
      .run(characterId, refreshAt, level, JSON.stringify(candidates));
    return { candidates, refreshAt };
  }

  list(characterId: string) {
    return this.g.run(characterId, undefined, () => {
      const r = this.g.loadChar(characterId);
      const cfg = this.g.cfg;
      const unlocked = r.level >= cfg.mercenary.minLevel;
      const equipment = this.mercEquipment(characterId);
      const roster = this.loadMercs(characterId).map((m) => {
        const eq = equipment.get(m.id) ?? {};
        const u = buildMercenaryUnit(m, eq, cfg);
        return {
          id: m.id,
          name: m.name,
          role: m.role,
          roleName: ROLE_NAMES[m.role],
          grade: m.grade ?? 'B',
          gradeName: GRADE_NAMES[m.grade ?? 'B'],
          level: m.level,
          exp: m.exp,
          expToNext: mercExpToNext(m.level, cfg),
          priority: m.priority,
          mentorName: m.mentor ? (figureById.get(m.mentor)?.name ?? null) : null,
          trait: m.traitId && traitById.get(m.traitId) ? { name: traitById.get(m.traitId)!.name, effect: describeFx(traitById.get(m.traitId)!.fx, cfg) } : null,
          equipped: eq,
          stats: { maxHp: u.maxHp, minDamage: u.minDamage, maxDamage: u.maxDamage, armor: u.armor, block: u.block, crit: u.crit, attrs: u.attrs },
          trainCost: m.level < r.level ? trainCostForMerc(m.level, cfg) : null,
        };
      });
      const pool = unlocked ? this.ensureCandidates(characterId, r.level) : { candidates: [], refreshAt: 0 };
      return {
        serverTime: this.g.now(),
        unlocked,
        minLevel: cfg.mercenary.minLevel,
        maxRoster: cfg.mercenary.maxRoster + (r.roster_bonus as number) + this.g.rankPerks(characterId).rosterBonus,
        maxParty: cfg.mercenary.maxParty,
        roster,
        candidates: pool.candidates.map((c) => ({ ...c, roleName: ROLE_NAMES[c.role], gradeName: GRADE_NAMES[c.grade ?? 'B'], grade: c.grade ?? 'B', cost: hireCost(c.level, cfg, c.grade) })),
        refreshAt: pool.refreshAt,
      };
    });
  }

  hire(characterId: string, candidateId: string, key?: string) {
    this.g.run(characterId, key, () => {
      const r = this.g.loadChar(characterId);
      this.g.requireInCity(r);
      const cfg = this.g.cfg;
      if (r.level < cfg.mercenary.minLevel) throw new GameError('LOCKED', `需要等級 ${cfg.mercenary.minLevel}`);
      const pool = this.ensureCandidates(characterId, r.level);
      const cand = pool.candidates.find((c) => c.id === candidateId);
      if (!cand) throw new GameError('NOT_FOUND', '這位人選已經被招走或離開了', 404);
      const count = (this.g.db.prepare('SELECT COUNT(*) AS n FROM mercenaries WHERE character_id = ?').get(characterId) as { n: number }).n;
      const cap = cfg.mercenary.maxRoster + (r.roster_bonus as number) + this.g.rankPerks(characterId).rosterBonus;
      if (count >= cap) throw new GameError('ROSTER_FULL', `最多只能帶 ${cap} 名部將`);
      const cost = hireCost(cand.level, cfg, cand.grade);
      const pay = this.g.db.prepare('UPDATE characters SET gold = gold - ? WHERE id = ? AND gold >= ?').run(cost, characterId, cost);
      if (Number(pay.changes) !== 1) throw new GameError('NOT_ENOUGH_GOLD', `金幣不足,需要 ${cost} 金幣`);
      this.g.db
        .prepare('INSERT INTO mercenaries (id, character_id, name, role, level, exp, priority, recruited_at, grade) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)')
        .run(randomUUID(), characterId, cand.name, cand.role, cand.level, cand.role === 'dps' ? 'weakest' : 'random', this.g.now(), cand.grade ?? 'B');
      this.g.db
        .prepare('UPDATE recruit_pool SET candidates = ? WHERE character_id = ?')
        .run(JSON.stringify(pool.candidates.filter((c) => c.id !== candidateId)), characterId);
      this.g.events.emit({ type: 'MercHired', characterId });
      return { ok: true };
    });
    return { mercenaries: this.list(characterId), character: this.g.getOverview(characterId) };
  }

  private owned(characterId: string, mercId: string): Mercenary {
    const m = this.loadMercs(characterId).find((x) => x.id === mercId);
    if (!m) throw new GameError('NOT_FOUND', '找不到這名部將', 404);
    return m;
  }

  dismiss(characterId: string, mercId: string, key?: string) {
    this.g.run(characterId, key, () => {
      this.owned(characterId, mercId);
      const worn = this.g.db.prepare("SELECT COUNT(*) AS n FROM items WHERE merc_id = ? AND location = 'merc'").get(mercId) as { n: number };
      if (worn.n > 0) throw new GameError('HAS_EQUIPMENT', '請先卸下他身上的裝備');
      const run = this.g.db.prepare('SELECT party FROM dungeon_runs WHERE character_id = ?').get(characterId) as Row | undefined;
      if (run && (JSON.parse(run.party) as Array<{ mercId: string }>).some((p) => p.mercId === mercId)) {
        throw new GameError('IN_DUNGEON', '他正在關隘裡');
      }
      this.g.db.prepare('DELETE FROM mercenaries WHERE id = ? AND character_id = ?').run(mercId, characterId);
      return { ok: true };
    });
    return { mercenaries: this.list(characterId), character: this.g.getOverview(characterId) };
  }

  train(characterId: string, mercId: string, key?: string) {
    this.g.run(characterId, key, () => {
      const r = this.g.loadChar(characterId);
      const m = this.owned(characterId, mercId);
      if (m.level >= r.level) throw new GameError('LEVEL_CAP', '部將的等級不能超過你');
      const cost = trainCostForMerc(m.level, this.g.cfg);
      const pay = this.g.db.prepare('UPDATE characters SET gold = gold - ? WHERE id = ? AND gold >= ?').run(cost, characterId, cost);
      if (Number(pay.changes) !== 1) throw new GameError('NOT_ENOUGH_GOLD', `金幣不足,需要 ${cost} 金幣`);
      const res = this.g.db.prepare('UPDATE mercenaries SET level = level + 1, exp = 0 WHERE id = ? AND character_id = ? AND level = ?').run(mercId, characterId, m.level);
      if (Number(res.changes) !== 1) throw new GameError('CONFLICT', '資料已變動,請重試', 409);
      return { ok: true };
    });
    return { mercenaries: this.list(characterId), character: this.g.getOverview(characterId) };
  }

  setPriority(characterId: string, mercId: string, priority: string, key?: string) {
    if (!(PRIORITIES as readonly string[]).includes(priority)) throw new GameError('BAD_PRIORITY', '未知的攻擊優先順序');
    this.g.run(characterId, key, () => {
      this.owned(characterId, mercId);
      this.g.db.prepare('UPDATE mercenaries SET priority = ? WHERE id = ? AND character_id = ?').run(priority as TargetPriority, mercId, characterId);
      return { ok: true };
    });
    return this.list(characterId);
  }

  equip(characterId: string, mercId: string, itemId: string, key?: string) {
    this.g.run(characterId, key, () => {
      const m = this.owned(characterId, mercId);
      const all = this.g.loadItems(characterId);
      const inc = all.find((i) => i.item.id === itemId);
      if (!inc) throw new GameError('NOT_FOUND', '找不到這件物品', 404);
      if (inc.location !== 'bag') throw new GameError('NOT_IN_BAG', '只能從背包裡拿裝備給部將');
      if (m.level < inc.item.levelReq) throw new GameError('LEVEL_TOO_LOW', `部將需要等級 ${inc.item.levelReq}`);
      const slot = inc.item.slot;
      const cur = all.find((i) => i.location === 'merc' && i.slot === slot && i.mercId === mercId);
      const set = this.g.db.prepare('UPDATE items SET location = ?, slot = ?, page = ?, cell = ?, merc_id = ? WHERE id = ? AND character_id = ?');
      // 先把要給的放到暫存(沒有欄位),騰出背包格,舊裝備放回該格,最後填入欄位
      set.run('merc', null, null, null, mercId, inc.item.id, characterId);
      if (cur) set.run('bag', null, inc.page, inc.cell, null, cur.item.id, characterId);
      set.run('merc', slot, null, null, mercId, inc.item.id, characterId);
      return { ok: true };
    });
    return this.list(characterId);
  }

  unequip(characterId: string, mercId: string, slot: string, key?: string) {
    if (!(SLOTS as readonly string[]).includes(slot)) throw new GameError('BAD_SLOT', '未知的裝備欄位');
    this.g.run(characterId, key, () => {
      this.owned(characterId, mercId);
      const row = this.g.db.prepare("SELECT id FROM items WHERE character_id = ? AND merc_id = ? AND location = 'merc' AND slot = ?").get(characterId, mercId, slot) as Row | undefined;
      if (!row) throw new GameError('EMPTY_SLOT', '這個欄位沒有裝備');
      const free = firstFreeCell(this.g.bagCells(this.g.loadItems(characterId)), this.g.cfg);
      if (!free) throw new GameError('BAG_FULL', '背包已滿');
      this.g.db
        .prepare("UPDATE items SET location = 'bag', slot = NULL, page = ?, cell = ?, merc_id = NULL WHERE id = ? AND character_id = ?")
        .run(free.page, free.cell, row.id, characterId);
      return { ok: true };
    });
    return this.list(characterId);
  }

  /** 給部將加經驗(隊伍副本用)。必須在交易內呼叫。 */
  grantExp(characterId: string, mercId: string, exp: number, cap: number): void {
    const m = this.loadMercs(characterId).find((x) => x.id === mercId);
    if (!m) return;
    const next = addMercExp(m.level, m.exp, exp, cap, this.g.cfg);
    this.g.db.prepare('UPDATE mercenaries SET level = ?, exp = ? WHERE id = ?').run(next.level, next.exp, mercId);
  }
}
