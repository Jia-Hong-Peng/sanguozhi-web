import { buildMercenaryUnit, goldPerFight, regenExpeditionPoints } from '@sgz/core';
import { cities, startCityId } from '@sgz/data';
import { GameError } from './errors';
import type { Game } from './game';
import type { MercenaryService } from './mercenaries';

type Row = Record<string, any>;
const cityName = (id: string): string => cities.find((c) => c.id === id)?.name ?? id;

/** 醫館與客棧:在城裡花金幣補血。 */
export class CareService {
  constructor(
    private readonly g: Game,
    private readonly mercs: MercenaryService,
  ) {}

  /** 關隘進行中時,隊伍裡各部將的生命與各檔位的治療量(生命只存在關隘進行中)。 */
  private party(characterId: string, fight: number, discount: number) {
    const run = this.g.db.prepare('SELECT party FROM dungeon_runs WHERE character_id = ?').get(characterId) as Row | undefined;
    if (!run) return null;
    const saved = JSON.parse(run.party as string) as Array<{ mercId: string; hp: number }>;
    const roster = new Map(this.mercs.loadMercs(characterId).map((m) => [m.id, m]));
    const equipment = this.mercs.mercEquipment(characterId);
    const C = this.g.cfg.care;
    const members = saved.flatMap((p) => {
      const m = roster.get(p.mercId);
      if (!m) return [];
      return [{ mercId: p.mercId, name: m.name, hp: Math.round(p.hp), maxHp: buildMercenaryUnit(m, equipment.get(m.id) ?? {}, this.g.cfg).maxHp }];
    });
    const steps = C.clinicSteps.map((pct) => {
      let heal = 0;
      let cost = 0;
      for (const u of members) {
        const h = Math.max(0, Math.min(u.maxHp, Math.round(u.maxHp * pct)) - u.hp);
        heal += h;
        cost += (h / u.maxHp) * fight * C.partyGoldFights;
      }
      return { pct, heal, cost: heal > 0 ? this.g.discounted(Math.max(1, Math.round(cost)), discount) : 0 };
    });
    return { members, steps };
  }

  private innCooldownMs(): number {
    return (this.g.cfg.care.innCooldownMinutes * 60_000) / Math.max(0.0001, this.g.cfg.gameSpeed);
  }

  private state(r: Row, now: number) {
    const live = this.g.liveState(r, this.g.equippedOf(this.g.loadItems(r.id as string)), now);
    const C = this.g.cfg.care;
    const fight = goldPerFight(r.level as number, this.g.cfg);
    const cityId = r.city_id as string;
    const discount = this.g.rankPerks(r.id as string, r.city_id as string).discount;
    const atHome = (r.home_city ? r.home_city === cityId : cityId === startCityId) as boolean;
    const missing = Math.max(0, live.max - live.hp.hp);
    const clinic = C.clinicSteps.map((pct) => {
      const heal = Math.max(0, Math.min(live.max, Math.round(live.max * pct)) - Math.round(live.hp.hp));
      const cost = heal <= 0 ? 0 : this.g.discounted(Math.max(1, Math.round((heal / live.max) * fight * C.clinicGoldFights)), discount);
      return { pct, heal, cost };
    });
    const innHeal = Math.min(missing, Math.round(live.max * C.innHealPct));
    const innCost = atHome ? 0 : this.g.discounted(Math.max(1, Math.round(fight * C.innGoldFights)), discount);
    const innReadyAt = r.inn_at ? (r.inn_at as number) + this.innCooldownMs() : 0;
    return { live, clinic, innHeal, innCost, atHome, innReadyAt, cityId, discount };
  }

  view(characterId: string) {
    return this.g.run(characterId, undefined, () => {
      this.g.settleTravel(characterId);
      const r = this.g.loadChar(characterId);
      const now = this.g.now();
      const s = this.state(r, now);
      return {
        serverTime: now,
        city: r.travel_to ? null : cityName(s.cityId),
        hp: Math.round(s.live.hp.hp),
        maxHp: s.live.max,
        gold: r.gold as number,
        clinic: s.clinic,
        discount: s.discount,
        party: this.party(characterId, goldPerFight(r.level as number, this.g.cfg), this.g.rankPerks(characterId, r.city_id as string).discount),
        inn: {
          cost: s.innCost,
          free: s.atHome,
          heal: s.innHeal,
          ap: this.g.cfg.care.innApRestore,
          msLeft: Math.max(0, s.innReadyAt - now),
        },
      };
    });
  }

