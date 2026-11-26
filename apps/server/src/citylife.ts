import { NPC_DOING, npcSays, npcSpot, rankIndex, rankName } from '@sgz/core';
import { cities, classById, factionById, npcChatter, npcs, playableCityIds, startCityId } from '@sgz/data';
import { GameError } from './errors';
import type { Game } from './game';
import type { CitySocialService } from './citysocial';
import type { StrategyService } from './strategy';
import type { HistoryService } from './history';
import type { StoryQuestService } from './storyquests';
import type { TravelService } from './travel';
import type { BondService } from './bonds';
import type { ChronicleService } from './chronicle';

type Row = Record<string, any>;
const cityById = new Map(cities.map((c) => [c.id, c]));

/**
 * 城中:這座城的狀況與同城的武將。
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
    private readonly chron?: ChronicleService,
  ) {}

  private playable = [...playableCityIds];

  /** 同城的武將名冊:真人、江湖客(NPC)、城裡的在野武將。 */
  roster(cityId: string, now: number, selfId: string) {
    const cfg = this.g.cfg;
    const rows = this.g.db
      .prepare(
        `SELECT c.id, c.name, c.level, c.fame, c.class_id, c.gender,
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
        doing: null as string | null,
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
        doing: NPC_DOING[spot.doing] as string | null,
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
        doing: card.doing as string | null,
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

  /** 「城中」總覽:這座城與同城武將。 */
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
      const heading = (this.g.db
        .prepare('SELECT COUNT(*) AS n FROM characters WHERE is_npc = 0 AND travel_to = ? AND travel_arrives_at > ?')
        .get(cityId, now) as { n: number }).n;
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
        chronicle: this.chron ? this.chron.forCity(cityId) : [],
        isHome: (r.home_city ?? startCityId) === cityId,
        traffic: this.travel ? this.travel.cityTraffic(cityId) : [],
        me: {
          rank: mem ? rankName(rankIndex(mem.contribution, cfg), cfg) : null,
          faction: mem ? this.g.factionName(mem.faction_id) : null,
          hp: Math.round(live.hp.hp),
          maxHp: live.max,
        },
      };
    });
  }
}
