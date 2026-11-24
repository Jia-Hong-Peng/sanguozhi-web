import {
  ACTIVITIES,
  ACTIVITY_DOING,
  ACTIVITY_HINTS,
  ACTIVITY_NAMES,
  activityMs,
  activityReward,
  npcSays,
  npcSpot,
  rankIndex,
  rankName,
  type Activity,
} from '@sgz/core';
import { cities, classById, factionById, npcChatter, npcs, playableCityIds, startCityId } from '@sgz/data';
import { GameError } from './errors';
import type { Game } from './game';
import type { CitySocialService } from './citysocial';
import type { StrategyService } from './strategy';
import type { HistoryService } from './history';
import type { StoryQuestService } from './storyquests';
import type { TravelService } from './travel';
import type { BondService } from './bonds';
import type { EncounterService, EncounterView } from './encounters';
import type { ChronicleService } from './chronicle';

type Row = Record<string, any>;
const cityById = new Map(cities.map((c) => [c.id, c]));
const isActivity = (k: string): k is Activity => (ACTIVITIES as readonly string[]).includes(k);

/**
 * 城中:同城的武將與自己的行程安排。
 * 行程用絕對時間記在角色身上(不用排程器),時間到了玩家按「回報」才結算;
 * 離開城池(出發旅行)會取消行程。
 */
export class CityLifeService {
  constructor(
    private readonly g: Game,
    private readonly strat: StrategyService,
    private readonly social?: CitySocialService,
    private readonly travel?: TravelService,
    private readonly history?: HistoryService,
    private readonly story?: StoryQuestService,
    private readonly bonds?: BondService,
    private readonly enc?: EncounterService,
    private readonly chron?: ChronicleService,
  ) {}

  private playable = [...playableCityIds];

  /** 這位角色目前的行程(已過期但尚未回報的也算),不在城裡或沒有則為 null。 */
  private myActivity(r: Row, now: number) {
    if (!r.act_kind || r.act_ends_at == null) return null;
    const kind = r.act_kind as Activity;
    const total = (r.act_ends_at as number) - (r.act_started_at as number);
    return {
      kind,
      name: ACTIVITY_NAMES[kind],
      hours: r.act_hours as number,
      startedAt: r.act_started_at as number,
      endsAt: r.act_ends_at as number,
      done: now >= r.act_ends_at,
      progress: total <= 0 ? 1 : Math.max(0, Math.min(1, (now - r.act_started_at) / total)),
    };
  }

