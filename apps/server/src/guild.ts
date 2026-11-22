import { randomUUID } from 'node:crypto';
import { guildBonus, guildCapacity, guildLevel, guildNextLevelAt, rankOf } from '@sgz/core';
import { GameError } from './errors';
import type { Game } from './game';

type Row = Record<string, any>;
type Role = 'leader' | 'officer' | 'member';

const ROLE_NAMES: Record<Role, string> = { leader: '會長', officer: '幹部', member: '成員' };
/** 公會名稱:中文、英文字母、數字。不允許空白與符號。 */
const NAME_RE = /^[\p{L}\p{N}]+$/u;
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f]/g;

function cleanText(s: unknown, max: number): string {
  return String(s ?? '').replace(CONTROL_RE, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

/**
 * 公會:同一台伺服器上的玩家組成。成員可以捐獻金幣提升公會等級,
 * 公會等級提供出征、擂台、關隘金幣與經驗的小幅加成(每級 +1%,最高 +4%)。
 * 文字(公告、留言)只當純文字顯示。
 */
export class GuildService {
  constructor(private readonly g: Game) {}

  private membership(characterId: string): { guild_id: string; role: Role; donated: number } | null {
    return (this.g.db.prepare('SELECT guild_id, role, donated FROM guild_members WHERE character_id = ?').get(characterId) as any) ?? null;
  }

  private guildRow(guildId: string): Row {
    const r = this.g.db.prepare('SELECT * FROM guilds WHERE id = ?').get(guildId) as Row | undefined;
    if (!r) throw new GameError('NOT_FOUND', '找不到這個公會', 404);
    return r;
  }

  private count(guildId: string): number {
    return (this.g.db.prepare('SELECT COUNT(*) AS n FROM guild_members WHERE guild_id = ?').get(guildId) as { n: number }).n;
  }

  private summary(r: Row) {
    const level = guildLevel(r.donated_total, this.g.cfg);
    const bonus = guildBonus(level, this.g.cfg);
    return {
      id: r.id as string,
      name: r.name as string,
      leaderName: (r.leader_name ?? '') as string,
      level,
      members: (r.members ?? this.count(r.id)) as number,
      capacity: guildCapacity(level, this.g.cfg),
      donatedTotal: r.donated_total as number,
      nextLevelAt: guildNextLevelAt(level, this.g.cfg),
      bonus: { gold: bonus.gold, exp: bonus.exp },
      notice: r.notice as string,
    };
  }

  /** 公會列表(可用名稱搜尋)。 */
  list(characterId: string, q = '') {
    const like = `%${String(q).replace(/[%_]/g, '').slice(0, 20)}%`;
    const rows = this.g.db
      .prepare(
        `SELECT g.*, c.name AS leader_name, (SELECT COUNT(*) FROM guild_members m WHERE m.guild_id = g.id) AS members
         FROM guilds g JOIN characters c ON c.id = g.leader_id WHERE g.name LIKE ? ORDER BY g.donated_total DESC, g.created_at LIMIT 50`,
      )
      .all(like) as Row[];
    const mine = this.membership(characterId);
    return { guilds: rows.map((r) => ({ ...this.summary(r), mine: mine?.guild_id === r.id })), inGuild: !!mine };
  }

  /** 我的公會:成員、公告、最近留言。 */
  mine(characterId: string) {
    const m = this.membership(characterId);
    if (!m) return { guild: null, config: this.config() };
    const g = this.guildRow(m.guild_id);
    const leader = this.g.db.prepare('SELECT name FROM characters WHERE id = ?').get(g.leader_id) as { name: string };
    const members = this.g.db
      .prepare(
        `SELECT m.character_id AS id, m.role, m.donated, m.joined_at, c.name, c.level, c.fame, c.avatar, c.gender, c.is_npc
         FROM guild_members m JOIN characters c ON c.id = m.character_id WHERE m.guild_id = ?
         ORDER BY CASE m.role WHEN 'leader' THEN 0 WHEN 'officer' THEN 1 ELSE 2 END, m.donated DESC, m.joined_at`,
      )
      .all(m.guild_id) as Row[];
    const messages = this.g.db
      .prepare(
        `SELECT gm.id, gm.text, gm.created_at, c.name FROM guild_messages gm JOIN characters c ON c.id = gm.character_id
         WHERE gm.guild_id = ? ORDER BY gm.created_at DESC, gm.rowid DESC LIMIT 50`,
      )
      .all(m.guild_id) as Row[];
    return {
      serverTime: this.g.now(),
      guild: {
        ...this.summary({ ...g, leader_name: leader.name }),
        myRole: m.role,
        myRoleName: ROLE_NAMES[m.role],
        myDonated: m.donated,
        memberList: members.map((x) => ({
          id: x.id as string,
          name: x.name as string,
          level: x.level as number,
          rank: rankOf(x.fame).name,
          avatar: x.avatar as number,
          gender: x.gender as string,
          role: x.role as Role,
          roleName: ROLE_NAMES[x.role as Role],
          donated: x.donated as number,
          joinedAt: x.joined_at as number,
          isMe: x.id === characterId,
          npc: x.is_npc === 1,
        })),
        messages: messages.map((x) => ({ id: x.id as string, name: x.name as string, text: x.text as string, createdAt: x.created_at as number })),
      },
      config: this.config(),
    };
  }

  private config() {
    const G = this.g.cfg.guild;
    return { minLevel: G.minLevel, createCost: G.createCost, nameMin: G.nameMin, nameMax: G.nameMax, messageMax: G.messageMax, minDonation: G.minDonation };
  }

  create(characterId: string, nameRaw: string, key?: string) {
    const G = this.g.cfg.guild;
    const name = String(nameRaw ?? '').trim();
    if (name.length < G.nameMin || name.length > G.nameMax) throw new GameError('BAD_NAME', `公會名稱需為 ${G.nameMin}–${G.nameMax} 個字`);
    if (!NAME_RE.test(name)) throw new GameError('BAD_NAME', '公會名稱只能用文字與數字');
    this.g.run(characterId, key, () => {
      const r = this.g.loadChar(characterId);
      if (r.level < G.minLevel) throw new GameError('LEVEL_TOO_LOW', `需要等級 ${G.minLevel}`);
      if (this.membership(characterId)) throw new GameError('IN_GUILD', '你已經在一個公會裡了');
      if (this.g.db.prepare('SELECT 1 FROM guilds WHERE name = ?').get(name)) throw new GameError('NAME_TAKEN', '這個公會名稱已經有人使用', 409);
      const pay = this.g.db.prepare('UPDATE characters SET gold = gold - ? WHERE id = ? AND gold >= ?').run(G.createCost, characterId, G.createCost);
      if (Number(pay.changes) !== 1) throw new GameError('NOT_ENOUGH_GOLD', `金幣不足,創立公會需要 ${G.createCost.toLocaleString()} 金幣`);
      const id = randomUUID();
      const now = this.g.now();
      this.g.db.prepare('INSERT INTO guilds (id, name, leader_id, notice, donated_total, created_at) VALUES (?, ?, ?, ?, 0, ?)').run(id, name, characterId, '', now);
      this.g.db.prepare("INSERT INTO guild_members (character_id, guild_id, role, joined_at, donated) VALUES (?, ?, 'leader', ?, 0)").run(characterId, id, now);
      this.g.events.emit({ type: 'GuildJoined', characterId });
      return { id };
    });
    return { ...this.mine(characterId), character: this.g.getOverview(characterId) };
  }

  join(characterId: string, guildId: string, key?: string) {
    this.g.run(characterId, key, () => {
      if (this.membership(characterId)) throw new GameError('IN_GUILD', '你已經在一個公會裡了');
      const g = this.guildRow(guildId);
      const cap = guildCapacity(guildLevel(g.donated_total, this.g.cfg), this.g.cfg);
      if (this.count(guildId) >= cap) throw new GameError('GUILD_FULL', '這個公會的人數已滿');
      this.g.db.prepare("INSERT INTO guild_members (character_id, guild_id, role, joined_at, donated) VALUES (?, ?, 'member', ?, 0)").run(characterId, guildId, this.g.now());
      this.g.events.emit({ type: 'GuildJoined', characterId });
      return { ok: true };
    });
    return { ...this.mine(characterId), character: this.g.getOverview(characterId) };
  }

  leave(characterId: string, key?: string) {
    this.g.run(characterId, key, () => {
      const m = this.membership(characterId);
      if (!m) throw new GameError('NOT_IN_GUILD', '你不在任何公會裡');
      if (m.role === 'leader') {
        if (this.count(m.guild_id) > 1) throw new GameError('LEADER_CANT_LEAVE', '會長要先把會長讓給別人,或解散公會');
        this.removeGuild(m.guild_id);
      } else {
        this.g.db.prepare('DELETE FROM guild_war_team WHERE character_id = ?').run(characterId);
        this.g.db.prepare('DELETE FROM guild_members WHERE character_id = ?').run(characterId);
      }
      return { ok: true };
    });
    return { ...this.mine(characterId), character: this.g.getOverview(characterId) };
  }

  private removeGuild(guildId: string): void {
    this.g.db.prepare('DELETE FROM guild_messages WHERE guild_id = ?').run(guildId);
    this.g.db.prepare('DELETE FROM guild_war_team WHERE guild_id = ?').run(guildId);
    this.g.db.prepare('DELETE FROM guild_wars WHERE attacker = ? OR defender = ?').run(guildId, guildId);
    this.g.db.prepare('DELETE FROM guild_members WHERE guild_id = ?').run(guildId);
    this.g.db.prepare('DELETE FROM guilds WHERE id = ?').run(guildId);
  }

  /** 解散(只有會長,而且公會只剩他一人)。 */
  disband(characterId: string, key?: string) {
    this.g.run(characterId, key, () => {
      const m = this.membership(characterId);
      if (!m || m.role !== 'leader') throw new GameError('FORBIDDEN', '只有會長可以解散公會', 403);
      if (this.count(m.guild_id) > 1) throw new GameError('NOT_EMPTY', '公會裡還有其他成員,請先請他們離開');
      this.removeGuild(m.guild_id);
      return { ok: true };
    });
    return { ...this.mine(characterId), character: this.g.getOverview(characterId) };
  }

  kick(characterId: string, targetId: string, key?: string) {
    this.g.run(characterId, key, () => {
      const me = this.membership(characterId);
      const t = this.membership(targetId);
      if (!me || me.role === 'member') throw new GameError('FORBIDDEN', '只有會長與幹部可以踢人', 403);
      if (!t || t.guild_id !== me.guild_id) throw new GameError('NOT_FOUND', '找不到這名成員', 404);
      if (targetId === characterId) throw new GameError('BAD_TARGET', '不能踢自己');
      if (t.role === 'leader' || (t.role === 'officer' && me.role !== 'leader')) throw new GameError('FORBIDDEN', '權限不足', 403);
      this.g.db.prepare('DELETE FROM guild_war_team WHERE character_id = ?').run(targetId);
      this.g.db.prepare('DELETE FROM guild_members WHERE character_id = ?').run(targetId);
      return { ok: true };
    });
    return this.mine(characterId);
  }

  /** 會長任命或撤換幹部。 */
  setRole(characterId: string, targetId: string, role: string, key?: string) {
    if (role !== 'officer' && role !== 'member') throw new GameError('BAD_ROLE', '只能設為幹部或成員');
    this.g.run(characterId, key, () => {
      const me = this.membership(characterId);
      const t = this.membership(targetId);
      if (!me || me.role !== 'leader') throw new GameError('FORBIDDEN', '只有會長可以任命', 403);
      if (!t || t.guild_id !== me.guild_id || targetId === characterId) throw new GameError('NOT_FOUND', '找不到這名成員', 404);
      this.g.db.prepare('UPDATE guild_members SET role = ? WHERE character_id = ?').run(role, targetId);
      return { ok: true };
    });
    return this.mine(characterId);
  }

  transfer(characterId: string, targetId: string, key?: string) {
    this.g.run(characterId, key, () => {
      const me = this.membership(characterId);
      const t = this.membership(targetId);
      if (!me || me.role !== 'leader') throw new GameError('FORBIDDEN', '只有會長可以轉讓', 403);
      if (!t || t.guild_id !== me.guild_id || targetId === characterId) throw new GameError('NOT_FOUND', '找不到這名成員', 404);
      this.g.db.prepare("UPDATE guild_members SET role = 'officer' WHERE character_id = ?").run(characterId);
      this.g.db.prepare("UPDATE guild_members SET role = 'leader' WHERE character_id = ?").run(targetId);
      this.g.db.prepare('UPDATE guilds SET leader_id = ? WHERE id = ?').run(targetId, me.guild_id);
      return { ok: true };
    });
    return this.mine(characterId);
  }

  donate(characterId: string, amount: number, key?: string) {
    const n = Math.floor(Number(amount));
    const G = this.g.cfg.guild;
    if (!Number.isFinite(n) || n < G.minDonation) throw new GameError('BAD_AMOUNT', `每次至少捐 ${G.minDonation} 金幣`);
    this.g.run(characterId, key, () => {
      const m = this.membership(characterId);
      if (!m) throw new GameError('NOT_IN_GUILD', '你不在任何公會裡');
      const pay = this.g.db.prepare('UPDATE characters SET gold = gold - ? WHERE id = ? AND gold >= ?').run(n, characterId, n);
      if (Number(pay.changes) !== 1) throw new GameError('NOT_ENOUGH_GOLD', '金幣不足');
      this.g.db.prepare('UPDATE guilds SET donated_total = donated_total + ? WHERE id = ?').run(n, m.guild_id);
      this.g.db.prepare('UPDATE guild_members SET donated = donated + ? WHERE character_id = ?').run(n, characterId);
      return { ok: true };
    });
    return { ...this.mine(characterId), character: this.g.getOverview(characterId) };
  }

  setNotice(characterId: string, text: string, key?: string) {
    const notice = cleanText(text, 200);
    this.g.run(characterId, key, () => {
      const m = this.membership(characterId);
      if (!m || m.role === 'member') throw new GameError('FORBIDDEN', '只有會長與幹部可以改公告', 403);
      this.g.db.prepare('UPDATE guilds SET notice = ? WHERE id = ?').run(notice, m.guild_id);
      return { ok: true };
    });
    return this.mine(characterId);
  }

  post(characterId: string, text: string, key?: string) {
    const G = this.g.cfg.guild;
    const t = cleanText(text, G.messageMax);
    if (t.length === 0) throw new GameError('EMPTY', '留言不能是空的');
    this.g.run(characterId, key, () => {
      const m = this.membership(characterId);
      if (!m) throw new GameError('NOT_IN_GUILD', '你不在任何公會裡');
      const last = this.g.db.prepare('SELECT MAX(created_at) AS t FROM guild_messages WHERE character_id = ?').get(characterId) as { t: number | null };
      const gap = (G.messageCooldownSeconds * 1000) / Math.max(0.0001, this.g.cfg.gameSpeed);
      if (last.t !== null && this.g.now() - last.t < gap) throw new GameError('TOO_FAST', '留言太快了,稍等一下');
      this.g.db.prepare('INSERT INTO guild_messages (id, guild_id, character_id, text, created_at) VALUES (?, ?, ?, ?, ?)').run(randomUUID(), m.guild_id, characterId, t, this.g.now());
      return { ok: true };
    });
    return this.mine(characterId);
  }
}
