import { randomUUID } from 'node:crypto';
import { hops, travelCost, travelMs } from '@sgz/core';
import { cities, cityGraph, playableCityIds, startCityId } from '@sgz/data';
import { GameError } from './errors';
import type { Game } from './game';

const cityName = (id: string): string => cities.find((c) => c.id === id)?.name ?? id;
type Row = Record<string, any>;

/** 馬廄:在城池之間移動。花金幣與時間。記錄行程日誌與家鄉。 */
export class TravelService {
  constructor(private readonly g: Game) {}

  getWorld(characterId: string) {
    const r = this.g.loadChar(characterId);
    const now = this.g.now();
    const cs = this.g.cityState(r, now);
    const here = cities.find((c) => c.id === cs.cityId)!;
    const C = this.g.cfg.city;
    const home = this.homeOf(r);
    const homeReadyAt = r.home_set_at ? r.home_set_at + (C.homeCooldownHours * 3_600_000) / Math.max(0.0001, this.g.cfg.gameSpeed) : 0;
    const cur = cs.traveling
      ? (this.g.db.prepare("SELECT depart_at FROM travel_log WHERE character_id = ? AND kind = 'travel' AND arrive_at = ? ORDER BY depart_at DESC LIMIT 1").get(characterId, cs.arrivesAt) as Row | undefined)
      : undefined;
    return {
      serverTime: now,
      current: { id: here.id, name: here.name },
      traveling: cs.traveling
        ? { from: r.city_id as string, to: cs.to!, toName: cities.find((c) => c.id === cs.to)?.name ?? '', departAt: (cur?.depart_at as number | undefined) ?? now, arrivesAt: cs.arrivesAt! }
        : null,
      born: { id: startCityId, name: cityName(startCityId), at: r.created_at as number },
      home: {
        id: home,
        name: cityName(home),
        changeCost: C.homeGoldPerLevel * r.level,
        readyAt: homeReadyAt,
        restBonusPct: Math.round(C.homeRestBonus * 100),
      },
      log: this.log(characterId),
      traffic: this.traffic(characterId),
      cities: cities
        .filter((c) => playableCityIds.has(c.id))
        .map((c) => {
          const h = hops(cs.cityId, c.id, cityGraph);
          const cost = h && h > 0 ? travelCost(h, r.level, this.g.cfg) : 0;
          return {
            id: c.id,
            name: c.name,
            description: c.description,
            neighbors: c.neighbors.filter((n) => playableCityIds.has(n)),
            current: c.id === cs.cityId,
            hops: h,
            cost,
            travelMs: h && h > 0 ? travelMs(h, this.g.cfg) : 0,
            canAfford: r.gold >= cost,
            regions: c.regions.map((x) => ({ id: x.id, name: x.name, unlockLevel: x.unlockLevel })),
          };
        }),
    };
  }

  /** 家鄉:沒設定過就是出生地。 */
  homeOf(r: Row): string {
    const h = r.home_city as string | null;
    return h && playableCityIds.has(h) ? h : startCityId;
  }

  private logRow(x: Row, now: number) {
    return {
      id: x.id as string,
      kind: x.kind as 'travel' | 'home',
      from: x.from_city as string,
      fromName: cityName(x.from_city),
      to: x.to_city as string,
      toName: cityName(x.to_city),
      departAt: x.depart_at as number,
      arriveAt: x.arrive_at as number,
      cost: x.cost as number,
      arrived: now >= (x.arrive_at as number),
    };
  }

  /** 我的行程日誌(新的在前)。 */
  log(characterId: string, limit = this.g.cfg.city.logShow) {
    const now = this.g.now();
    return (this.g.db.prepare('SELECT * FROM travel_log WHERE character_id = ? ORDER BY depart_at DESC, rowid DESC LIMIT ?').all(characterId, limit) as Row[]).map((x) => this.logRow(x, now));
  }

  /** 天下動態:最近其他玩家的移動。 */
  traffic(characterId: string, limit = 15) {
    const now = this.g.now();
    return (
      this.g.db
        .prepare("SELECT l.*, c.name AS who FROM travel_log l JOIN characters c ON c.id = l.character_id WHERE l.kind = 'travel' AND l.character_id != ? ORDER BY l.depart_at DESC, l.rowid DESC LIMIT ?")
        .all(characterId, limit) as Row[]
    ).map((x) => ({ ...this.logRow(x, now), who: x.who as string }));
  }

