import { randomUUID } from 'node:crypto';
import { buildPlayerCombatant, expToNext, runCombat, sparOpponent, type Combatant } from '@sgz/core';
import { npcs } from '@sgz/data';
import { GameError } from './errors';
import type { Game } from './game';
import type { BondService } from './bonds';
import type { EncounterService } from './encounters';
import type { HistoryService } from './history';

type Row = Record<string, any>;

// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f]/g;
const clean = (s: unknown, max: number): string => String(s ?? '').replace(CONTROL_RE, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const realMs = (minutes: number, speed: number) => (minutes * 60_000) / Math.max(0.0001, speed);

/**
 * 同城互動:聊天、結伴、切磋。
 *  - 聊天:每座城一個聊天室,只有人在那座城(沒在旅途中)才能說話,也只讀得到那座城的話;
 *  - 結伴:兩位同城的玩家互相同意;伴侶在同一座城時,行程獎勵加成;
 *  - 切磋:和同城的玩家或江湖客友好比試,雙方生命都不受損,只有發起者得到一點經驗(有冷卻與每日上限)。
 */
export class CitySocialService {
  constructor(
    private readonly g: Game,
    private readonly hist?: HistoryService,
    private readonly bonds?: BondService,
    private readonly enc?: EncounterService,
  ) {}

  // ------------------------------------------------------------ 共用

  /** 人在城裡(沒在旅途中)才算;回傳所在城。 */
  private cityOf(characterId: string): string {
    this.g.settleTravel(characterId);
    return this.g.requireInCity(this.g.loadChar(characterId));
  }

  /** 某位真人目前所在的城;旅途中回傳 null。 */
  locationOf(characterId: string): string | null {
    const r = this.g.db.prepare('SELECT city_id, travel_to, travel_arrives_at FROM characters WHERE id = ?').get(characterId) as Row | undefined;
    if (!r) return null;
    const cs = this.g.cityState(r, this.g.now());
    return cs.traveling ? null : cs.cityId;
  }

  // ------------------------------------------------------------ 聊天

  messages(cityId: string, selfId: string) {
    const rows = this.g.db
      .prepare('SELECT m.id, m.text, m.created_at, m.character_id, c.name FROM city_messages m JOIN characters c ON c.id = m.character_id WHERE m.city_id = ? ORDER BY m.created_at DESC, m.rowid DESC LIMIT ?')
      .all(cityId, this.g.cfg.city.chatShow) as Row[];
    return rows.reverse().map((m) => ({ id: m.id as string, name: m.name as string, text: m.text as string, at: m.created_at as number, me: m.character_id === selfId }));
  }

  say(characterId: string, text: string, key?: string) {
    this.g.run(characterId, key, () => {
      const C = this.g.cfg.city;
      const cityId = this.cityOf(characterId);
      const t = clean(text, C.chatMax);
      if (!t) throw new GameError('EMPTY', '要說點什麼');
      const now = this.g.now();
      const last = this.g.db.prepare('SELECT MAX(created_at) AS t FROM city_messages WHERE character_id = ?').get(characterId) as { t: number | null };
      if (last.t !== null && now - last.t < C.chatCooldownSeconds * 1000) throw new GameError('TOO_FAST', '說得太快了,稍等一下');
      this.g.db.prepare('INSERT INTO city_messages (id, city_id, character_id, text, created_at) VALUES (?, ?, ?, ?, ?)').run(randomUUID(), cityId, characterId, t, now);
      this.g.db
        .prepare('DELETE FROM city_messages WHERE city_id = ? AND rowid NOT IN (SELECT rowid FROM city_messages WHERE city_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?)')
        .run(cityId, cityId, C.chatKeep);
      return { ok: true };
    });
  }

  // ------------------------------------------------------------ 結伴

  partnerOf(characterId: string): string | null {
    return ((this.g.db.prepare('SELECT partner_id FROM companions WHERE character_id = ?').get(characterId) as Row | undefined)?.partner_id as string | undefined) ?? null;
  }

  /** 伴侶與我在同一座城(都沒在旅途中)時的行程獎勵加成。 */
  companionBonus(characterId: string, cityId: string): number {
    const p = this.partnerOf(characterId);
    if (!p) return 0;
    return this.locationOf(p) === cityId ? this.g.cfg.city.companionBonus : 0;
  }

  private inviteTtl(): number {
    return realMs(this.g.cfg.city.inviteMinutes, this.g.cfg.gameSpeed);
  }

  /** 我的結伴狀態:伴侶、收到的邀請、送出的邀請。 */
  companionView(characterId: string, cityId: string) {
    const now = this.g.now();
    const ttl = this.inviteTtl();
    const p = this.partnerOf(characterId);
    const partner = p
      ? (() => {
          const r = this.g.db.prepare('SELECT id, name, level FROM characters WHERE id = ?').get(p) as Row;
          return { id: r.id as string, name: r.name as string, level: r.level as number, together: this.locationOf(p) === cityId };
        })()
      : null;
    const incoming = (this.g.db
      .prepare('SELECT i.from_id, i.created_at, c.name, c.level FROM companion_invites i JOIN characters c ON c.id = i.from_id WHERE i.to_id = ? AND i.created_at > ? ORDER BY i.created_at DESC')
      .all(characterId, now - ttl) as Row[]).map((x) => ({ fromId: x.from_id as string, name: x.name as string, level: x.level as number, at: x.created_at as number }));
    const sent = (this.g.db.prepare('SELECT to_id FROM companion_invites WHERE from_id = ? AND created_at > ?').all(characterId, now - ttl) as Row[]).map((x) => x.to_id as string);
    return { partner, incoming, sent, bonusPct: Math.round(this.g.cfg.city.companionBonus * 100) };
  }

  invite(characterId: string, targetId: string, key?: string) {
    this.g.run(characterId, key, () => {
      const cityId = this.cityOf(characterId);
      const now = this.g.now();
      if (targetId === characterId) throw new GameError('SELF', '不能和自己結伴');
      const t = this.g.db.prepare('SELECT id, is_npc FROM characters WHERE id = ?').get(targetId) as Row | undefined;
      if (!t || t.is_npc) throw new GameError('BAD_TARGET', '只能邀請其他玩家結伴', 404);
      if (this.locationOf(targetId) !== cityId) throw new GameError('NOT_HERE', '對方不在這座城裡');
      if (this.partnerOf(characterId)) throw new GameError('HAS_PARTNER', '你已經有伴侶了,要先解除');
      if (this.partnerOf(targetId)) throw new GameError('TARGET_HAS_PARTNER', '對方已經有伴侶了');
      const ttl = this.inviteTtl();
      const mine = (this.g.db.prepare('SELECT COUNT(*) AS n FROM companion_invites WHERE from_id = ? AND created_at > ?').get(characterId, now - ttl) as { n: number }).n;
      if (mine >= 3) throw new GameError('TOO_MANY', '送出的邀請太多了,等對方回應');
      // 對方也邀請了我:直接成立
      const back = this.g.db.prepare('SELECT 1 FROM companion_invites WHERE from_id = ? AND to_id = ? AND created_at > ?').get(targetId, characterId, now - ttl);
      if (back) {
        this.pair(characterId, targetId, now);
        return { ok: true };
      }
      this.g.db.prepare('INSERT INTO companion_invites (from_id, to_id, created_at) VALUES (?, ?, ?) ON CONFLICT(from_id, to_id) DO UPDATE SET created_at = excluded.created_at').run(characterId, targetId, now);
      return { ok: true };
    });
  }

  private pair(a: string, b: string, now: number): void {
    this.g.db.prepare('DELETE FROM companion_invites WHERE from_id IN (?, ?) OR to_id IN (?, ?)').run(a, b, a, b);
    const ins = this.g.db.prepare('INSERT INTO companions (character_id, partner_id, since) VALUES (?, ?, ?)');
    ins.run(a, b, now);
    ins.run(b, a, now);
  }

  /** 回應邀請。接受時雙方必須在同一座城。 */
  respond(characterId: string, fromId: string, accept: boolean, key?: string) {
    this.g.run(characterId, key, () => {
      const now = this.g.now();
      const inv = this.g.db.prepare('SELECT created_at FROM companion_invites WHERE from_id = ? AND to_id = ?').get(fromId, characterId) as Row | undefined;
      if (!inv || now - inv.created_at > this.inviteTtl()) throw new GameError('NO_INVITE', '這份邀請已經失效', 404);
      if (!accept) {
        this.g.db.prepare('DELETE FROM companion_invites WHERE from_id = ? AND to_id = ?').run(fromId, characterId);
        return { ok: true };
      }
      const cityId = this.cityOf(characterId);
      if (this.locationOf(fromId) !== cityId) throw new GameError('NOT_HERE', '邀請你的人已經不在這座城了');
      if (this.partnerOf(characterId)) throw new GameError('HAS_PARTNER', '你已經有伴侶了,要先解除');
      if (this.partnerOf(fromId)) throw new GameError('TARGET_HAS_PARTNER', '對方已經有伴侶了');
      this.pair(characterId, fromId, now);
      return { ok: true };
    });
  }

  dissolve(characterId: string, key?: string) {
    this.g.run(characterId, key, () => {
      const p = this.partnerOf(characterId);
      if (!p) throw new GameError('NO_PARTNER', '你沒有伴侶');
      this.g.db.prepare('DELETE FROM companions WHERE character_id IN (?, ?)').run(characterId, p);
      return { ok: true };
    });
  }

  // ------------------------------------------------------------ 切磋

  private combatantOf(characterId: string, full = true): { c: Combatant; level: number; name: string } {
    const r = this.g.loadChar(characterId);
    const equipped = this.g.equippedOf(this.g.loadItems(characterId));
    const live = this.g.liveState(r, equipped, this.g.now());
    const c = buildPlayerCombatant({ name: r.name, level: r.level, trained: live.trained, equipped, temporary: live.temp, hp: full ? live.max : Math.floor(live.hp.hp) }, this.g.cfg);
    return { c, level: r.level, name: r.name };
  }

  /** 我最近的切磋(我發起的與別人找我的)。 */
  history(characterId: string, limit = 8) {
    const rows = this.g.db
      .prepare(
        `SELECT s.id, s.a_id, s.b_id, s.b_name, s.a_won, s.battle_id, s.created_at, a.name AS a_name
         FROM spars s JOIN characters a ON a.id = s.a_id
         WHERE s.a_id = ? OR s.b_id = ? ORDER BY s.created_at DESC, s.rowid DESC LIMIT ?`,
      )
      .all(characterId, characterId, limit) as Row[];
    return rows.map((s) => {
      const mineStart = s.a_id === characterId;
      return {
        id: s.id as string,
        at: s.created_at as number,
        opponent: mineStart ? (s.b_name as string) : (s.a_name as string),
        initiated: mineStart,
        won: mineStart ? !!s.a_won : !s.a_won,
        battleId: mineStart ? ((s.battle_id as string | null) ?? null) : null,
      };
    });
  }

  /** 今天(滾動 24 遊戲小時)還能切磋幾次。 */
  sparsLeft(characterId: string): number {
    const C = this.g.cfg.city;
    const since = this.g.now() - realMs(24 * 60, this.g.cfg.gameSpeed);
    const n = (this.g.db.prepare('SELECT COUNT(*) AS n FROM spars WHERE a_id = ? AND created_at > ?').get(characterId, since) as { n: number }).n;
    return Math.max(0, C.sparDailyMax - n);
  }

  /** 對這位對手還要多久才能再切磋(毫秒);0 表示可以。 */
  sparReadyIn(characterId: string, bId: string | null, bName: string): number {
    const last = (bId
      ? this.g.db.prepare('SELECT MAX(created_at) AS t FROM spars WHERE a_id = ? AND b_id = ?').get(characterId, bId)
      : this.g.db.prepare('SELECT MAX(created_at) AS t FROM spars WHERE a_id = ? AND b_id IS NULL AND b_name = ?').get(characterId, bName)) as { t: number | null };
    if (last.t === null) return 0;
    return Math.max(0, last.t + realMs(this.g.cfg.city.sparCooldownMinutes, this.g.cfg.gameSpeed) - this.g.now());
  }

  /**
   * 切磋。target 是同城玩家的角色 id,或 `npc:名字`(必須是此刻在這座城的江湖客,由城內名冊檢查)。
   * @param npcHere 此刻在這座城的江湖客名單(由 CityLifeService 提供)
   */
  spar(characterId: string, target: string, npcHere: (cityId: string) => Set<string>, key?: string) {
    const done = this.g.run(characterId, key, () => {
      const cfg = this.g.cfg;
      const C = cfg.city;
      const cityId = this.cityOf(characterId);
      const now = this.g.now();
      const me = this.g.loadChar(characterId);
      let bId: string | null = null;
      let bName: string;
      let opp: Combatant;
      let tag: string;
      if (target.startsWith('fig:')) {
        const fig = (this.hist?.figuresAt(cityId) ?? []).find((d) => d.id === target.slice(4));
        if (!fig) throw new GameError('NOT_HERE', '這位人物不在這座城裡', 404);
        const mine = this.combatantOf(characterId);
        opp = sparOpponent(mine.c, fig.name, fig.level, me.level, cfg).combatant;
        bName = fig.name;
        tag = '歷史人物';
      } else if (target.startsWith('npc:')) {
        const name = target.slice(4);
        if (!npcHere(cityId).has(name)) throw new GameError('NOT_HERE', '這位江湖客不在這座城裡', 404);
        const row = this.g.db.prepare('SELECT level FROM characters WHERE name = ? AND is_npc = 1').get(name) as Row | undefined;
        if (!row || !npcs.some((n) => n.name === name)) throw new GameError('BAD_TARGET', '找不到這位江湖客', 404);
        const mine = this.combatantOf(characterId);
        opp = sparOpponent(mine.c, name, row.level as number, me.level, cfg).combatant;
        bName = name;
        tag = '江湖客';
      } else {
        if (target === characterId) throw new GameError('SELF', '不能和自己切磋');
        const t = this.g.db.prepare('SELECT id, is_npc FROM characters WHERE id = ?').get(target) as Row | undefined;
        if (!t || t.is_npc) throw new GameError('BAD_TARGET', '找不到這位武將', 404);
        if (this.locationOf(target) !== cityId) throw new GameError('NOT_HERE', '對方不在這座城裡');
        const o = this.combatantOf(target);
        opp = o.c;
        bId = target;
        bName = o.name;
        tag = '武將';
      }
      if (this.sparsLeft(characterId) < 1) throw new GameError('DAILY_LIMIT', '今天切磋夠多了,明天再來');
      const wait = this.sparReadyIn(characterId, bId, bName);
      if (wait > 0) throw new GameError('COOLDOWN', '剛和這位比試過,稍後再切磋');

      const seed = this.g.seedSource();
      const mine = this.combatantOf(characterId);
      const result = runCombat({ seed, attacker: mine.c, defender: opp, config: cfg });
      const won = result.winner === 'a';
      // 請教:和已相識的歷史人物切磋,經驗加成
      const figId = target.startsWith('fig:') ? target.slice(4) : null;
      const consult = figId && this.bonds ? this.bonds.sparBonus(characterId, figId) : 0;
      const exp = Math.max(1, Math.round(expToNext(me.level, cfg) * C.sparExpPct * (won ? 1 : C.sparLossFactor) * (1 + consult)));
      const g = this.g.award(characterId, { exp });
      const id = randomUUID();
      const bid = randomUUID();
      const report = {
        playerName: me.name,
        player: mine.c,
        enemy: opp,
        enemyInfo: { id: `spar:${bId ?? bName}`, name: `${bName}(切磋)`, level: opp.level, art: 'officer', tag: `切磋 · ${tag}` },
        hpBefore: mine.c.maxHp,
        result,
        spar: true,
      };
      this.g.db
        .prepare('INSERT INTO battles (id, character_id, enemy_id, enemy_level, seed, won, report, rewards, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(bid, characterId, `spar:${bId ?? bName}`, opp.level, seed, won ? 1 : 0, JSON.stringify(report), JSON.stringify({ exp, gold: 0, fame: 0, item: null, levelsGained: g.levelsGained, newLevel: g.level }), now);
      this.g.db.prepare('INSERT INTO spars (id, a_id, b_id, b_name, a_won, battle_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, characterId, bId, bName, won ? 1 : 0, bid, now);
      this.g.events.emit({ type: 'SparDone', characterId, targetId: target, won });
      const encounter = this.enc ? this.enc.roll(characterId, 'spar', cityId, bid, { figureId: figId ?? undefined }) : null;
      return { bid, encounter, consult: consult > 0 };
    });
    return { battleId: done.bid, battle: this.g.getBattle(characterId, done.bid), encounter: done.encounter, consult: done.consult };
  }
}

