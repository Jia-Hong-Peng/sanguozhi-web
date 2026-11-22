import { randomUUID } from 'node:crypto';
import {
  INTRIGUES,
  INTRIGUE_HINTS,
  INTRIGUE_NAMES,
  createRng,
  intrigueChance,
  intrigueEffect,
  intrigueGold,
  poachChance,
  poachCost,
  rankIndex,
  type CityState,
  type Intrigue,
} from '@sgz/core';
import { cities, factionById, officerById, officers } from '@sgz/data';
import { GameError } from './errors';
import type { Game } from './game';
import type { StrategyService } from './strategy';

type Row = Record<string, any>;
const cityById = new Map(cities.map((c) => [c.id, c]));
const toState = (r: Row): CityState => ({ gold: r.gold, food: r.food, troops: r.troops, agri: r.agri, commerce: r.commerce, tech: r.tech, training: r.training, defense: r.defense, loyalty: r.loyalty });

/** 諜略:情報、謀略、挖角。 */
export class IntrigueService {
  constructor(
    private readonly g: Game,
    private readonly strat: StrategyService,
  ) {}

  private cooldownMs(): number {
    return (this.g.cfg.strategy.intrigue.cooldownMinutes * 60_000) / Math.max(0.0001, this.g.cfg.gameSpeed);
  }

  /** 我現在能對哪些城施展謀略與情報:相鄰或所在的、不屬於自己勢力的城。 */
  view(characterId: string) {
    return this.g.run(characterId, undefined, () => {
      const cfg = this.g.cfg;
      const r = this.g.loadChar(characterId);
      const now = this.g.now();
      const cs = this.g.cityState(r, now);
      const mem = this.strat.membership(characterId);
      const here = cityById.get(cs.cityId)!;
      const reach = [here.id, ...here.neighbors];
      const targets = reach
        .map((id) => ({ id, row: this.strat.settle(id) }))
        .filter((t) => t.row.faction_id !== mem?.faction_id)
        .map((t) => {
          const c = cityById.get(t.id)!;
          const attrs = this.strat.effectiveAttrs(characterId);
          const cd = (this.g.db.prepare('SELECT kind, at FROM intrigue_cd WHERE city_id = ?').all(t.id) as Row[]).reduce<Record<string, number>>((o, x) => ({ ...o, [x.kind]: x.at + this.cooldownMs() }), {});
          return {
            id: t.id,
            name: c.name,
            faction: factionById.get(t.row.faction_id)!.name,
            chance: Math.round(intrigueChance(attrs.int, toState(t.row), cfg) * 100),
            cooldowns: cd,
          };
        });
      const offs = this.officersHere(cs.cityId, now, characterId, r);
      return {
        serverTime: now,
        gov: this.strat.govView(r, now),
        member: !!mem,
        kinds: INTRIGUES.map((k) => ({ id: k, name: INTRIGUE_NAMES[k], hint: INTRIGUE_HINTS[k] })),
        gold: intrigueGold(r.level, cfg),
        points: cfg.strategy.intrigue.points,
        intelPoints: cfg.strategy.intrigue.intelPoints,
        targets,
        officers: offs,
        here: here.id,
      };
    });
  }

  // ------------------------------------------------------------ 情報

  intel(characterId: string, cityId: string, key?: string) {
    this.g.run(characterId, key, () => {
      const cfg = this.g.cfg;
      const r = this.g.loadChar(characterId);
      this.g.requireInCity(r);
      this.g.settleTravel(characterId);
      if (!cityById.has(cityId)) throw new GameError('BAD_CITY', '找不到這座城池', 404);
      this.strat.spendGov(characterId, cfg.strategy.intrigue.intelPoints);
      const exp = this.g.now() + (cfg.strategy.intrigue.intelMinutes * 60_000) / Math.max(0.0001, cfg.gameSpeed);
      this.g.db.prepare('INSERT INTO intel (character_id, city_id, expires_at) VALUES (?, ?, ?) ON CONFLICT(character_id, city_id) DO UPDATE SET expires_at = excluded.expires_at').run(characterId, cityId, exp);
      return { ok: true };
    });
    return { view: this.view(characterId), character: this.g.getOverview(characterId) };
  }

  // ------------------------------------------------------------ 謀略

