import {
  COMMANDS,
  COMMAND_HINTS,
  COMMAND_NAMES,
  ROLE_NAMES,
  cityTick,
  commandContribution,
  commandGain,
  donateLoyalty,
  draftAmount,
  initialCity,
  nextRank,
  rankIndex,
  rankName,
  regenExpeditionPoints,
  msToNextPoint,
  salaryFor,
  trainingAfterDraft,
  troopCap,
  type CityState,
  type Command,
  type AttrRecord,
} from '@sgz/core';
import { cities, factionById, factions, officers, type City } from '@sgz/data';
import { GameError } from './errors';
import type { Game } from './game';

type Row = Record<string, any>;
const cityById = new Map(cities.map((c) => [c.id, c]));

const toState = (r: Row): CityState => ({ gold: r.gold, food: r.food, troops: r.troops, agri: r.agri, commerce: r.commerce, tech: r.tech, training: r.training, defense: r.defense, loyalty: r.loyalty });

/** 天下:城池、勢力、仕官與內政指令。 */
export class StrategyService {
  constructor(private readonly g: Game) {}

  // ------------------------------------------------------------ 城池狀態

  /** 建立所有城池的初始狀態。可以重複呼叫。 */
  seed(): void {
    const now = this.g.now();
    const ins = this.g.db.prepare(
      'INSERT OR IGNORE INTO city_state (city_id, faction_id, gold, food, troops, agri, commerce, tech, training, defense, loyalty, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const c of cities) {
      const s = initialCity(c.size, this.g.cfg);
      ins.run(c.id, c.faction, s.gold, s.food, s.troops, s.agri, s.commerce, s.tech, s.training, s.defense, s.loyalty, now);
    }
  }

  /** 讀出城池並補算自然變化。必須在交易內或單獨呼叫都可以(單句更新)。 */
  settle(cityId: string): Row {
    const row = this.g.db.prepare('SELECT * FROM city_state WHERE city_id = ?').get(cityId) as Row | undefined;
    if (!row) throw new GameError('BAD_CITY', '找不到這座城池', 404);
    const now = this.g.now();
    const hours = ((now - row.updated_at) / 3_600_000) * this.g.cfg.gameSpeed;
    if (hours <= 0) return row;
    const c = cityById.get(cityId)!;
    const st = cityTick(toState(row), c.size, hours, this.g.cfg);
    this.g.db
      .prepare('UPDATE city_state SET gold = ?, food = ?, troops = ?, agri = ?, commerce = ?, tech = ?, training = ?, defense = ?, loyalty = ?, updated_at = ? WHERE city_id = ?')
      .run(Math.floor(st.gold), Math.floor(st.food), st.troops, st.agri, st.commerce, st.tech, st.training, st.defense, st.loyalty, now, cityId);
    return { ...row, ...st, gold: Math.floor(st.gold), food: Math.floor(st.food), updated_at: now };
  }

  settleAll(): void {
    for (const c of cities) this.settle(c.id);
  }

  cityRow(cityId: string): Row {
    return this.settle(cityId);
  }

  /** 勢力目前擁有的城池 id。 */
  citiesOf(factionId: string): string[] {
    return (this.g.db.prepare('SELECT city_id FROM city_state WHERE faction_id = ?').all(factionId) as Row[]).map((r) => r.city_id as string);
  }

  // ------------------------------------------------------------ 武將(玩家)的身分

  membership(characterId: string): { faction_id: string; joined_at: number; contribution: number; salary_at: number } | null {
    return (this.g.db.prepare('SELECT * FROM faction_members WHERE character_id = ?').get(characterId) as any) ?? null;
  }

  /** 行動力的即時狀態(內政、謀略、參戰與出征、關隘共用同一個資源池)。 */
  govState(r: Row, now: number) {
    return regenExpeditionPoints({ points: r.exp_points, updatedAt: r.exp_points_updated_at }, now, this.g.cfg);
  }