  clinic(characterId: string, pct: number, key?: string) {
    this.g.run(characterId, key, () => {
      this.g.settleTravel(characterId);
      const r = this.g.loadChar(characterId);
      this.g.requireInCity(r);
      const now = this.g.now();
      const s = this.state(r, now);
      const step = s.clinic.find((c) => c.pct === pct);
      if (!step) throw new GameError('BAD_REQUEST', '沒有這個療程', 400);
      if (step.heal <= 0) throw new GameError('HP_FULL', '你的傷勢不需要這個療程');
      const pay = this.g.db.prepare('UPDATE characters SET gold = gold - ? WHERE id = ? AND gold >= ?').run(step.cost, characterId, step.cost);
      if (Number(pay.changes) !== 1) throw new GameError('NOT_ENOUGH_GOLD', `金幣不足(需要 ${step.cost})`);
      const hp = Math.min(s.live.max, s.live.hp.hp + step.heal);
      this.g.db
        .prepare('UPDATE characters SET hp = ?, hp_updated_at = ?, exp_points = ?, exp_points_updated_at = ? WHERE id = ?')
        .run(hp, now, s.live.ap.points, s.live.ap.updatedAt, characterId);
      return { ok: true };
    });
    return { ...this.view(characterId), character: this.g.getOverview(characterId) };
  }

  /** 醫館治療關隘中的部將。 */
  clinicParty(characterId: string, pct: number, key?: string) {
    this.g.run(characterId, key, () => {
      this.g.settleTravel(characterId);
      const r = this.g.loadChar(characterId);
      this.g.requireInCity(r);
      const p = this.party(characterId, goldPerFight(r.level as number, this.g.cfg), this.g.rankPerks(characterId, r.city_id as string).discount);
      if (!p) throw new GameError('NO_RUN', '部將只有在關隘中才會受傷');
      const step = p.steps.find((c) => c.pct === pct);
      if (!step) throw new GameError('BAD_REQUEST', '沒有這個療程', 400);
      if (step.heal <= 0) throw new GameError('HP_FULL', '部將的傷勢不需要這個療程');
      const pay = this.g.db.prepare('UPDATE characters SET gold = gold - ? WHERE id = ? AND gold >= ?').run(step.cost, characterId, step.cost);
      if (Number(pay.changes) !== 1) throw new GameError('NOT_ENOUGH_GOLD', `金幣不足(需要 ${step.cost})`);
      const hpById = new Map(p.members.map((u) => [u.mercId, Math.max(u.hp, Math.round(u.maxHp * pct))]));
      const saved = JSON.parse((this.g.db.prepare('SELECT party FROM dungeon_runs WHERE character_id = ?').get(characterId) as Row).party as string) as Array<{ mercId: string; hp: number }>;
      const next = saved.map((x) => ({ mercId: x.mercId, hp: hpById.get(x.mercId) ?? x.hp }));
      this.g.db.prepare('UPDATE dungeon_runs SET party = ? WHERE character_id = ?').run(JSON.stringify(next), characterId);
      return { ok: true };
    });
    return { ...this.view(characterId), character: this.g.getOverview(characterId) };
  }

  inn(characterId: string, key?: string) {
    this.g.run(characterId, key, () => {
      this.g.settleTravel(characterId);
      const r = this.g.loadChar(characterId);
      this.g.requireInCity(r);
      const now = this.g.now();
      const s = this.state(r, now);
      if (s.innReadyAt > now) throw new GameError('INN_COOLDOWN', '剛住過一晚,稍後再來');
      const C = this.g.cfg.care;
      const apMax = this.g.cfg.points.action.max;
      const ap = regenExpeditionPoints({ points: s.live.ap.points, updatedAt: s.live.ap.updatedAt }, now, this.g.cfg);
      const apPoints = Math.min(apMax, ap.points + C.innApRestore);
      if (s.innHeal <= 0 && apPoints <= ap.points) throw new GameError('HP_FULL', '你精神飽滿,不需要住宿');
      if (s.innCost > 0) {
        const pay = this.g.db.prepare('UPDATE characters SET gold = gold - ? WHERE id = ? AND gold >= ?').run(s.innCost, characterId, s.innCost);
        if (Number(pay.changes) !== 1) throw new GameError('NOT_ENOUGH_GOLD', `金幣不足(需要 ${s.innCost})`);
      }
      const hp = Math.min(s.live.max, s.live.hp.hp + s.innHeal);
      this.g.db
        .prepare('UPDATE characters SET hp = ?, hp_updated_at = ?, exp_points = ?, exp_points_updated_at = ?, inn_at = ? WHERE id = ?')
        .run(hp, now, apPoints, apPoints >= apMax ? now : ap.updatedAt, now, characterId);
      return { ok: true };
    });
    return { ...this.view(characterId), character: this.g.getOverview(characterId) };
  }
}