  scheme(characterId: string, kind: string, targetCityId: string, key?: string) {
    if (!(INTRIGUES as readonly string[]).includes(kind)) throw new GameError('BAD_KIND', '未知的謀略');
    const k = kind as Intrigue;
    const outcome = this.g.run(characterId, key, () => {
      const cfg = this.g.cfg;
      const I = cfg.strategy.intrigue;
      const r = this.g.loadChar(characterId);
      this.g.requireInCity(r);
      this.g.settleTravel(characterId);
      const m = this.strat.membership(characterId);
      if (!m) throw new GameError('NOT_IN_FACTION', '要先仕官才能用謀略');
      const here = cityById.get(this.g.loadChar(characterId).city_id)!;
      const target = cityById.get(targetCityId);
      if (!target) throw new GameError('BAD_CITY', '找不到這座城池', 404);
      if (target.id !== here.id && !here.neighbors.includes(target.id)) throw new GameError('TOO_FAR', '只能對所在或相鄰的城池施展謀略');
      const row = this.strat.settle(target.id);
      if (row.faction_id === m.faction_id) throw new GameError('OWN_CITY', '不能對自己人的城池用謀略');
      const now = this.g.now();
      const cd = this.g.db.prepare('SELECT at FROM intrigue_cd WHERE city_id = ? AND kind = ?').get(target.id, k) as Row | undefined;
      if (cd && now - cd.at < this.cooldownMs()) throw new GameError('COOLDOWN', '那座城剛被人用過這招,守軍有了戒備');
      this.strat.spendGov(characterId, I.points);
      const gold = intrigueGold(r.level, cfg);
      const pay = this.g.db.prepare('UPDATE characters SET gold = gold - ? WHERE id = ? AND gold >= ?').run(gold, characterId, gold);
      if (Number(pay.changes) !== 1) throw new GameError('NOT_ENOUGH_GOLD', `金幣不足,謀略需要 ${gold} 金幣`);
      this.g.db.prepare('INSERT INTO intrigue_cd (city_id, kind, at) VALUES (?, ?, ?) ON CONFLICT(city_id, kind) DO UPDATE SET at = excluded.at').run(target.id, k, now);
      const rng = createRng(this.g.seedSource());
      const chance = intrigueChance(this.strat.effectiveAttrs(characterId).int, toState(row), cfg);
      const ok = rng.chance(chance);
      let amount = 0;
      if (ok) {
        amount = intrigueEffect(k, rng, cfg);
        if (k === 'rumor') this.g.db.prepare('UPDATE city_state SET loyalty = MAX(0, loyalty - ?) WHERE city_id = ?').run(amount, target.id);
        else if (k === 'arson') this.g.db.prepare('UPDATE city_state SET food = CAST(food * ? AS INTEGER) WHERE city_id = ?').run(1 - amount, target.id);
        else this.g.db.prepare('UPDATE city_state SET training = MAX(?, training - ?) WHERE city_id = ?').run(cfg.strategy.minTraining, amount, target.id);
        this.g.db.prepare('UPDATE faction_members SET contribution = contribution + ? WHERE character_id = ?').run(I.contribution, characterId);
        this.g.addFeed('intrigue', k === 'rumor' ? `${target.name}城中流言四起,民心浮動。` : k === 'arson' ? `${target.name}的糧倉夜裡起火!` : `${target.name}的軍中傳出不和的消息。`);
        this.g.events.emit({ type: 'IntrigueDone', characterId });
      } else {
        // 失手被抓:受傷,但不會死
        const live = this.g.liveState(this.g.loadChar(characterId), this.g.equippedOf(this.g.loadItems(characterId)), now);
        const hp = Math.max(1, Math.floor(live.hp.hp - live.max * I.failHpPct));
        this.g.db.prepare('UPDATE characters SET hp = ?, hp_updated_at = ? WHERE id = ?').run(hp, now, characterId);
      }
      return { kind: k, success: ok, amount: Math.round(amount * 100) / 100, chance: Math.round(chance * 100), cost: gold, target: target.name };
    });
    return { outcome, view: this.view(characterId), character: this.g.getOverview(characterId) };
  }

  // ------------------------------------------------------------ 挖角

  private officerRows(): Map<string, Row> {
    return new Map((this.g.db.prepare('SELECT * FROM officers').all() as Row[]).map((x) => [x.id as string, x]));
  }