  govView(r: Row, now: number) {
    const st = this.govState(r, now);
    return { current: st.points, max: this.g.cfg.points.action.max, msToNext: msToNextPoint(st, now, this.g.cfg) };
  }

  /** 扣行動力(條件更新)。必須在交易內呼叫。 */
  spendGov(characterId: string, n: number): void {
    const r = this.g.loadChar(characterId);
    const now = this.g.now();
    const st = this.govState(r, now);
    if (st.points < n) throw new GameError('NO_POINTS', `行動力不足(需要 ${n})`);
    const upd = this.g.db
      .prepare('UPDATE characters SET exp_points = ?, exp_points_updated_at = ? WHERE id = ? AND exp_points = ? AND exp_points_updated_at = ?')
      .run(st.points - n, st.points >= this.g.cfg.points.action.max ? now : st.updatedAt, characterId, r.exp_points, r.exp_points_updated_at);
    if (Number(upd.changes) !== 1) throw new GameError('CONFLICT', '資料已變動,請重試', 409);
  }

  effectiveAttrs(characterId: string): AttrRecord {
    const r = this.g.loadChar(characterId);
    const live = this.g.liveState(r, this.g.equippedOf(this.g.loadItems(characterId)), this.g.now());
    const a = live.attrs;
    return { str: a.str.effective, dex: a.dex.effective, agi: a.agi.effective, con: a.con.effective, cha: a.cha.effective, int: a.int.effective };
  }

  rankIdxOf(characterId: string): number {
    const m = this.membership(characterId);
    return m ? rankIndex(m.contribution, this.g.cfg) : 0;
  }

  // ------------------------------------------------------------ 檢視

  private factionBrief(id: string) {
    const f = factionById.get(id)!;
    return { id: f.id, name: this.g.factionName(id), lord: this.g.factionLord(id), color: f.color, capital: f.capital, motto: f.motto, cities: this.citiesOf(id).length };
  }

  /** 城池的公開資料:自己勢力、自己所在、或有情報的城看得到準確數字,其他只有大概。 */
  private cityPublic(c: City, row: Row, exact: boolean) {
    const round = (v: number, step: number) => Math.round(v / step) * step;
    const base = { id: c.id, name: c.name, size: c.size, x: c.x, y: c.y, factionId: row.faction_id as string, exact };
    if (exact) {
      return { ...base, gold: Math.floor(row.gold), food: Math.floor(row.food), troops: row.troops, agri: Math.round(row.agri), commerce: Math.round(row.commerce), tech: Math.round(row.tech), training: Math.round(row.training), defense: Math.round(row.defense), loyalty: Math.round(row.loyalty), troopCap: troopCap(c.size, this.g.cfg) };
    }
    return { ...base, gold: round(row.gold, 5000), food: round(row.food, 10000), troops: round(row.troops, 1000), agri: round(row.agri, 20), commerce: round(row.commerce, 20), tech: round(row.tech, 20), training: round(row.training, 20), defense: round(row.defense, 20), loyalty: round(row.loyalty, 20), troopCap: troopCap(c.size, this.g.cfg) };
  }

  /** 大地圖:所有城池與勢力。 */
  worldMap(characterId: string, activeWars: Array<{ id: string; from: string; to: string; attacker: string; resolvesAt: number }> = []) {
    const r = this.g.loadChar(characterId);
    const now = this.g.now();
    const cs = this.g.cityState(r, now);
    const mem = this.membership(characterId);
    const intel = new Set((this.g.db.prepare('SELECT city_id FROM intel WHERE character_id = ? AND expires_at > ?').all(characterId, now) as Row[]).map((x) => x.city_id as string));
    this.settleAll();
    const rows = new Map((this.g.db.prepare('SELECT * FROM city_state').all() as Row[]).map((x) => [x.city_id as string, x]));
    return {
      serverTime: now,
      here: cs.cityId,
      myFaction: mem?.faction_id ?? null,
      factions: factions.map((f) => this.factionBrief(f.id)),
      cities: cities.map((c) => {
        const row = rows.get(c.id)!;
        const exact = row.faction_id === mem?.faction_id || intel.has(c.id) || c.id === cs.cityId;
        return { ...this.cityPublic(c, row, exact), description: c.description, neighbors: c.neighbors, intel: intel.has(c.id) };
      }),
      wars: activeWars,
    };
  }

