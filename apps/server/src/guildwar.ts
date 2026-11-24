import { randomUUID } from 'node:crypto';
import {
  ROLE_NAMES,
  buildMercenaryUnit,
  buildPlayerCombatant,
  createRng,
  describePartyRounds,
  goldPerFight,
  runPartyCombat,
  toPartyUnit,
  type Mercenary,
  type PartyUnit,
  type Role,
} from '@sgz/core';
import { classById, factionById, factions, skillById } from '@sgz/data';
import type { ClassService } from './classes';
import { GameError } from './errors';
import type { Game } from './game';

type Row = Record<string, any>;
const NPC_ROLES: Role[] = ['tank', 'dps', 'healer', 'dps', 'support'];

/**
 * 勢力戰:小隊之間的隊伍戰(參考 HOF 的勢力戰)。
 * 每個小隊設定一支最多 5 人的戰隊,挑戰時雙方成員用「現在」的等級、裝備、技能與戰術出戰,
 * 不需要對方在線,所以不需要排程器。NPC 小隊的戰隊是替身,強度大致相當於穿了裝備的玩家。
 */
export class GuildWarService {
  constructor(
    private readonly g: Game,
    private readonly classes: ClassService,
  ) {}

  private cooldownMs(hours: number): number {
    return (hours * 3_600_000) / Math.max(0.0001, this.g.cfg.gameSpeed);
  }

  private membership(characterId: string): { guild_id: string; role: string } | null {
    return (this.g.db.prepare('SELECT guild_id, role FROM guild_members WHERE character_id = ?').get(characterId) as any) ?? null;
  }

  private teamIds(guildId: string): string[] {
    return (this.g.db.prepare('SELECT character_id FROM guild_war_team WHERE guild_id = ? ORDER BY slot').all(guildId) as Row[]).map((r) => r.character_id as string);
  }

  // ------------------------------------------------------------ 出戰單位

  /** 真人成員的出戰單位:現在的屬性、裝備、職業、技能、戰術,滿血。 */
  private memberUnit(characterId: string): PartyUnit {
    const r = this.g.loadChar(characterId);
    const now = this.g.now();
    const equipped = this.g.equippedOf(this.g.loadItems(characterId));
    const live = this.g.liveState(r, equipped, now);
    const c = buildPlayerCombatant({ name: r.name, level: r.level, trained: live.trained, equipped, hp: undefined }, this.g.cfg);
    return this.classes.playerUnit(characterId, toPartyUnit(c, 'dps', 'weakest', c.maxHp));
  }

  /** NPC 小隊的替身:用部將的公式,再乘上「裝備」係數。 */
  private npcUnits(guildId: string): PartyUnit[] {
    const cfg = this.g.cfg;
    const G = cfg.guildWar.npcGear;
    const rows = this.g.db
      .prepare('SELECT c.id, c.name, c.level FROM guild_members m JOIN characters c ON c.id = m.character_id WHERE m.guild_id = ? AND c.is_npc = 1 ORDER BY c.level DESC, c.name')
      .all(guildId) as Row[];
    return rows.slice(0, cfg.guildWar.teamMax).map((r, i) => {
      const m: Mercenary = { id: r.id, name: r.name, role: NPC_ROLES[i % NPC_ROLES.length]!, level: r.level, exp: 0, priority: 'weakest', grade: 'A' };
      const base = buildMercenaryUnit(m, {}, cfg);
      const scaled: PartyUnit = {
        ...base,
        maxHp: Math.round(base.maxHp * G.hp),
        hp: Math.round(base.maxHp * G.hp),
        minDamage: Math.round(base.minDamage * G.dmg),
        maxDamage: Math.round(base.maxDamage * G.dmg),
        armor: Math.round(base.armor * G.armor),
      };
      return this.classes.mercUnit(m, scaled);
    });
  }