  /** 同城的武將名冊:真人、江湖客(NPC)、城裡的在野武將。 */
  roster(cityId: string, now: number, selfId: string) {
    const cfg = this.g.cfg;
    const rows = this.g.db
      .prepare(
        `SELECT c.id, c.name, c.level, c.fame, c.class_id, c.act_kind, c.act_ends_at, c.act_city, c.gender,
                m.faction_id, m.contribution, g.name AS guild_name
         FROM characters c
         LEFT JOIN faction_members m ON m.character_id = c.id
         LEFT JOIN guild_members gm ON gm.character_id = c.id
         LEFT JOIN guilds g ON g.id = gm.guild_id
         WHERE c.is_npc = 0
           AND ((c.travel_to IS NULL AND c.city_id = ?) OR (c.travel_to = ? AND c.travel_arrives_at <= ?))
         ORDER BY c.level DESC, c.fame DESC LIMIT ?`,
      )
      .all(cityId, cityId, now, cfg.city.rosterMax) as Row[];
    const players = rows.map((p) => {
      const doing = p.act_kind && p.act_city === cityId && p.act_ends_at != null ? (p.act_kind as Activity) : null;
      return {
        id: p.id as string,
        name: p.name as string,
        level: p.level as number,
        fame: p.fame as number,
        className: p.class_id ? (classById.get(p.class_id)?.name ?? null) : null,
        faction: p.faction_id ? this.g.factionName(p.faction_id) : null,
        rank: p.faction_id ? rankName(rankIndex(p.contribution as number, cfg), cfg) : null,
        guild: (p.guild_name as string | null) ?? null,
        npc: false,
        me: p.id === selfId,
        doing: doing ? (now >= (p.act_ends_at as number) ? '剛忙完一件事' : ACTIVITY_DOING[doing]) : '閒逛',
        activity: doing && now < (p.act_ends_at as number) ? doing : null,
        busyUntil: doing && now < (p.act_ends_at as number) ? (p.act_ends_at as number) : null,
        says: null as string | null,
        figure: false,
        courtesy: null as string | null,
        camp: null as string | null,
      };
    });
    const hours = ((now - this.g.worldEpoch()) / 3_600_000) * cfg.gameSpeed;
    const wanderers = (this.g.db.prepare('SELECT name, level, fame FROM characters WHERE is_npc = 1').all() as Row[])
      .map((n) => {
        const d = npcs.find((x) => x.name === n.name);
        const spot = npcSpot(n.name as string, hours, this.playable, cfg);
        return { n, d, spot };
      })
      .filter((x) => x.spot.cityId === cityId)
      .map(({ n, d, spot }) => ({
        id: `npc:${n.name}`,
        name: n.name as string,
        level: n.level as number,
        fame: n.fame as number,
        className: null as string | null,
        faction: null as string | null,
        rank: null as string | null,
        guild: d?.guild ? ((this.g.db.prepare('SELECT name FROM guilds WHERE id = ?').get(d.guild) as Row | undefined)?.name ?? null) : null,
        npc: true,
        me: false,
        doing: ACTIVITY_DOING[spot.activity],
        activity: spot.activity as Activity | null,
        busyUntil: null as number | null,
        says: npcSays(n.name as string, hours, npcChatter[d?.voice ?? 'calm'], cfg) as string | null,
        figure: false,
        courtesy: null as string | null,
        camp: null as string | null,
      }));
    const legends = (this.history?.figuresAt(cityId) ?? []).map((d) => {
      const card = this.history!.figure(d.id).card!;
      return {
        id: `fig:${d.id}`,
        name: d.name,
        level: d.level,
        fame: 0,
        className: card.roleName as string | null,
        faction: null as string | null,
        rank: null as string | null,
        guild: card.campName as string | null,
        npc: false,
        me: false,
        doing: card.doing,
        activity: null as Activity | null,
        busyUntil: null as number | null,
        says: this.history!.says(d) as string | null,
        figure: true,
        courtesy: (d.courtesy || null) as string | null,
        camp: card.camp as string | null,
        bond: this.bonds ? this.bonds.state(selfId, d) : null,
      };
    });
    return [...legends, ...players, ...wanderers].sort((a, b) => b.level - a.level);
  }

  /** 此刻在這座城的江湖客名字(切磋用)。 */
  npcHere(cityId: string): Set<string> {
    const hours = ((this.g.now() - this.g.worldEpoch()) / 3_600_000) * this.g.cfg.gameSpeed;
    const out = new Set<string>();
    for (const n of this.g.db.prepare('SELECT name FROM characters WHERE is_npc = 1').all() as Row[]) {
      if (npcSpot(n.name as string, hours, this.playable, this.g.cfg).cityId === cityId) out.add(n.name as string);
    }
    return out;
  }

  /** 同城每位對手還要多久才能再切磋(毫秒,0 = 可以)。 */
  private sparCooldowns(characterId: string, cityId: string, now: number): Record<string, number> {
    if (!this.social) return {};
    const out: Record<string, number> = {};
    for (const x of this.roster(cityId, now, characterId)) {
      if (x.me) continue;
      out[x.id] = x.npc ? this.social.sparReadyIn(characterId, null, x.name) : this.social.sparReadyIn(characterId, x.id, x.name);
    }
    return out;
  }

