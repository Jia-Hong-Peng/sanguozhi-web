import { hops, travelCost, travelMs } from '@sgz/core';
import { cities, cityGraph, playableCityIds } from '@sgz/data';
import { GameError } from './errors';
import type { Game } from './game';

/** 馬廄:在城池之間移動。花金幣與時間。 */
export class TravelService {
  constructor(private readonly g: Game) {}

  getWorld(characterId: string) {
    const r = this.g.loadChar(characterId);
    const now = this.g.now();
    const cs = this.g.cityState(r, now);
    const here = cities.find((c) => c.id === cs.cityId)!;
    return {
      serverTime: now,
      current: { id: here.id, name: here.name },
      traveling: cs.traveling
        ? { to: cs.to!, toName: cities.find((c) => c.id === cs.to)?.name ?? '', arrivesAt: cs.arrivesAt! }
        : null,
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
      return { ok: true };
    });
    return { world: this.getWorld(characterId), character: this.g.getOverview(characterId) };
  }
}