  private unitsFor(guildId: string): { units: PartyUnit[]; ids: string[]; npc: boolean } {
    const isNpcGuild = !!this.g.db.prepare('SELECT 1 FROM guild_members m JOIN characters c ON c.id = m.character_id WHERE m.guild_id = ? AND c.is_npc = 1').get(guildId);
    if (isNpcGuild) {
      const us = this.npcUnits(guildId);
      return { units: us, ids: [], npc: true };
    }
    const ids = this.teamIds(guildId);
    return { units: ids.map((id) => this.memberUnit(id)), ids, npc: false };
  }

  // ------------------------------------------------------------ 檢視

  private guildRow(id: string): Row {
    const r = this.g.db.prepare('SELECT g.*, c.name AS leader_name FROM guilds g JOIN characters c ON c.id = g.leader_id WHERE g.id = ?').get(id) as Row | undefined;
    if (!r) throw new GameError('NOT_FOUND', '找不到這個小隊', 404);
    return r;
  }

  view(characterId: string) {
    const m = this.membership(characterId);
    const cfg = this.g.cfg;
    const now = this.g.now();
    const G = cfg.guildWar;
    const others = this.g.db
      .prepare(
        `SELECT g.id, g.name, g.faction_id, g.war_wins, g.war_losses, g.war_shield_until, c.name AS leader_name,
                (SELECT COUNT(*) FROM guild_members x WHERE x.guild_id = g.id) AS members,
                EXISTS(SELECT 1 FROM guild_members x JOIN characters y ON y.id = x.character_id WHERE x.guild_id = g.id AND y.is_npc = 1) AS npc,
                (SELECT COUNT(*) FROM guild_war_team t WHERE t.guild_id = g.id) AS team
         FROM guilds g JOIN characters c ON c.id = g.leader_id WHERE g.id != ? ORDER BY g.war_wins DESC, g.name LIMIT 50`,
      )
      .all(m?.guild_id ?? '') as Row[];
    let mine: Row | null = null;
    const myFaction: string | null = m ? ((this.g.db.prepare('SELECT faction_id FROM guilds WHERE id = ?').get(m.guild_id) as Row | undefined)?.faction_id as string | null) ?? null : null;
    let team: Array<{ id: string; name: string; level: number; className: string | null; role: string; skills: number }> = [];
    let candidates: Array<{ id: string; name: string; level: number; className: string | null; inTeam: boolean }> = [];
    if (m) {
      mine = this.guildRow(m.guild_id);
      const ids = this.teamIds(m.guild_id);
      const info = (id: string) => {
        const r = this.g.loadChar(id);
        const cid = this.classes.classOf(id);
        return { id, name: r.name as string, level: r.level as number, className: cid ? classById.get(cid)!.name : null };
      };
      team = ids.map((id) => ({ ...info(id), role: ROLE_NAMES[(this.classes.playerUnit(id, this.memberUnit(id)).role as Role)] ?? '', skills: this.classes.usableSkills(id).length }));
      const members = this.g.db.prepare('SELECT character_id FROM guild_members WHERE guild_id = ? ORDER BY joined_at').all(m.guild_id) as Row[];
      candidates = members.map((x) => ({ ...info(x.character_id), inTeam: ids.includes(x.character_id) }));
    }
    const history = m
      ? (this.g.db
          .prepare(
            `SELECT w.id, w.attacker, w.defender, w.attacker_won, w.rewarded, w.created_at, a.name AS an, d.name AS dn
             FROM guild_wars w JOIN guilds a ON a.id = w.attacker JOIN guilds d ON d.id = w.defender
             WHERE w.attacker = ? OR w.defender = ? ORDER BY w.created_at DESC, w.rowid DESC LIMIT 10`,
          )
          .all(m.guild_id, m.guild_id) as Row[])
      : [];
    return {
      serverTime: now,
      inGuild: !!m,
      myRole: m?.role ?? null,
      canManage: !!m && m.role !== 'member',
      myFaction: myFaction ? { id: myFaction, name: factionById.get(myFaction)?.name ?? '' } : null,
      standings: this.standings(),
      guild: mine ? { id: mine.id as string, name: mine.name as string, wins: mine.war_wins as number, losses: mine.war_losses as number, readyAt: (mine.war_last_at ?? 0) + this.cooldownMs(G.cooldownHours) } : null,
      rules: { teamMax: G.teamMax, cooldownHours: G.cooldownHours, shieldHours: G.shieldHours, goldFights: G.goldFights, fame: G.fame, rewardCooldownHours: G.rewardCooldownHours, rewardsPerPerson: G.rewardsPerPerson },
      team,
      candidates,
      rivals: others.map((o) => ({
        id: o.id as string,
        name: o.name as string,
        leader: o.leader_name as string,
        members: o.members as number,
        wins: o.war_wins as number,
        losses: o.war_losses as number,
        npc: !!o.npc,
        faction: o.faction_id ? { id: o.faction_id as string, name: factionById.get(o.faction_id as string)?.name ?? '' } : null,
        /** 勢力戰只能打效力於別的勢力的小隊 */
        canFight: !!myFaction && !!o.faction_id && o.faction_id !== myFaction,
        team: o.npc ? Math.min(G.teamMax, o.members) : (o.team as number),
        shieldedUntil: o.war_shield_until as number,
        shielded: (o.war_shield_until as number) > now,
      })),
      history: history.map((h) => ({
        id: h.id as string,
        attacker: h.an as string,
        defender: h.dn as string,
        attackerWon: !!h.attacker_won,
        mineWon: h.attacker === m!.guild_id ? !!h.attacker_won : !h.attacker_won,
        mine: h.attacker === m!.guild_id ? 'attacker' : 'defender',
        rewarded: !!h.rewarded,
        createdAt: h.created_at as number,
      })),
    };
  }