  /** 這座城最近的進出(有人從這裡出發,或前往這裡)。 */
  cityTraffic(cityId: string, limit = 8) {
    const now = this.g.now();
    return (
      this.g.db
        .prepare("SELECT l.*, c.name AS who FROM travel_log l JOIN characters c ON c.id = l.character_id WHERE l.kind = 'travel' AND (l.from_city = ? OR l.to_city = ?) ORDER BY l.depart_at DESC, l.rowid DESC LIMIT ?")
        .all(cityId, cityId, limit) as Row[]
    ).map((x) => ({ ...this.logRow(x, now), who: x.who as string }));
  }

  /** 在目前所在的城定居(改家鄉)。要花金幣,有冷卻。 */
  setHome(characterId: string, key?: string) {
    this.g.run(characterId, key, () => {
      this.g.settleTravel(characterId);
      const r = this.g.loadChar(characterId);
      const cityId = this.g.requireInCity(r);
      const C = this.g.cfg.city;
      if (!playableCityIds.has(cityId)) throw new GameError('BAD_CITY', '這裡不能定居', 400);
      if (this.homeOf(r) === cityId) throw new GameError('ALREADY_HOME', '這裡已經是你的家了');
      const now = this.g.now();
      const ready = r.home_set_at ? r.home_set_at + (C.homeCooldownHours * 3_600_000) / Math.max(0.0001, this.g.cfg.gameSpeed) : 0;
      if (now < ready) throw new GameError('COOLDOWN', '剛搬過家,還不能再搬');
      const cost = C.homeGoldPerLevel * r.level;
      const upd = this.g.db
        .prepare('UPDATE characters SET gold = gold - ?, home_city = ?, home_set_at = ? WHERE id = ? AND gold >= ?')
        .run(cost, cityId, now, characterId, cost);
      if (Number(upd.changes) !== 1) throw new GameError('NOT_ENOUGH_GOLD', `金幣不足,需要 ${cost} 金幣`);
      this.g.db
        .prepare("INSERT INTO travel_log (id, character_id, kind, from_city, to_city, depart_at, arrive_at, cost) VALUES (?, ?, 'home', ?, ?, ?, ?, ?)")
        .run(randomUUID(), characterId, this.homeOf(r), cityId, now, now, cost);
      return { ok: true };
    });
    return { world: this.getWorld(characterId), character: this.g.getOverview(characterId) };
  }

  travel(characterId: string, toId: string, key?: string) {
    const to = cities.find((c) => c.id === toId);
    if (!to || !playableCityIds.has(to.id)) throw new GameError('BAD_CITY', '無法前往這座城池', 404);
    this.g.run(characterId, key, () => {
      this.g.settleTravel(characterId);
      const r = this.g.loadChar(characterId);
      if (r.travel_to) throw new GameError('TRAVELING', '正在旅途中');
      if (r.city_id === toId) throw new GameError('ALREADY_THERE', '你已經在這座城裡了');
      const h = hops(r.city_id, toId, cityGraph);
      if (h === null) throw new GameError('NO_ROUTE', '沒有路可以到那裡');
      const cost = travelCost(h, r.level, this.g.cfg);
      const arrives = this.g.now() + travelMs(h, this.g.cfg);
      const res = this.g.db
        .prepare('UPDATE characters SET gold = gold - ?, travel_to = ?, travel_arrives_at = ?, act_kind = NULL, act_city = NULL, act_started_at = NULL, act_ends_at = NULL, act_hours = NULL WHERE id = ? AND gold >= ? AND travel_to IS NULL')
        .run(cost, toId, arrives, characterId, cost);
      if (Number(res.changes) !== 1) throw new GameError('NOT_ENOUGH_GOLD', `金幣不足,需要 ${cost} 金幣`);
      this.g.db
        .prepare("INSERT INTO travel_log (id, character_id, kind, from_city, to_city, depart_at, arrive_at, cost) VALUES (?, ?, 'travel', ?, ?, ?, ?, ?)")
        .run(randomUUID(), characterId, r.city_id, toId, this.g.now(), arrives, cost);
      return { ok: true };
    });
    return { world: this.getWorld(characterId), character: this.g.getOverview(characterId) };
  }
}