  /** 「城中」總覽:這座城、同城武將、在野名士、我的行程。 */
  view(characterId: string) {
    return this.g.run(characterId, undefined, () => {
      this.g.settleTravel(characterId);
      const cfg = this.g.cfg;
      const r = this.g.loadChar(characterId);
      const now = this.g.now();
      const cs = this.g.cityState(r, now);
      const cityId = cs.cityId;
      const c = cityById.get(cityId)!;
      const mem = this.strat.membership(characterId);
      const row = this.strat.settle(cityId);
      const faction = factionById.get(row.faction_id)!;
      const own = !!mem && mem.faction_id === row.faction_id;
      const equipped = this.g.equippedOf(this.g.loadItems(characterId));
      const live = this.g.liveState(r, equipped, now);
      const act = cs.traveling ? null : this.myActivity(r, now);
      const mine = act && r.act_city === cityId ? act : null;
      const heading = (this.g.db
        .prepare('SELECT COUNT(*) AS n FROM characters WHERE is_npc = 0 AND travel_to = ? AND travel_arrives_at > ?')
        .get(cityId, now) as { n: number }).n;
      const hours = cfg.city.durationsHours;
      return {
        serverTime: now,
        traveling: cs.traveling,
        city: {
          id: c.id,
          name: c.name,
          description: c.description,
          size: c.size,
          faction: { id: faction.id, name: this.g.factionName(faction.id), color: faction.color },
          own,
          troops: row.troops,
          loyalty: Math.round(row.loyalty),
          defense: Math.round(row.defense),
        },
        roster: this.roster(cityId, now, characterId),
        chat: this.social && !cs.traveling ? this.social.messages(cityId, characterId) : [],
        companion: this.social ? this.social.companionView(characterId, cityId) : null,
        spar: this.social ? { left: this.social.sparsLeft(characterId), history: this.social.history(characterId), cooldowns: this.sparCooldowns(characterId, cityId, now) } : null,
        heading,
        storyOffers: this.story && !cs.traveling ? this.story.offersAt(characterId, cityId) : [],
        consult: this.bonds && !cs.traveling ? this.bonds.consultBonus(characterId, cityId) : null,
        encounters: this.enc ? { recent: this.enc.recent(characterId), left: this.enc.left(characterId) } : null,
        chronicle: this.chron ? this.chron.forCity(cityId) : [],
        isHome: (r.home_city ?? startCityId) === cityId,
        traffic: this.travel ? this.travel.cityTraffic(cityId) : [],
        officers: this.strat.officersAt(cityId, now),
        me: {
          rank: mem ? rankName(rankIndex(mem.contribution, cfg), cfg) : null,
          faction: mem ? this.g.factionName(mem.faction_id) : null,
          hp: Math.round(live.hp.hp),
          maxHp: live.max,
          activity: mine,
        },
        activities: ACTIVITIES.map((k) => {
          let block: string | null = null;
          if (cs.traveling) block = '旅途中';
          else if (k === 'patrol' && !own) block = '要在自己勢力的城池才能巡視';
          const preview = Object.fromEntries(
            hours.map((h) => {
              const rw = activityReward(k, h, r.level, live.attrs.cha.effective, live.max, cfg);
              return [h, rw];
            }),
          );
          return { id: k, name: ACTIVITY_NAMES[k], hint: ACTIVITY_HINTS[k], block, minHours: k === 'gossip' ? cfg.city.gossipMinHours : hours[0]!, preview };
        }),
        durations: hours.map((h) => ({ hours: h, ms: activityMs(h, cfg) })),
      };
    });
  }