  /** 各勢力的勢力戰績:旗下所有小隊的勝敗總和。 */
  private standings() {
    const rows = this.g.db
      .prepare('SELECT faction_id AS f, COUNT(*) AS squads, SUM(war_wins) AS wins, SUM(war_losses) AS losses FROM guilds WHERE faction_id IS NOT NULL GROUP BY faction_id')
      .all() as Row[];
    return factions
      .map((f) => {
        const r = rows.find((x) => x.f === f.id);
        return { id: f.id, name: f.name, squads: (r?.squads as number) ?? 0, wins: (r?.wins as number) ?? 0, losses: (r?.losses as number) ?? 0 };
      })
      .sort((a, b) => b.wins - a.wins || a.losses - b.losses);
  }

  report(characterId: string, warId: string) {
    const w = this.g.db.prepare('SELECT w.*, a.name AS an, d.name AS dn FROM guild_wars w JOIN guilds a ON a.id = w.attacker JOIN guilds d ON d.id = w.defender WHERE w.id = ?').get(warId) as Row | undefined;
    if (!w) throw new GameError('NOT_FOUND', '找不到這場勢力戰', 404);
    const m = this.membership(characterId);
    if (!m || (m.guild_id !== w.attacker && m.guild_id !== w.defender)) throw new GameError('FORBIDDEN', '只有交戰雙方的成員能看戰報', 403);
    const rep = JSON.parse(w.report);
    const res = rep.result;
    return {
      id: w.id as string,
      createdAt: w.created_at as number,
      won: !!w.attacker_won,
      seed: w.seed as number,
      party: true as const,
      title: `${w.an} 對 ${w.dn}`,
      allies: (rep.allies as Row[]).map((u, i) => ({ ...u, hpAfter: res.finalHp.a[i] as number })),
      enemies: (rep.enemies as Row[]).map((u, i) => ({ ...u, hpAfter: res.finalHp.d[i] as number })),
      rounds: describePartyRounds(res, { a: (rep.allies as Row[]).map((u) => u.name), d: (rep.enemies as Row[]).map((u) => u.name) }, skillById),
      timedOut: !!res.timedOut,
      rewards: JSON.parse(w.rewards),
    };
  }