  /** 官府:我的勢力、官階、薪俸、這座城的內政。 */
  hall(characterId: string) {
    const r = this.g.loadChar(characterId);
    const now = this.g.now();
    const cfg = this.g.cfg;
    const cs = this.g.cityState(r, now);
    const mem = this.membership(characterId);
    const here = cityById.get(cs.cityId)!;
    const row = this.settle(here.id);
    const hereFaction = factionById.get(row.faction_id)!;
    const attrs = this.effectiveAttrs(characterId);
    const idx = mem ? rankIndex(mem.contribution, cfg) : 0;
    const rejoinAt = r.faction_left_at ? r.faction_left_at + (cfg.strategy.rejoinHours * 3_600_000) / Math.max(0.0001, cfg.gameSpeed) : 0;
    const salaryReadyAt = mem ? mem.salary_at + (cfg.strategy.salaryHours * 3_600_000) / Math.max(0.0001, cfg.gameSpeed) : 0;
    const ownCity = !!mem && row.faction_id === mem.faction_id;
    const size = here.size;
    return {
      serverTime: now,
      gov: this.govView(r, now),
      traveling: cs.traveling,
      city: { ...this.cityPublic(here, row, true), description: here.description, factionName: this.g.factionName(row.faction_id), factionColor: hereFaction.color },
      member: mem
        ? {
            factionId: mem.faction_id,
            factionName: this.g.factionName(mem.faction_id),
            lord: this.g.factionLord(mem.faction_id),
            contribution: mem.contribution,
            rank: rankName(idx, cfg),
            rankIndex: idx,
            next: nextRank(mem.contribution, cfg),
            salary: salaryFor(idx, r.level, cfg),
            salaryReadyAt,
            salaryAvailable: now >= salaryReadyAt,
            canDeclare: idx >= cfg.strategy.war.declareRank,
            perks: this.g.rankPerks(characterId, cs.cityId),
          }
        : null,
      canJoin: !mem && !cs.traveling && r.level >= cfg.strategy.joinMinLevel && now >= rejoinAt,
      joinBlock: mem ? '已經仕官' : cs.traveling ? '旅途中' : r.level < cfg.strategy.joinMinLevel ? `需要等級 ${cfg.strategy.joinMinLevel}` : now < rejoinAt ? '剛離開勢力,還要等一陣子' : null,
      rejoinAt,
      commands: ownCity
        ? COMMANDS.map((cmd) => {
            let preview = 0;
            let cost = 0;
            if (cmd === 'draft') {
              preview = draftAmount(attrs, idx, toState(row), size, cfg);
              cost = preview * cfg.strategy.draftGold;
            } else if (cmd !== 'donate') {
              preview = Math.round(commandGain(cmd, attrs, row[cmd], idx, cfg) * 10) / 10;
            }
            return { id: cmd, name: COMMAND_NAMES[cmd], hint: COMMAND_HINTS[cmd], points: cmd === 'donate' ? 0 : 1, preview, cost };
          })
        : [],
      factions: factions.map((f) => this.factionBrief(f.id)),
    };
  }

  // ------------------------------------------------------------ 仕官 / 離開 / 薪俸