  /** 安排一件事。一次只能做一件。 */
  start(characterId: string, kindRaw: string, hours: number, key?: string) {
    if (!isActivity(kindRaw)) throw new GameError('BAD_ACTIVITY', '未知的行程', 404);
    const kind = kindRaw;
    this.g.run(characterId, key, () => {
      const cfg = this.g.cfg;
      if (!cfg.city.durationsHours.includes(hours)) throw new GameError('BAD_DURATION', '時間不對');
      this.g.settleTravel(characterId);
      const r = this.g.loadChar(characterId);
      const cityId = this.g.requireInCity(r);
      const now = this.g.now();
      if (r.act_kind) throw new GameError('BUSY', r.act_ends_at <= now ? '上一件事還沒回報' : '你正在忙別的事');
      if (kind === 'gossip' && hours < cfg.city.gossipMinHours) throw new GameError('BAD_DURATION', `打聽消息至少要 ${cfg.city.gossipMinHours} 小時`);
      if (kind === 'patrol') {
        const m = this.strat.membership(characterId);
        const row = this.strat.settle(cityId);
        if (!m || row.faction_id !== m.faction_id) throw new GameError('NOT_OWN_CITY', '要在自己勢力的城池才能巡視');
      }
      const upd = this.g.db
        .prepare('UPDATE characters SET act_kind = ?, act_city = ?, act_started_at = ?, act_ends_at = ?, act_hours = ? WHERE id = ? AND act_kind IS NULL')
        .run(kind, cityId, now, now + activityMs(hours, cfg), hours, characterId);
      if (Number(upd.changes) !== 1) throw new GameError('BUSY', '你正在忙別的事');
      return { ok: true };
    });
    return { city: this.view(characterId), character: this.g.getOverview(characterId) };
  }