  seed(): void {
    const ins = this.g.db.prepare('INSERT OR IGNORE INTO officers (id, city_id, available_at) VALUES (?, ?, 0)');
    for (const o of officers) ins.run(o.id, o.city);
  }

  private officersHere(cityId: string, now: number, characterId: string, r: Row) {
    const cfg = this.g.cfg;
    const attrs = this.strat.effectiveAttrs(characterId);
    const idx = this.strat.rankIdxOf(characterId);
    const chance = Math.round(poachChance(attrs.cha, idx, cfg) * 100);
    return this.strat.officersAt(cityId, now).map((o) => ({
      ...o,
      gradeName: { C: '庸才', B: '良才', A: '英才', S: '奇才' }[o.grade as 'C' | 'B' | 'A' | 'S'],
      cost: poachCost(o.level, cfg.strategy.poach.gradeCost[o.grade as 'C' | 'B' | 'A' | 'S'], cfg),
      chance,
      joinLevel: Math.min(o.level, r.level),
    }));
  }

  poach(characterId: string, officerId: string, key?: string) {
    const outcome = this.g.run(characterId, key, () => {
      const cfg = this.g.cfg;
      const P = cfg.strategy.poach;
      const r = this.g.loadChar(characterId);
      this.g.requireInCity(r);
      this.g.settleTravel(characterId);
      const def = officerById.get(officerId);
      if (!def) throw new GameError('NOT_FOUND', '找不到這位武將', 404);
      const now = this.g.now();
      const here = this.g.loadChar(characterId).city_id;
      const row = this.officerRows().get(officerId);
      const where = row?.city_id ?? def.city;
      if (where !== here || (row?.available_at ?? 0) > now) throw new GameError('NOT_HERE', '這位武將現在不在這裡');
      if (r.level < cfg.mercenary.minLevel) throw new GameError('LOCKED', `需要等級 ${cfg.mercenary.minLevel}`);
      const count = (this.g.db.prepare('SELECT COUNT(*) AS n FROM mercenaries WHERE character_id = ?').get(characterId) as { n: number }).n;
      const cap = cfg.mercenary.maxRoster + (r.roster_bonus as number);
      if (count >= cap) throw new GameError('ROSTER_FULL', `最多只能帶 ${cap} 名部將`);
      this.strat.spendGov(characterId, P.points);
      const cost = poachCost(def.level, P.gradeCost[def.grade], cfg);
      const pay = this.g.db.prepare('UPDATE characters SET gold = gold - ? WHERE id = ? AND gold >= ?').run(cost, characterId, cost);
      if (Number(pay.changes) !== 1) throw new GameError('NOT_ENOUGH_GOLD', `金幣不足,需要 ${cost} 金幣`);
      const rng = createRng(this.g.seedSource());
      const chance = poachChance(this.strat.effectiveAttrs(characterId).cha, this.strat.rankIdxOf(characterId), cfg);
      const ok = rng.chance(chance);
      if (ok) {
        // 條件更新:同一位武將同一時間只能被一個人挖走
        const claim = this.g.db
          .prepare('UPDATE officers SET available_at = ?, city_id = ? WHERE id = ? AND city_id = ? AND available_at <= ?')
          .run(now + (P.absentHours * 3_600_000) / Math.max(0.0001, cfg.gameSpeed), def.city, officerId, here, now);
        if (Number(claim.changes) !== 1) throw new GameError('GONE', '這位武將剛被別人請走了', 409);
        this.g.db
          .prepare('INSERT INTO mercenaries (id, character_id, name, role, level, exp, priority, recruited_at, grade) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)')
          .run(randomUUID(), characterId, def.name, def.role, Math.min(def.level, r.level), def.role === 'dps' ? 'weakest' : 'random', now, def.grade);
        this.g.addFeed('poach', `${def.name}離開了${cityById.get(here)!.name},投效了新的主人。`);
        this.g.events.emit({ type: 'OfficerRecruited', characterId });
      } else {
        // 失敗:退回一部分禮金
        const refund = Math.floor(cost * (1 - P.failLossFrac));
        this.g.db.prepare('UPDATE characters SET gold = gold + ? WHERE id = ?').run(refund, characterId);
      }
      return { success: ok, chance: Math.round(chance * 100), cost, name: def.name, lost: ok ? cost : cost - Math.floor(cost * (1 - P.failLossFrac)) };
    });
    return { outcome, view: this.view(characterId), character: this.g.getOverview(characterId) };
  }
}