  join(characterId: string, key?: string) {
    this.g.run(characterId, key, () => {
      const r = this.g.loadChar(characterId);
      const cfg = this.g.cfg;
      this.g.requireInCity(r);
      this.g.settleTravel(characterId);
      if (this.membership(characterId)) throw new GameError('IN_FACTION', '你已經仕官了');
      if (r.level < cfg.strategy.joinMinLevel) throw new GameError('LEVEL_TOO_LOW', `需要等級 ${cfg.strategy.joinMinLevel}`);
      const now = this.g.now();
      const rejoinAt = r.faction_left_at ? r.faction_left_at + (cfg.strategy.rejoinHours * 3_600_000) / Math.max(0.0001, cfg.gameSpeed) : 0;
      if (now < rejoinAt) throw new GameError('COOLDOWN', '剛離開勢力,還不能再仕官');
      const row = this.settle(this.g.loadChar(characterId).city_id);
      this.g.db.prepare('INSERT INTO faction_members (character_id, faction_id, joined_at, contribution, salary_at) VALUES (?, ?, ?, 0, ?)').run(characterId, row.faction_id, now, now);
      this.g.events.emit({ type: 'FactionJoined', characterId });
      return { ok: true };
    });
    return { hall: this.hall(characterId), character: this.g.getOverview(characterId) };
  }

  leave(characterId: string, key?: string) {
    this.g.run(characterId, key, () => {
      const m = this.membership(characterId);
      if (!m) throw new GameError('NOT_IN_FACTION', '你沒有仕官');
      this.g.db.prepare('DELETE FROM faction_members WHERE character_id = ?').run(characterId);
      this.g.db.prepare('UPDATE characters SET faction_left_at = ? WHERE id = ?').run(this.g.now(), characterId);
      this.g.events.emit({ type: 'FactionLeft', characterId });
      return { ok: true };
    });
    return { hall: this.hall(characterId), character: this.g.getOverview(characterId) };
  }

  /** 領薪俸:從自己勢力最富的城池領。城裡沒錢就領不到,所以內政會影響薪俸。 */
  salary(characterId: string, key?: string) {
    const amount = this.g.run(characterId, key, () => {
      const m = this.membership(characterId);
      if (!m) throw new GameError('NOT_IN_FACTION', '你沒有仕官');
      const cfg = this.g.cfg;
      const now = this.g.now();
      const readyAt = m.salary_at + (cfg.strategy.salaryHours * 3_600_000) / Math.max(0.0001, cfg.gameSpeed);
      if (now < readyAt) throw new GameError('NOT_READY', '還沒到領薪的時候');
      const r = this.g.loadChar(characterId);
      const amt = salaryFor(rankIndex(m.contribution, cfg), r.level, cfg);
      const mine = this.citiesOf(m.faction_id).map((id) => this.settle(id)).sort((a, b) => b.gold - a.gold);
      const src = mine[0];
      if (!src || src.gold < amt) throw new GameError('TREASURY_EMPTY', '勢力的府庫空虛,領不到薪俸');
      const pay = this.g.db.prepare('UPDATE city_state SET gold = gold - ? WHERE city_id = ? AND gold >= ?').run(amt, src.city_id, amt);
      if (Number(pay.changes) !== 1) throw new GameError('TREASURY_EMPTY', '勢力的府庫空虛,領不到薪俸');
      const upd = this.g.db.prepare('UPDATE faction_members SET salary_at = ? WHERE character_id = ? AND salary_at = ?').run(now, characterId, m.salary_at);
      if (Number(upd.changes) !== 1) throw new GameError('CONFLICT', '資料已變動,請重試', 409);
      this.g.award(characterId, { gold: amt });
      return amt;
    });
    return { paid: amount, hall: this.hall(characterId), character: this.g.getOverview(characterId) };
  }

  // ------------------------------------------------------------ 內政指令