  /** 時間到了,回報領獎。 */
  claim(characterId: string, key?: string) {
    const res = this.g.run(characterId, key, () => {
      const cfg = this.g.cfg;
      this.g.settleTravel(characterId);
      const r = this.g.loadChar(characterId);
      const cityId = this.g.requireInCity(r);
      const now = this.g.now();
      if (!r.act_kind) throw new GameError('NO_ACTIVITY', '你現在沒有安排事情');
      if (r.act_city !== cityId) throw new GameError('NO_ACTIVITY', '你已經不在安排行程的城裡');
      if (now < r.act_ends_at) throw new GameError('NOT_READY', '還沒做完');
      // 先清掉行程(條件更新),才發獎勵:同一件事不會領兩次
      const clr = this.g.db
        .prepare('UPDATE characters SET act_kind = NULL, act_city = NULL, act_started_at = NULL, act_ends_at = NULL, act_hours = NULL WHERE id = ? AND act_kind = ? AND act_ends_at = ?')
        .run(characterId, r.act_kind, r.act_ends_at);
      if (Number(clr.changes) !== 1) throw new GameError('CONFLICT', '資料已變動,請重試', 409);
      const kind = r.act_kind as Activity;
      const equipped = this.g.equippedOf(this.g.loadItems(characterId));
      const live = this.g.liveState(r, equipped, now);
      const base = activityReward(kind, r.act_hours as number, r.level, live.attrs.cha.effective, live.max, cfg);
      const bonus = this.social ? this.social.companionBonus(characterId, cityId) : 0;
      const up = (v: number) => (bonus > 0 && v > 0 ? Math.max(v + 1, Math.round(v * (1 + bonus))) : v);
      const atHome = !!r.home_city ? r.home_city === cityId : cityId === startCityId;
      const homeBonus = kind === 'rest' && atHome ? cfg.city.homeRestBonus : 0;
      const rw = bonus > 0 ? { ...base, exp: up(base.exp), gold: up(base.gold), heal: up(base.heal), contribution: Math.round(base.contribution * (1 + bonus) * 10) / 10 } : { ...base };
      if (homeBonus > 0) {
        rw.heal = Math.round(rw.heal * (1 + homeBonus));
      }
      // 請教:這座城有已相識的歷史人物時,閉關練武的經驗加成
      const consult = kind === 'drill' && this.bonds ? this.bonds.consultBonus(characterId, cityId) : null;
      if (consult && rw.exp > 0) rw.exp = Math.max(rw.exp + 1, Math.round(rw.exp * (1 + consult.bonus)));
      const out: Record<string, number | string | boolean> = { kind, name: ACTIVITY_NAMES[kind] };
      if (consult && rw.exp > 0) out.consult = consult.name;
      if (bonus > 0) out.companion = Math.round(bonus * 100);
      if (homeBonus > 0) out.home = Math.round(homeBonus * 100);
      if (rw.heal > 0) {
        const fresh = this.g.liveState(this.g.loadChar(characterId), equipped, now);
        const hp = Math.min(fresh.max, fresh.hp.hp + rw.heal);
        this.g.db
          .prepare('UPDATE characters SET hp = ?, hp_updated_at = ?, exp_points = ?, exp_points_updated_at = ? WHERE id = ?')
          .run(hp, now, fresh.ap.points, fresh.ap.updatedAt, characterId);
        out.heal = Math.round(hp - fresh.hp.hp);
      }
      if (rw.exp > 0 || rw.gold > 0) {
        this.g.award(characterId, { exp: rw.exp, gold: rw.gold });
        if (rw.exp > 0) out.exp = rw.exp;
        if (rw.gold > 0) out.gold = rw.gold;
      }
      if (kind === 'patrol') {
        const m = this.strat.membership(characterId);
        const row = this.strat.settle(cityId);
        if (m && row.faction_id === m.faction_id) {
          this.g.db.prepare('UPDATE city_state SET defense = MIN(100, defense + ?), loyalty = MIN(100, loyalty + ?) WHERE city_id = ?').run(rw.defense, rw.loyalty, cityId);
          this.g.db.prepare('UPDATE faction_members SET contribution = contribution + ? WHERE character_id = ?').run(rw.contribution, characterId);
          out.contribution = rw.contribution;
          out.defense = Math.round(rw.defense * 10) / 10;
        }
      }
      if (kind === 'gossip' && rw.intel) {
        const m = this.strat.membership(characterId);
        const exp = now + (cfg.city.gossipIntelMinutes * 60_000) / Math.max(0.0001, cfg.gameSpeed);
        const ins = this.g.db.prepare('INSERT INTO intel (character_id, city_id, expires_at) VALUES (?, ?, ?) ON CONFLICT(character_id, city_id) DO UPDATE SET expires_at = MAX(expires_at, excluded.expires_at)');
        const names: string[] = [];
        for (const nid of cityById.get(cityId)!.neighbors) {
          const nrow = this.strat.settle(nid);
          if (nrow.faction_id === m?.faction_id) continue;
          ins.run(characterId, nid, exp);
          names.push(cityById.get(nid)!.name);
        }
        out.intel = names.join('、');
      }
      // 交情:在同城交情最高的那位(已相識)身邊做事
      const bond = this.bonds ? this.bonds.onActivity(characterId, cityId, r.act_hours as number) : null;
      if (bond) {
        out.bondName = bond.name;
        out.bondGain = bond.gained;
      }
      // 見聞:戳記用行程的結束時間,同一件行程只會擲一次
      const encounter: EncounterView | null = this.enc ? this.enc.roll(characterId, 'activity', cityId, String(r.act_ends_at), { hours: r.act_hours as number, activity: kind }) : null;
      return { out, encounter };
    });
    return { reward: res.out, encounter: res.encounter, city: this.view(characterId), character: this.g.getOverview(characterId) };
  }

  /** 取消行程,沒有獎勵。 */
  cancel(characterId: string, key?: string) {
    this.g.run(characterId, key, () => {
      const r = this.g.loadChar(characterId);
      if (!r.act_kind) throw new GameError('NO_ACTIVITY', '你現在沒有安排事情');
      this.g.db
        .prepare('UPDATE characters SET act_kind = NULL, act_city = NULL, act_started_at = NULL, act_ends_at = NULL, act_hours = NULL WHERE id = ?')
        .run(characterId);
      return { ok: true };
    });
    return { city: this.view(characterId), character: this.g.getOverview(characterId) };
  }
}
