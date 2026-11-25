import { randomBytes, randomInt, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import {
  ATTRS,
  activeBoons,
  activeTemporary,
  describePartyRounds,
  activeEvents,
  dailyCooldownMs,
  eventMultipliers,
  guildBonus,
  guildLevel,
  msToNextOf,
  rankIndex,
  rankName,
  regenPoints,
  rollMaterialDrop,
  emptyMaterials,
  MATERIALS,
  type Materials,
  addExp,
  rankOf,
  type Effect,
  attributeDetails,
  bagCapacity,
  buildEnemyCombatant,
  buildPlayerCombatant,
  canEquip,
  checkTrain,
  computeRewards,
  createRng,
  critChance,
  describeRounds,
  doubleChance,
  expToNext,
  firstFreeCell,
  generateItem,
  gameDate,
  hpPerHour,
  isValidCell,
  maxHp,
  msToNextPoint,
  regenExpeditionPoints,
  regenHp,
  rollLoot,
  runCombat,
  type Attr,
  type AttrRecord,
  type BalanceConfig,
  type Cell,
  type Equipped,
  type Item,
  type Slot,
  SLOTS,
} from '@sgz/core';
import { ambitionById, activeEras, factionLordAt, factionNameAt, affixes, cities, enemies, factionById, skillById, itemTemplates, seasonalEvents, startCityId, starterWeaponTemplateId } from '@sgz/data';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
import { transaction, type Db } from './db';
import { EventBus } from './events';
import { GameError } from './errors';

type Row = Record<string, any>;

export interface GameOptions {
  db: Db;
  config: BalanceConfig;
  /** 目前時間(毫秒)。測試可以注入假時鐘。 */
  clock?: () => number;
  /** 戰鬥種子來源。測試可以注入固定值。 */
  seedSource?: () => number;
}

interface ItemRow {
  item: Item;
  location: 'bag' | 'equip' | 'merc';
  mercId: string | null;
  slot: Slot | null;
  page: number | null;
  cell: number | null;
}

const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;

export class Game {
  readonly db: Db;
  readonly cfg: BalanceConfig;
  private readonly clock: () => number;
  readonly events = new EventBus();
  readonly seedSource: () => number;

  constructor(opts: GameOptions) {
    this.db = opts.db;
    this.cfg = opts.config;
    this.clock = opts.clock ?? Date.now;
    this.seedSource = opts.seedSource ?? (() => randomInt(1, 2 ** 31 - 1));
    const epoch = this.db.prepare("SELECT value FROM meta WHERE key = 'world_epoch'").get() as Row | undefined;
    if (!epoch) this.db.prepare("INSERT INTO meta (key, value) VALUES ('world_epoch', ?)").run(String(this.clock()));
  }

  now(): number {
    return this.clock();
  }

  /** 遊戲日曆(年月日):依 balance.calendar 與遊戲速度推算。 */
  date(now: number = this.now()) {
    const c = this.cfg.calendar;
    return gameDate(now, this.worldEpoch(), c.startYear, c.realHoursPerGameDay / Math.max(0.0001, this.cfg.gameSpeed));
  }

  /** 勢力目前的名稱與君主(歷史時間軸會改名、換君主)。 */
  factionName(id: string): string {
    const f = factionById.get(id);
    return f ? factionNameAt(id, this.date().year, f.name) : id;
  }
  factionLord(id: string): string {
    const f = factionById.get(id);
    return f ? factionLordAt(id, this.date().year, f.lord) : '';
  }

  worldEpoch(): number {
    const r = this.db.prepare("SELECT value FROM meta WHERE key = 'world_epoch'").get() as Row;
    return Number(r.value);
  }

  /** 仕官的勢力與官階(沒有仕官就是 null)。 */
  /** 官階特權:部將名額、在自己勢力的城池的折扣。沒仕官的人沒有特權(但也不受任何限制)。 */
  rankPerks(characterId: string, cityId?: string) {
    const m = this.db.prepare('SELECT faction_id, contribution FROM faction_members WHERE character_id = ?').get(characterId) as Row | undefined;
    if (!m) return { rank: 0, rosterBonus: 0, discount: 0, discountAtRank: 0, ownCity: false };
    const idx = rankIndex(m.contribution, this.cfg);
    const city = cityId ? (this.db.prepare('SELECT faction_id FROM city_state WHERE city_id = ?').get(cityId) as Row | undefined) : undefined;
    const ownCity = !!city && city.faction_id === m.faction_id;
    const M = this.cfg.merit;
    return {
      rank: idx,
      rosterBonus: Math.floor(idx / 2) * M.rosterPerTwoRanks,
      discount: ownCity ? Math.min(M.discountCap, idx * M.discountPerRank) : 0,
      discountAtRank: Math.min(M.discountCap, idx * M.discountPerRank),
      ownCity,
    };
  }

  /** 套用官階折扣(至少 1 金幣,免費的維持免費)。 */
  discounted(price: number, discount: number): number {
    return price <= 0 ? 0 : Math.max(1, Math.round(price * (1 - discount)));
  }

  factionBrief(characterId: string): { id: string; name: string; rank: string; contribution: number } | null {
    const m = this.db.prepare('SELECT faction_id, contribution FROM faction_members WHERE character_id = ?').get(characterId) as Row | undefined;
    if (!m) return null;
    return { id: m.faction_id, name: this.factionName(m.faction_id), rank: rankName(rankIndex(m.contribution, this.cfg), this.cfg), contribution: m.contribution };
  }

  /** 最近的傳聞(新的在前)。 */
  recentFeed(limit = 12) {
    const rows = this.db.prepare('SELECT at, kind, text FROM world_feed ORDER BY id DESC LIMIT ?').all(Math.min(50, Math.max(1, Math.floor(limit) || 12))) as Row[];
    return { serverTime: this.now(), feed: rows.map((r) => ({ at: r.at as number, kind: r.kind as string, text: r.text as string })) };
  }

  isNpc(characterId: string): boolean {
    const r = this.db.prepare('SELECT is_npc FROM characters WHERE id = ?').get(characterId) as Row | undefined;
    return r?.is_npc === 1;
  }

  /** 第幾個「遊戲日」(每 24 遊戲小時一格,和切磋的每日次數同一個尺度;不是日曆上的日)。 */
  dayKey(now: number = this.now()): number {
    return Math.floor(((now - this.worldEpoch()) * Math.max(0.0001, this.cfg.gameSpeed)) / 86_400_000);
  }

  /**
   * 寫一筆年表。uniq 不為空時全服只會有一筆(「第一位」用),已存在就不寫。
   * @returns 是否真的寫入
   */
  addChronicle(kind: string, text: string, opts: { cityId?: string; factionId?: string; characterId?: string; uniq?: string } = {}): boolean {
    const d = this.date();
    const r = this.db
      .prepare('INSERT OR IGNORE INTO chronicle (at, year, month, kind, city_id, faction_id, character_id, uniq, text) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(this.now(), d.year, d.month, kind, opts.cityId ?? null, opts.factionId ?? null, opts.characterId ?? null, opts.uniq ?? null, text);
    return Number(r.changes) === 1;
  }

  /** 寫一則江湖傳聞,並只保留最近的幾筆。 */
  addFeed(kind: string, text: string): void {
    this.db.prepare('INSERT INTO world_feed (at, kind, text) VALUES (?, ?, ?)').run(this.now(), kind, text);
    this.db.prepare('DELETE FROM world_feed WHERE id <= (SELECT MAX(id) FROM world_feed) - ?').run(this.cfg.npc.feedMax);
  }

  // ---------------------------------------------------------------- 帳號

  register(username: string, password: string): { token: string } {
    if (!USERNAME_RE.test(username)) throw new GameError('BAD_USERNAME', '帳號需為 3–20 個英數字或底線');
    if (typeof password !== 'string' || password.length < 6 || password.length > 100)
      throw new GameError('BAD_PASSWORD', '密碼至少 6 個字元');
    return transaction(this.db, () => {
      const exists = this.db.prepare('SELECT 1 FROM accounts WHERE username = ?').get(username);
      if (exists) throw new GameError('USERNAME_TAKEN', '這個帳號已經有人使用', 409);
      const id = randomUUID();
      const salt = randomBytes(16).toString('hex');
      const hash = scryptSync(password, salt, 64).toString('hex');
      this.db
        .prepare('INSERT INTO accounts (id, username, salt, pass_hash, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(id, username, salt, hash, this.now());
      return { token: this.newSession(id) };
    });
  }

  login(username: string, password: string): { token: string } {
    const acc = this.db.prepare('SELECT * FROM accounts WHERE username = ?').get(String(username)) as Row | undefined;
    const fail = () => new GameError('BAD_LOGIN', '帳號或密碼錯誤', 401);
    if (!acc || !acc.pass_hash) throw fail(); // NPC 的帳號沒有密碼,不能登入
    const hash = scryptSync(String(password), acc.salt, 64);
    const expected = Buffer.from(acc.pass_hash, 'hex');
    if (hash.length !== expected.length || !timingSafeEqual(hash, expected)) throw fail();
    return { token: this.newSession(acc.id) };
  }

  newSession(accountId: string): string {
    const token = randomBytes(32).toString('hex');
    this.db.prepare('INSERT INTO sessions (token, account_id, created_at) VALUES (?, ?, ?)').run(token, accountId, this.now());
    return token;
  }

  /** 回傳帳號 ID;token 無效則丟出 401。 */
  authenticate(token: string | undefined): string {
    if (!token) throw new GameError('UNAUTHORIZED', '請先登入', 401);
    const s = this.db.prepare('SELECT account_id FROM sessions WHERE token = ?').get(token) as Row | undefined;
    if (!s) throw new GameError('UNAUTHORIZED', '登入已失效,請重新登入', 401);
    return s.account_id;
  }

  logout(token: string): void {
    this.db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  }

  characterIdOf(accountId: string): string | null {
    const r = this.db.prepare('SELECT id FROM characters WHERE account_id = ?').get(accountId) as Row | undefined;
    return r ? r.id : null;
  }

  requireCharacterId(accountId: string): string {
    const id = this.characterIdOf(accountId);
    if (!id) throw new GameError('NO_CHARACTER', '請先建立武將', 409);
    return id;
  }

  // ---------------------------------------------------------------- 建立角色

  createCharacter(accountId: string, input: { name: string; gender: string; avatar: number }) {
    const name = String(input.name ?? '').trim();
    if (name.length < 2 || name.length > 8) throw new GameError('BAD_NAME', '武將名稱需為 2–8 個字');
    if (/[<>&"'\\\s]/.test(name)) throw new GameError('BAD_NAME', '名稱含有不允許的字元');
    if (input.gender !== 'male' && input.gender !== 'female') throw new GameError('BAD_GENDER', '請選擇性別');
    const avatar = Number(input.avatar);
    if (!Number.isInteger(avatar) || avatar < 0 || avatar > 11) throw new GameError('BAD_AVATAR', '請選擇肖像');

    const id = randomUUID();
    transaction(this.db, () => {
      if (this.characterIdOf(accountId)) throw new GameError('HAS_CHARACTER', '你已經有武將了', 409);
      if (this.db.prepare('SELECT 1 FROM characters WHERE name = ?').get(name))
        throw new GameError('NAME_TAKEN', '這個名稱已經有人使用', 409);
      const now = this.now();
      const hp = maxHp(1, this.cfg.attributes.start, this.cfg);
      this.db
        .prepare(
          `INSERT INTO characters (id, account_id, name, gender, avatar, level, exp, gold, jade, fame,
             hp, hp_updated_at, exp_points, exp_points_updated_at, city_id, created_at)
           VALUES (?, ?, ?, ?, ?, 1, 0, ?, ?, 0, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id, accountId, name, input.gender, avatar,
          this.cfg.start.gold, this.cfg.start.jade,
          hp, now, this.cfg.points.action.max, now, startCityId, now,
        );
      // 新手武器:固定為沒有詞綴的凡品環首刀,直接裝備
      const tmpl = itemTemplates.find((t) => t.id === starterWeaponTemplateId)!;
      const weapon = generateItem(createRng(this.seedSource()), this.cfg, affixes, {
        id: randomUUID(), template: tmpl, itemLevel: 1, rarity: 'common', forceMods: 0,
      });
      this.insertItem(id, weapon, { location: 'equip', slot: 'weapon' });
    });
    return this.getOverview(id);
  }

  // ---------------------------------------------------------------- 讀取

  loadChar(id: string): Row {
    const r = this.db.prepare('SELECT * FROM characters WHERE id = ?').get(id) as Row | undefined;
    if (!r) throw new GameError('NO_CHARACTER', '找不到武將', 404);
    return r;
  }

  /** 評定的屬性歷練(舊資料沒有這幾欄時當成 0)。 */
  growthOf(r: Row): AttrRecord {
    return { str: r.g_str ?? 0, dex: r.g_dex ?? 0, agi: r.g_agi ?? 0, con: r.g_con ?? 0, cha: r.g_cha ?? 0, int: r.g_int ?? 0 };
  }

  trainedOf(r: Row): AttrRecord {
    return { str: r.t_str, dex: r.t_dex, agi: r.t_agi, con: r.t_con, cha: r.t_cha, int: r.t_int };
  }

  loadItems(characterId: string): ItemRow[] {
    const rows = this.db.prepare('SELECT * FROM items WHERE character_id = ?').all(characterId) as Row[];
    return rows.map((r) => ({
      item: { ...(JSON.parse(r.data) as Item), id: r.id },
      location: r.location,
      mercId: r.merc_id ?? null,
      slot: r.slot,
      page: r.page,
      cell: r.cell,
    }));
  }

  equippedOf(items: ItemRow[]): Equipped {
    const e: Equipped = {};
    for (const it of items) if (it.location === 'equip' && it.slot) e[it.slot] = it.item;
    return e;
  }

  bagCells(items: ItemRow[]): Cell[] {
    return items.filter((i) => i.location === 'bag').map((i) => ({ page: i.page!, cell: i.cell! }));
  }

  insertItem(
    characterId: string,
    item: Item,
    where: { location: 'bag'; page: number; cell: number } | { location: 'equip'; slot: Slot },
  ): void {
    this.db
      .prepare('INSERT INTO items (id, character_id, data, location, slot, page, cell, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(
        item.id, characterId, JSON.stringify(item), where.location,
        where.location === 'equip' ? where.slot : null,
        where.location === 'bag' ? where.page : null,
        where.location === 'bag' ? where.cell : null,
        this.now(),
      );
  }

  loadEffects(characterId: string): Effect[] {
    const rows = this.db.prepare('SELECT attr, amount, expires_at FROM effects WHERE character_id = ?').all(characterId) as Row[];
    return rows.map((r) => ({ attr: r.attr as Attr, amount: r.amount as number, expiresAt: r.expires_at as number }));
  }

  /** 套用時間回復後的即時狀態(只算,不寫入)。 */
  liveState(r: Row, equipped: Equipped, now: number) {
    const raw = this.trainedOf(r);
    const growth = this.growthOf(r);
    // 回傳的 trained 是「訓練 + 歷練」:所有戰鬥都拿它去組戰鬥員。明細裡兩者分開列。
    const trained: AttrRecord = { str: raw.str + growth.str, dex: raw.dex + growth.dex, agi: raw.agi + growth.agi, con: raw.con + growth.con, cha: raw.cha + growth.cha, int: raw.int + growth.int };
    const effects = this.loadEffects(r.id);
    const temp = activeTemporary(effects, now);
    const attrs = attributeDetails({ level: r.level, trained: raw, growth, equipped, temporary: temp }, this.cfg);
    const max = maxHp(r.level, attrs.con.effective, this.cfg);
    const ap = regenExpeditionPoints({ points: r.exp_points, updatedAt: r.exp_points_updated_at }, now, this.cfg);
    const hp = regenHp({ hp: r.hp, updatedAt: r.hp_updated_at }, now, max, attrs.int.effective, this.cfg);
    return { trained, attrs, max, ap, hp, temp, effects: effects.filter((e) => e.expiresAt > now) };
  }

  /** 目前所在城池;旅行中則回傳目的地與到達時間。 */
  cityState(r: Row, now: number): { cityId: string; traveling: boolean; to: string | null; arrivesAt: number | null } {
    if (r.travel_to && r.travel_arrives_at != null) {
      if (now >= r.travel_arrives_at) return { cityId: r.travel_to, traveling: false, to: null, arrivesAt: null };
      return { cityId: r.city_id, traveling: true, to: r.travel_to, arrivesAt: r.travel_arrives_at };
    }
    return { cityId: r.city_id, traveling: false, to: null, arrivesAt: null };
  }

  guildOf(characterId: string): { id: string; name: string; level: number; role: string } | null {
    const row = this.db
      .prepare('SELECT g.id, g.name, g.donated_total AS d, m.role FROM guild_members m JOIN guilds g ON g.id = m.guild_id WHERE m.character_id = ?')
      .get(characterId) as { id: string; name: string; d: number; role: string } | undefined;
    return row ? { id: row.id, name: row.name, level: guildLevel(row.d, this.cfg), role: row.role } : null;
  }

  /** 活動與小隊對獎勵的加成。 */
  rewardMult(characterId: string): { gold: number; exp: number; drop: number; month: number } {
    const d = this.date();
    const month = d.month;
    const ev = eventMultipliers(seasonalEvents, month);
    for (const e of activeEras(d)) {
      ev.gold *= e.buff.goldMult;
      ev.exp *= e.buff.expMult;
      ev.drop *= e.buff.dropMult;
    }
    const row = this.db
      .prepare('SELECT g.donated_total AS d FROM guild_members m JOIN guilds g ON g.id = m.guild_id WHERE m.character_id = ?')
      .get(characterId) as { d: number } | undefined;
    const gb = row ? guildBonus(guildLevel(row.d, this.cfg), this.cfg) : { gold: 0, exp: 0 };
    // 奇策(道具):一段時間內經驗、金幣、掉寶提高
    const boon = activeBoons(this.loadEffects(characterId), this.now());
    return { gold: ev.gold * (1 + gb.gold) * (1 + boon.gold), exp: ev.exp * (1 + gb.exp) * (1 + boon.exp), drop: ev.drop * (1 + boon.drop), month };
  }

  /** 時代對戰功的加成:所屬勢力是目前某個時代的主角勢力時,戰功乘上倍率(多個時代不疊加)。 */
  eraMeritMult(characterId: string): number {
    const f = (this.db.prepare('SELECT faction_id FROM faction_members WHERE character_id = ?').get(characterId) as { faction_id: string } | undefined)?.faction_id;
    if (!f) return 1;
    return activeEras(this.date()).some((e) => e.buff.factions?.includes(f)) ? this.cfg.merit.eraFactionMult : 1;
  }

  /** 替已仕官的玩家累積戰功(套用時代加成)。回傳實際加的數量,沒仕官就是 0。 */
  addMerit(characterId: string, base: number): number {
    const n = Math.round(base * this.eraMeritMult(characterId));
    if (n <= 0) return 0;
    const r = this.db.prepare('UPDATE faction_members SET contribution = contribution + ? WHERE character_id = ?').run(n, characterId);
    return Number(r.changes) === 1 ? n : 0;
  }

  /** 旅行已到達就寫入資料庫。必須在交易內呼叫。 */
  settleTravel(characterId: string): void {
    const r = this.loadChar(characterId);
    if (r.travel_to && r.travel_arrives_at != null && this.now() >= r.travel_arrives_at) {
      const upd = this.db
        .prepare('UPDATE characters SET city_id = travel_to, travel_to = NULL, travel_arrives_at = NULL WHERE id = ? AND travel_to = ?')
        .run(characterId, r.travel_to);
      if (Number(upd.changes) === 1) this.events.emit({ type: 'Arrived', characterId, cityId: r.travel_to as string, at: r.travel_arrives_at as number });
    }
  }

  /** 需要在城裡才能做的事:旅行中不行。 */
  requireInCity(r: Row): string {
    const st = this.cityState(r, this.now());
    if (st.traveling) throw new GameError('TRAVELING', '旅途中,抵達後才能這麼做');
    return st.cityId;
  }

  /** 統一發放獎勵(經驗、金幣、名望、玉石),處理升級與生命。必須在交易內呼叫。 */
  award(characterId: string, rw: { exp?: number; gold?: number; fame?: number; jade?: number }) {
    const r = this.loadChar(characterId);
    const equipped = this.equippedOf(this.loadItems(characterId));
    const now = this.now();
    const live = this.liveState(r, equipped, now);
    const g = addExp(r.level, r.exp, rw.exp ?? 0, this.cfg);
    let hp = live.hp.hp;
    if (g.levelsGained > 0) {
      const newMax = maxHp(g.level, live.attrs.con.effective, this.cfg);
      hp = Math.min(newMax, hp + (newMax - live.max));
    }
    this.db
      .prepare('UPDATE characters SET level = ?, exp = ?, gold = gold + ?, fame = fame + ?, jade = jade + ?, hp = ?, hp_updated_at = ?, exp_points = ?, exp_points_updated_at = ? WHERE id = ?')
      .run(g.level, g.exp, rw.gold ?? 0, rw.fame ?? 0, rw.jade ?? 0, hp, now, live.ap.points, live.ap.updatedAt, characterId);
    if (g.levelsGained > 0) this.events.emit({ type: 'LevelReached', characterId, level: g.level });
    if ((rw.fame ?? 0) > 0) this.events.emit({ type: 'FameChanged', characterId, fame: this.loadChar(characterId).fame });
    return { level: g.level, levelsGained: g.levelsGained };
  }

  /** 志向立下的稱號(還沒立名就是 null)。放在角色資料裡,讓標頭與各頁都能顯示。 */
  ambitionTitle(characterId: string): string | null {
    const row = this.db
      .prepare('SELECT a.path AS path, (SELECT MAX(stage) FROM ambition_stages s WHERE s.character_id = a.character_id AND s.path = a.path) AS stage FROM ambitions a WHERE a.character_id = ?')
      .get(characterId) as { path: string; stage: number | null } | undefined;
    if (!row || !row.stage) return null;
    return ambitionById.get(row.path)?.stages[row.stage - 1]?.title ?? null;
  }

  getOverview(characterId: string) {
    const r = this.loadChar(characterId);
    const items = this.loadItems(characterId);
    const equipped = this.equippedOf(items);
    const now = this.now();
    const live = this.liveState(r, equipped, now);
    const combatant = buildPlayerCombatant({ name: r.name, level: r.level, trained: live.trained, equipped, temporary: live.temp }, this.cfg);
    const cs = this.cityState(r, now);
    const city = cities.find((c) => c.id === cs.cityId)!;
    return {
      serverTime: now,
      id: r.id as string,
      name: r.name as string,
      gender: r.gender as string,
      avatar: r.avatar as number,
      level: r.level as number,
      exp: r.exp as number,
      expToNext: expToNext(r.level, this.cfg),
      maxLevel: this.cfg.level.max,
      gold: r.gold as number,
      jade: r.jade as number,
      fame: r.fame as number,
      wins: r.wins as number,
      losses: r.losses as number,
      hp: Math.floor(live.hp.hp),
      maxHp: live.max,
      hpPerHour: Math.round(hpPerHour(live.max, live.attrs.int.effective, this.cfg)),
      points: {
        action: {
          current: live.ap.points,
          max: this.cfg.points.action.max,
          msToNext: msToNextPoint(live.ap, now, this.cfg),
        },
      },
      materials: this.getMaterials(characterId),
      mailCount: (this.db.prepare('SELECT COUNT(*) AS n FROM mailbox WHERE character_id = ? AND claimed_at IS NULL').get(characterId) as { n: number }).n,
      dailyAvailable: r.daily_last_at === null || r.daily_last_at === undefined || now >= r.daily_last_at + dailyCooldownMs(this.cfg),
      events: activeEvents(seasonalEvents, this.date(now).month).map((e) => ({ id: e.id, name: e.name, description: e.description, goldMult: e.goldMult, expMult: e.expMult, dropMult: e.dropMult })),
      guild: this.guildOf(characterId),
      // 與 points.action 相同(舊版的政務點數已併入行動力),保留給天下相關頁面使用
      gov: { current: live.ap.points, max: this.cfg.points.action.max, msToNext: msToNextPoint(live.ap, now, this.cfg) },
      faction: this.factionBrief(characterId),
      perks: this.rankPerks(characterId, cs.cityId),
      city: { id: city.id, name: city.name },
      travel: cs.traveling ? { to: cs.to, toName: cities.find((c) => c.id === cs.to)?.name ?? '', arrivesAt: cs.arrivesAt } : null,
      rank: rankOf(r.fame).name,
      title: this.ambitionTitle(characterId),
      effects: live.effects.map((e) => ({ attr: e.attr, amount: e.amount, expiresAt: e.expiresAt })),
      date: this.date(now),
      attributes: live.attrs,
      combat: {
        minDamage: combatant.minDamage,
        maxDamage: combatant.maxDamage,
        armor: combatant.armor,
        block: combatant.block,
        crit: critChance(combatant, this.cfg),
        double: doubleChance(combatant, this.cfg),
      },
      equipped,
    };
  }

  // ---------------------------------------------------------------- 冪等包裝

  /** 在交易內執行,並以冪等鍵擋掉重複送出的請求。 */
  run<T>(characterId: string, key: string | undefined, fn: () => T): T {
    return transaction(this.db, () => {
      if (key) {
        const prev = this.db
          .prepare('SELECT response FROM idempotency WHERE key = ? AND character_id = ?')
          .get(key, characterId) as Row | undefined;
        if (prev) return JSON.parse(prev.response) as T;
      }
      const result = fn();
      if (key) {
        this.db
          .prepare('INSERT INTO idempotency (key, character_id, response, created_at) VALUES (?, ?, ?, ?)')
          .run(key, characterId, JSON.stringify(result), this.now());
      }
      return result;
    });
  }

  // ---------------------------------------------------------------- 訓練

  train(characterId: string, attr: string, key?: string) {
    if (!(ATTRS as readonly string[]).includes(attr)) throw new GameError('BAD_ATTR', '未知的屬性');
    const a = attr as Attr;
    this.run(characterId, key, () => {
      const r = this.loadChar(characterId);
      const trained = this.trainedOf(r)[a];
      const check = checkTrain(trained, r.level, r.gold, this.cfg);
      if (!check.ok) {
        if (check.reason === 'cap') throw new GameError('TRAIN_CAP', '這項屬性已達目前等級的訓練上限');
        throw new GameError('NOT_ENOUGH_GOLD', `金幣不足,需要 ${check.cost} 金幣`);
      }
      // 條件更新:扣款與加點在同一句,金幣不足或已被改過則影響筆數為 0
      const res = this.db
        .prepare(`UPDATE characters SET gold = gold - ?, t_${a} = t_${a} + 1 WHERE id = ? AND gold >= ? AND t_${a} = ?`)
        .run(check.cost, characterId, check.cost, trained);
      if (Number(res.changes) !== 1) throw new GameError('CONFLICT', '資料已變動,請重試', 409);
      this.settleVitals(characterId);
      return { ok: true };
    });
    return this.getOverview(characterId);
  }

  /** 把即時的生命與點數寫回資料庫(屬性或裝備改變會影響最大生命,先結算再改)。 */
  settleVitals(characterId: string): void {
    const r = this.loadChar(characterId);
    const equipped = this.equippedOf(this.loadItems(characterId));
    const live = this.liveState(r, equipped, this.now());
    this.db
      .prepare('UPDATE characters SET hp = ?, hp_updated_at = ?, exp_points = ?, exp_points_updated_at = ? WHERE id = ?')
      .run(live.hp.hp, live.hp.updatedAt, live.ap.points, live.ap.updatedAt, characterId);
  }

  // ---------------------------------------------------------------- 材料

  getMaterials(characterId: string): Materials {
    const out = emptyMaterials();
    const rows = this.db.prepare('SELECT kind, count FROM materials WHERE character_id = ?').all(characterId) as Array<{ kind: string; count: number }>;
    for (const r of rows) if ((MATERIALS as readonly string[]).includes(r.kind)) out[r.kind as keyof Materials] = r.count;
    return out;
  }

  addMaterials(characterId: string, m: Partial<Materials>): void {
    for (const k of MATERIALS) {
      const n = m[k] ?? 0;
      if (n <= 0) continue;
      this.db
        .prepare('INSERT INTO materials (character_id, kind, count) VALUES (?, ?, ?) ON CONFLICT(character_id, kind) DO UPDATE SET count = count + excluded.count')
        .run(characterId, k, n);
    }
  }

  /** 扣材料。任何一種不夠就丟出例外(整筆交易回滾)。 */
  spendMaterials(characterId: string, cost: Partial<Materials>): void {
    for (const k of MATERIALS) {
      const n = cost[k] ?? 0;
      if (n <= 0) continue;
      const res = this.db
        .prepare('UPDATE materials SET count = count - ? WHERE character_id = ? AND kind = ? AND count >= ?')
        .run(n, characterId, k, n);
      if (Number(res.changes) !== 1) throw new GameError('NOT_ENOUGH_MATERIALS', '材料不足');
    }
  }

  // ---------------------------------------------------------------- 出征

  getExpedition(characterId: string) {
    const r = this.loadChar(characterId);
    const items = this.loadItems(characterId);
    const equipped = this.equippedOf(items);
    const live = this.liveState(r, equipped, this.now());
    const player = buildPlayerCombatant({ name: r.name, level: r.level, trained: live.trained, equipped, temporary: live.temp, hp: Math.floor(live.hp.hp) }, this.cfg);
    const cs = this.cityState(r, this.now());
    const city = cities.find((c) => c.id === cs.cityId)!;
    const cap = bagCapacity(this.cfg);
    return {
      city: { id: city.id, name: city.name },
      traveling: cs.traveling,
      points: live.ap.points,
      minHp: Math.ceil(live.max * this.cfg.hp.minFightPct),
      bagFree: cap - this.bagCells(items).length,
      regions: city.regions.map((reg) => ({
        id: reg.id,
        name: reg.name,
        description: reg.description,
        unlockLevel: reg.unlockLevel,
        locked: r.level < reg.unlockLevel,
        enemies: enemies
          .filter((e) => e.regionId === (reg.poolId ?? reg.id))
          .map((e) => {
            const lv = clamp(r.level, e.levelMin, e.levelMax);
            const enemy = buildEnemyCombatant(e, lv, this.cfg);
            // 以目前的生命估算勝算(生命低時勝算也會低),固定種子所以每次顯示一致
            let wins = 0;
            const N = 60;
            for (let i = 0; i < N; i++) {
              if (runCombat({ seed: 9000 + i, attacker: player, defender: enemy, config: this.cfg }).winner === 'a') wins++;
            }
            return {
              id: e.id,
              name: e.name,
              description: e.description,
              tag: e.tag,
              art: e.art,
              boss: !!e.boss,
              levelMin: e.levelMin,
              levelMax: e.levelMax,
              unlockLevel: e.unlockLevel,
              locked: r.level < e.unlockLevel,
              estimatedWinRate: wins / N,
            };
          }),
      })),
    };
  }

  fight(characterId: string, enemyId: string, key?: string) {
    const enemyDef = enemies.find((e) => e.id === enemyId);
    if (!enemyDef) throw new GameError('BAD_ENEMY', '找不到這個敵人', 404);

    const battleId = this.run(characterId, key, () => {
      const r = this.loadChar(characterId);
      const items = this.loadItems(characterId);
      const equipped = this.equippedOf(items);
      const now = this.now();
      const live = this.liveState(r, equipped, now);

      // 驗證
      const cityId = this.requireInCity(r);
      this.settleTravel(characterId);
      const city = cities.find((c) => c.id === cityId)!;
      const region = city.regions.find((x) => (x.poolId ?? x.id) === enemyDef.regionId);
      if (!region) throw new GameError('WRONG_CITY', '這個敵人不在你所在的城池');
      if (r.level < region.unlockLevel || r.level < enemyDef.unlockLevel)
        throw new GameError('LOCKED', `需要等級 ${Math.max(region.unlockLevel, enemyDef.unlockLevel)}`);
      if (live.ap.points < 1) throw new GameError('NO_POINTS', '行動力不足');
      const minHp = Math.ceil(live.max * this.cfg.hp.minFightPct);
      if (live.hp.hp < minHp)
        throw new GameError('HP_TOO_LOW', `生命過低(至少需要 ${minHp} 點),請等待生命回復`);
      const slot = firstFreeCell(this.bagCells(items), this.cfg);
      if (!slot) throw new GameError('BAG_FULL', '背包已滿,請先整理背包');

      // 戰鬥
      const seed = this.seedSource();
      const rng = createRng(seed);
      // 敵人的等級跟著玩家走(上下 1 級),但不超出這種敵人的等級範圍
      const enemyLevel = clamp(r.level + rng.int(-1, 1), enemyDef.levelMin, enemyDef.levelMax);
      const hpBefore = Math.max(1, Math.floor(live.hp.hp));
      const player = buildPlayerCombatant(
        { name: r.name, level: r.level, trained: live.trained, equipped, temporary: live.temp, hp: hpBefore },
        this.cfg,
      );
      const enemy = buildEnemyCombatant(enemyDef, enemyLevel, this.cfg);
      const result = runCombat({ seed, attacker: player, defender: enemy, config: this.cfg });
      const won = result.winner === 'a';

      // 獎勵(只在勝利時發放;戰鬥 ID 唯一,整段在同一個交易內,不會重複結算)
      let exp = 0;
      let gold = 0;
      let fame = 0;
      let drop: Item | null = null;
      let level = r.level;
      let expTotal = r.exp;
      let levelsGained = 0;
      if (won) {
        const rw = computeRewards(rng, this.cfg, enemyDef, enemyLevel, r.level);
        const mult = this.rewardMult(characterId);
        exp = Math.round(rw.exp * mult.exp);
        gold = Math.round(rw.gold * mult.gold);
        fame = rw.fame;
        drop = rollLoot(rng, this.cfg, enemyDef, enemyLevel, itemTemplates, affixes, () => randomUUID(), this.rewardMult(characterId).drop);
        const g = addExp(r.level, r.exp, exp, this.cfg);
        level = g.level;
        expTotal = g.exp;
        levelsGained = g.levelsGained;
      }

      // 生命:戰敗不會死亡,最低保留 1 點。升級時最大生命增加,生命一併增加同樣的量。
      const newMax = maxHp(level, live.attrs.con.effective, this.cfg);
      let hpAfter = Math.max(1, result.finalHp.a);
      if (levelsGained > 0) hpAfter = Math.min(newMax, hpAfter + (newMax - live.max));

      const res = this.db
        .prepare(
          `UPDATE characters SET level = ?, exp = ?, gold = gold + ?, fame = fame + ?,
             hp = ?, hp_updated_at = ?, exp_points = ?, exp_points_updated_at = ?,
             wins = wins + ?, losses = losses + ?
           WHERE id = ? AND exp_points_updated_at = ? AND level = ?`,
        )
        .run(
          level, expTotal, gold, fame,
          hpAfter, now,
          live.ap.points - 1, live.ap.updatedAt,
          won ? 1 : 0, won ? 0 : 1,
          characterId, r.exp_points_updated_at, r.level,
        );
      if (Number(res.changes) !== 1) throw new GameError('CONFLICT', '資料已變動,請重試', 409);

      if (drop) this.insertItem(characterId, drop, { location: 'bag', page: slot.page, cell: slot.cell });

      // 事件:任務等系統訂閱這些
      this.events.emit({ type: 'ExpeditionCompleted', characterId });
      if (won) {
        this.events.emit({ type: 'BattleWon', characterId, source: 'expedition' });
        this.events.emit({ type: 'MonsterDefeated', characterId, enemyId: enemyDef.id, boss: !!enemyDef.boss });
        if (drop) this.events.emit({ type: 'ItemObtained', characterId, count: 1 });
        if (levelsGained > 0) this.events.emit({ type: 'LevelReached', characterId, level });
      }

      const battleId = randomUUID();
      const report = {
        playerName: r.name,
        player,
        enemy: enemy,
        enemyInfo: { id: enemyDef.id, name: enemyDef.name, level: enemyLevel, art: enemyDef.art, tag: enemyDef.tag },
        hpBefore,
        result,
      };
      let materials: Partial<Materials> | null = null;
      if (won) {
        materials = rollMaterialDrop(rng, this.cfg, enemyLevel, !!enemyDef.boss);
        if (materials) this.addMaterials(characterId, materials);
      }
      const rewards = { exp, gold, fame, item: drop, levelsGained, newLevel: level, materials };
      this.db
        .prepare(
          'INSERT INTO battles (id, character_id, enemy_id, enemy_level, seed, won, report, rewards, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .run(battleId, characterId, enemyDef.id, enemyLevel, seed, won ? 1 : 0, JSON.stringify(report), JSON.stringify(rewards), now);
      return battleId;
    });

    return { battle: this.getBattle(characterId, battleId), character: this.getOverview(characterId) };
  }

  // ---------------------------------------------------------------- 戰報

  listBattles(characterId: string, limit = 30) {
    const rows = this.db
      .prepare('SELECT id, enemy_id, enemy_level, won, rewards, created_at, report FROM battles WHERE character_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?')
      .all(characterId, Math.min(100, Math.max(1, limit))) as Row[];
    return rows.map((b) => {
      const rep = JSON.parse(b.report);
      return {
        id: b.id as string,
        createdAt: b.created_at as number,
        won: !!b.won,
        // 隊伍戰(關隘、參戰)的戰報沒有單一對手,用標題代替
        party: !!rep.party,
        enemyName: (rep.party ? rep.title : rep.enemyInfo.name) as string,
        enemyLevel: b.enemy_level as number,
        rewards: JSON.parse(b.rewards),
      };
    });
  }

  getBattle(characterId: string, battleId: string) {
    const b = this.db.prepare('SELECT * FROM battles WHERE id = ? AND character_id = ?').get(battleId, characterId) as Row | undefined;
    if (!b) throw new GameError('NOT_FOUND', '找不到這場戰報', 404);
    const rep = JSON.parse(b.report);
    if (rep.party) {
      const res = rep.result;
      return {
        id: b.id as string,
        createdAt: b.created_at as number,
        won: !!b.won,
        seed: b.seed as number,
        party: true as const,
        title: rep.title as string,
        allies: (rep.allies as Array<Row>).map((u, i) => ({ ...u, hpAfter: res.finalHp.a[i] as number })),
        enemies: (rep.enemies as Array<Row>).map((u, i) => ({ ...u, hpAfter: res.finalHp.d[i] as number })),
        rounds: describePartyRounds(res, { a: (rep.allies as Array<Row>).map((u) => u.name), d: (rep.enemies as Array<Row>).map((u) => u.name) }, skillById),
        timedOut: !!res.timedOut,
        rewards: JSON.parse(b.rewards),
      };
    }
    const names = { a: rep.playerName as string, d: rep.enemyInfo.name as string };
    return {
      party: false as const,
      id: b.id as string,
      createdAt: b.created_at as number,
      won: !!b.won,
      seed: b.seed as number,
      player: { name: names.a, level: rep.player.level, maxHp: rep.player.maxHp, hpBefore: rep.hpBefore, attrs: rep.player.attrs, minDamage: rep.player.minDamage, maxDamage: rep.player.maxDamage, armor: rep.player.armor },
      enemy: { ...rep.enemyInfo, maxHp: rep.enemy.maxHp, attrs: rep.enemy.attrs, minDamage: rep.enemy.minDamage, maxDamage: rep.enemy.maxDamage, armor: rep.enemy.armor },
      rounds: describeRounds(rep.result, names),
      finalHp: rep.result.finalHp as { a: number; d: number },
      timedOut: !!rep.result.timedOut,
      rewards: JSON.parse(b.rewards),
      /** 戰後的幾句話(宿敵對決才有) */
      epilogue: (rep.epilogue ?? null) as string[] | null,
    };
  }

  // ---------------------------------------------------------------- 背包

  getInventory(characterId: string) {
    const items = this.loadItems(characterId);
    const r = this.loadChar(characterId);
    return {
      level: r.level as number,
      pages: this.cfg.inventory.pages,
      cols: this.cfg.inventory.cols,
      rows: this.cfg.inventory.rows,
      capacity: bagCapacity(this.cfg),
      bag: items
        .filter((i) => i.location === 'bag')
        .map((i) => ({ page: i.page!, cell: i.cell!, item: i.item })),
      equipped: this.equippedOf(items),
    };
  }

  bagItem(characterId: string, itemId: string): ItemRow {
    const it = this.loadItems(characterId).find((i) => i.item.id === itemId);
    if (!it) throw new GameError('NOT_FOUND', '找不到這件物品', 404);
    return it;
  }

  equip(characterId: string, itemId: string, key?: string) {
    this.run(characterId, key, () => {
      const r = this.loadChar(characterId);
      const all = this.loadItems(characterId);
      const inc = all.find((i) => i.item.id === itemId);
      if (!inc) throw new GameError('NOT_FOUND', '找不到這件物品', 404);
      if (inc.location !== 'bag') throw new GameError('NOT_IN_BAG', '這件物品已經穿在身上');
      const can = canEquip(inc.item, r.level);
      if (!can.ok) throw new GameError('LEVEL_TOO_LOW', can.reason);
      const slot = inc.item.slot;
      const cur = all.find((i) => i.location === 'equip' && i.slot === slot);
      this.settleVitals(characterId);

      const setLoc = this.db.prepare('UPDATE items SET location = ?, slot = ?, page = ?, cell = ? WHERE id = ? AND character_id = ?');
      // 先把要穿的放到暫存(equip + 沒有欄位),騰出背包格,再把舊裝備放回該格,最後才填入欄位
      setLoc.run('equip', null, null, null, inc.item.id, characterId);
      if (cur) setLoc.run('bag', null, inc.page, inc.cell, cur.item.id, characterId);
      setLoc.run('equip', slot, null, null, inc.item.id, characterId);
      this.clampHp(characterId);
      return { ok: true };
    });
    return this.getInventory(characterId);
  }

  unequip(characterId: string, slot: string, key?: string) {
    if (!(SLOTS as readonly string[]).includes(slot)) throw new GameError('BAD_SLOT', '未知的裝備欄位');
    this.run(characterId, key, () => {
      const all = this.loadItems(characterId);
      const cur = all.find((i) => i.location === 'equip' && i.slot === slot);
      if (!cur) throw new GameError('EMPTY_SLOT', '這個欄位沒有裝備');
      const free = firstFreeCell(this.bagCells(all), this.cfg);
      if (!free) throw new GameError('BAG_FULL', '背包已滿');
      this.settleVitals(characterId);
      this.db
        .prepare("UPDATE items SET location = 'bag', slot = NULL, page = ?, cell = ? WHERE id = ? AND character_id = ?")
        .run(free.page, free.cell, cur.item.id, characterId);
      this.clampHp(characterId);
      return { ok: true };
    });
    return this.getInventory(characterId);
  }

  /** 換裝後最大生命可能變小,生命不能超過新上限。 */
  clampHp(characterId: string): void {
    const r = this.loadChar(characterId);
    const equipped = this.equippedOf(this.loadItems(characterId));
    const live = this.liveState(r, equipped, this.now());
    if (r.hp > live.max) this.db.prepare('UPDATE characters SET hp = ? WHERE id = ?').run(live.max, characterId);
  }

  moveItem(characterId: string, itemId: string, to: Cell, key?: string) {
    if (!isValidCell(to, this.cfg)) throw new GameError('BAD_CELL', '無效的格子');
    this.run(characterId, key, () => {
      const all = this.loadItems(characterId);
      const it = all.find((i) => i.item.id === itemId);
      if (!it) throw new GameError('NOT_FOUND', '找不到這件物品', 404);
      if (it.location !== 'bag') throw new GameError('NOT_IN_BAG', '請先卸下裝備');
      const other = all.find((i) => i.location === 'bag' && i.page === to.page && i.cell === to.cell);
      if (other?.item.id === it.item.id) return { ok: true };
      const setCell = this.db.prepare("UPDATE items SET page = ?, cell = ? WHERE id = ? AND character_id = ? AND location = 'bag'");
      if (other) {
        setCell.run(null, null, it.item.id, characterId);
        setCell.run(it.page, it.cell, other.item.id, characterId);
      }
      setCell.run(to.page, to.cell, it.item.id, characterId);
      return { ok: true };
    });
    return this.getInventory(characterId);
  }

  sell(characterId: string, itemId: string, key?: string) {
    this.run(characterId, key, () => {
      const it = this.bagItem(characterId, itemId);
      if (it.location !== 'bag') throw new GameError('NOT_IN_BAG', '請先卸下裝備再出售');
      // 先刪除再加錢:刪除影響筆數不是 1 代表已被賣掉,不會重複得到金幣
      const del = this.db.prepare("DELETE FROM items WHERE id = ? AND character_id = ? AND location = 'bag'").run(itemId, characterId);
      if (Number(del.changes) !== 1) throw new GameError('CONFLICT', '物品已不存在', 409);
      this.db.prepare('UPDATE characters SET gold = gold + ? WHERE id = ?').run(it.item.sellValue, characterId);
      return { ok: true, gold: it.item.sellValue };
    });
    return { inventory: this.getInventory(characterId), character: this.getOverview(characterId) };
  }
}