  command(characterId: string, cmd: string, amountRaw: number | undefined, key?: string) {
    if (!(COMMANDS as readonly string[]).includes(cmd)) throw new GameError('BAD_COMMAND', '未知的指令');
    const command = cmd as Command;
    const result = this.g.run(characterId, key, () => {
      const cfg = this.g.cfg;
      const r = this.g.loadChar(characterId);
      this.g.requireInCity(r);
      this.g.settleTravel(characterId);
      const m = this.membership(characterId);
      if (!m) throw new GameError('NOT_IN_FACTION', '要先仕官才能下內政指令');
      const cityId = this.g.loadChar(characterId).city_id;
      const row = this.settle(cityId);
      if (row.faction_id !== m.faction_id) throw new GameError('NOT_OWN_CITY', '這不是你所屬勢力的城池');
      const c = cityById.get(cityId)!;
      const idx = rankIndex(m.contribution, cfg);
      const attrs = this.effectiveAttrs(characterId);
      let contribution = 0;
      let detail: Record<string, number> = {};

      if (command === 'donate') {
        const amount = Math.floor(Number(amountRaw));
        if (!Number.isFinite(amount) || amount < cfg.strategy.minDonate) throw new GameError('BAD_AMOUNT', `至少要捐 ${cfg.strategy.minDonate} 金幣`);
        const pay = this.g.db.prepare('UPDATE characters SET gold = gold - ? WHERE id = ? AND gold >= ?').run(amount, characterId, amount);
        if (Number(pay.changes) !== 1) throw new GameError('NOT_ENOUGH_GOLD', '金幣不足');
        const loyal = donateLoyalty(amount, c.size, cfg);
        this.g.db.prepare('UPDATE city_state SET gold = gold + ?, loyalty = MIN(100, loyalty + ?) WHERE city_id = ?').run(amount, loyal, cityId);
        contribution = commandContribution('donate', amount, cfg);
        detail = { gold: amount, loyalty: Math.round(loyal * 10) / 10 };
      } else {
        this.spendGov(characterId, 1);
        if (command === 'draft') {
          const n = draftAmount(attrs, idx, toState(row), c.size, cfg);
          if (n <= 0) throw new GameError('CANNOT_DRAFT', row.troops >= troopCap(c.size, cfg) ? '這座城的兵力已經滿了' : '城裡的金不夠徵兵');
          const training = trainingAfterDraft(row.training, row.troops, n, cfg);
          const upd = this.g.db.prepare('UPDATE city_state SET troops = troops + ?, gold = gold - ?, training = ? WHERE city_id = ? AND gold >= ?').run(n, n * cfg.strategy.draftGold, training, cityId, n * cfg.strategy.draftGold);
          if (Number(upd.changes) !== 1) throw new GameError('CONFLICT', '資料已變動,請重試', 409);
          detail = { troops: n };
        } else {
          const gain = commandGain(command, attrs, row[command], idx, cfg);
          if (gain <= 0) throw new GameError('MAXED', '這項數值已經到頂了');
          this.g.db.prepare(`UPDATE city_state SET ${command} = MIN(100, ${command} + ?) WHERE city_id = ?`).run(gain, cityId);
          detail = { gain: Math.round(gain * 10) / 10 };
        }
        contribution = commandContribution(command, 0, cfg);
      }
      this.g.db.prepare('UPDATE faction_members SET contribution = contribution + ? WHERE character_id = ?').run(contribution, characterId);
      this.g.events.emit({ type: 'GovCommand', characterId, command });
      return { command, contribution, ...detail };
    });
    return { result, hall: this.hall(characterId), character: this.g.getOverview(characterId) };
  }

  // ------------------------------------------------------------ 武將所在地

  officersAt(cityId: string, now: number) {
    const rows = new Map((this.g.db.prepare('SELECT * FROM officers').all() as Row[]).map((x) => [x.id as string, x]));
    return officers
      .filter((o) => (rows.get(o.id)?.city_id ?? o.city) === cityId && (rows.get(o.id)?.available_at ?? 0) <= now)
      .map((o) => ({ id: o.id, name: o.name, role: o.role, roleName: ROLE_NAMES[o.role], level: o.level, grade: o.grade, note: o.note }));
  }
}