  // ------------------------------------------------------------ 動作

  setTeam(characterId: string, memberIds: string[], key?: string) {
    this.g.run(characterId, key, () => {
      const m = this.membership(characterId);
      if (!m) throw new GameError('NOT_IN_GUILD', '你不在任何小隊裡');
      if (m.role === 'member') throw new GameError('FORBIDDEN', '只有隊長與幹部能設定戰隊', 403);
      const max = this.g.cfg.guildWar.teamMax;
      const ids = [...new Set(memberIds.map(String))];
      if (ids.length !== memberIds.length) throw new GameError('DUPLICATE', '同一個人不能重複');
      if (ids.length > max) throw new GameError('TEAM_FULL', `戰隊最多 ${max} 人`);
      for (const id of ids) {
        const row = this.g.db.prepare('SELECT 1 FROM guild_members WHERE guild_id = ? AND character_id = ?').get(m.guild_id, id);
        if (!row) throw new GameError('NOT_MEMBER', '只能選自己小隊的成員');
      }
      this.g.db.prepare('DELETE FROM guild_war_team WHERE guild_id = ?').run(m.guild_id);
      const ins = this.g.db.prepare('INSERT INTO guild_war_team (guild_id, character_id, slot) VALUES (?, ?, ?)');
      ids.forEach((id, i) => ins.run(m.guild_id, id, i));
      return { ok: true };
    });
    return this.view(characterId);
  }

  /** 離開或被逐出小隊的成員要退出戰隊。由小隊服務呼叫。 */
  dropMember(guildId: string, characterId: string): void {
    this.g.db.prepare('DELETE FROM guild_war_team WHERE guild_id = ? AND character_id = ?').run(guildId, characterId);
  }

  challenge(characterId: string, targetGuildId: string, key?: string) {
    const warId = this.g.run(characterId, key, () => {
      const cfg = this.g.cfg;
      const G = cfg.guildWar;
      const m = this.membership(characterId);
      if (!m) throw new GameError('NOT_IN_GUILD', '你不在任何小隊裡');
      if (m.role === 'member') throw new GameError('FORBIDDEN', '只有隊長與幹部能發起勢力戰', 403);
      if (m.guild_id === targetGuildId) throw new GameError('SELF', '不能挑戰自己的小隊');
      const me = this.guildRow(m.guild_id);
      const foe = this.guildRow(targetGuildId);
      if (!me.faction_id) throw new GameError('NO_FACTION', '小隊的隊長要先仕官,小隊才能代表勢力出戰');
      if (!foe.faction_id) throw new GameError('NO_FACTION', '對方的小隊沒有效力任何勢力,不能挑戰');
      if (me.faction_id === foe.faction_id) throw new GameError('SAME_FACTION', '同一個勢力的小隊不能互相挑戰');
      const now = this.g.now();
      if (me.war_last_at && now < me.war_last_at + this.cooldownMs(G.cooldownHours)) throw new GameError('COOLDOWN', '你的小隊剛打完一場,還在休整');
      if (foe.war_shield_until > now) throw new GameError('SHIELDED', '對方剛被挑戰過,還在休整');
      const A = this.unitsFor(m.guild_id);
      const D = this.unitsFor(targetGuildId);
      if (A.units.length === 0) throw new GameError('NO_TEAM', '你的小隊還沒有設定戰隊');
      if (D.units.length === 0) throw new GameError('NO_TEAM', '對方的小隊還沒有設定戰隊');

      const seed = this.g.seedSource();
      const result = runPartyCombat({ seed, allies: A.units, enemies: D.units, config: cfg, skillTable: skillById });
      const won = result.winner === 'a';
      const id = randomUUID();

      // 獎勵:只有勝方的真人出戰者;同一組對手 24 小時內只有第一場有獎勵,避免互相刷
      const prior = this.g.db
        .prepare('SELECT 1 FROM guild_wars WHERE rewarded = 1 AND created_at > ? AND ((attacker = ? AND defender = ?) OR (attacker = ? AND defender = ?))')
        .get(now - this.cooldownMs(G.rewardCooldownHours), m.guild_id, targetGuildId, targetGuildId, m.guild_id);
      let rewarded = !prior;
      const winners = won ? A : D;
      const winnerIds = winners.ids;
      const rewards: Record<string, { gold: number; fame: number }> = {};
      if (rewarded) {
        // 每個人在同一段時間內最多領 rewardsPerPerson 次:擋「開很多小隊輪流挑戰同一隊、把勝場送給他」
        const recent = this.g.db.prepare('SELECT rewards FROM guild_wars WHERE rewarded = 1 AND created_at > ?').all(now - this.cooldownMs(G.rewardCooldownHours)) as Array<{ rewards: string }>;
        const got = new Map<string, number>();
        for (const r of recent) for (const pid of Object.keys(JSON.parse(r.rewards) as Record<string, unknown>)) got.set(pid, (got.get(pid) ?? 0) + 1);
        for (const pid of winnerIds) {
          if ((got.get(pid) ?? 0) >= G.rewardsPerPerson) continue;
          const lv = this.g.loadChar(pid).level as number;
          const gold = Math.round(goldPerFight(lv, cfg) * G.goldFights);
          this.g.award(pid, { gold, fame: G.fame });
          this.g.addMerit(pid, G.contribution);
          rewards[pid] = { gold, fame: G.fame };
        }
      }
      // 沒有人實際領到(都到上限了)就不算有獎勵的一場,也不記入年表
      if (rewarded && winnerIds.length > 0 && Object.keys(rewards).length === 0) rewarded = false;
      const toInfo = (u: PartyUnit) => ({ name: u.name, role: u.role, roleName: ROLE_NAMES[u.role], level: u.level, maxHp: u.maxHp, hpBefore: u.hp, ...(u.traitNames?.length ? { traits: u.traitNames } : {}) });
      this.g.db
        .prepare('INSERT INTO guild_wars (id, attacker, defender, seed, attacker_won, rewarded, report, rewards, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, m.guild_id, targetGuildId, seed, won ? 1 : 0, rewarded ? 1 : 0, JSON.stringify({ allies: A.units.map(toInfo), enemies: D.units.map(toInfo), result }), JSON.stringify(rewards), now);
      this.g.db.prepare('UPDATE guilds SET war_wins = war_wins + ?, war_losses = war_losses + ?, war_last_at = ? WHERE id = ?').run(won ? 1 : 0, won ? 0 : 1, now, m.guild_id);
      this.g.db.prepare('UPDATE guilds SET war_wins = war_wins + ?, war_losses = war_losses + ?, war_shield_until = ? WHERE id = ?').run(won ? 0 : 1, won ? 1 : 0, now + this.cooldownMs(G.shieldHours), targetGuildId);
      this.g.events.emit({ type: 'GuildWar', characterId, won });
      if (rewarded) {
        const win = won ? me : foe;
        const lose = won ? foe : me;
        this.g.addChronicle('guildwar', `勢力戰:${this.g.factionName(win.faction_id)}的小隊「${win.name}」擊敗${this.g.factionName(lose.faction_id)}的「${lose.name}」。`, { factionId: win.faction_id as string, characterId });
      }
      this.g.addFeed('guildwar', won ? `${factionById.get(me.faction_id)?.name}的${me.name}挑戰${factionById.get(foe.faction_id)?.name}的${foe.name},獲勝!` : `${factionById.get(me.faction_id)?.name}的${me.name}挑戰${factionById.get(foe.faction_id)?.name}的${foe.name},敗北。`);
      return id;
    });
    return { id: warId, war: this.report(characterId, warId), view: this.view(characterId), character: this.g.getOverview(characterId) };
  }
}
