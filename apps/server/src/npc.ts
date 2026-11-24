import { randomUUID } from 'node:crypto';
import {
  MATERIAL_NAMES,
  MATERIALS,
  antiSnipe,
  auctionDurationMs,
  auctionMinBid,
  auctionSaleSplit,
  createRng,
  generateItem,
  itemAvailableAt,
  itemPrice,
  materialFairUnit,
  maxHp,
  npcBidCeiling,
  npcFame,
  npcLevelAt,
  npcListPrice,
  npcRounds,
  npcWins,
  rollRarity,
  type Item,
  type MaterialKind,
  type Rng,
} from '@sgz/core';
import { affixes, cities, factions, feedLines, itemTemplates, npcChatter, npcGuilds, npcs, startCityId } from '@sgz/data';
import { transaction } from './db';
import type { Game } from './game';
import type { MailService } from './mail';
import type { StrategyService } from './strategy';
import type { WarService } from './war';

type Row = Record<string, any>;

/**
 * NPC(江湖客):讓單人也有人氣。他們是真的角色列(is_npc = 1),
 * 所以排行榜、小隊、拍賣、市集都不需要特別處理。
 * 沒有排程器:任何玩家的請求都會順便檢查「該動了嗎」,補算最多 maxCatchUp 輪。
 *
 * NPC 的規則刻意保守,不會變成賺錢機器:
 *  - 只用低於店面價的價格收玩家的東西(buyFraction),所以不能「店裡買、賣給 NPC」套利;
 *  - NPC 上架的價格高於店面價;
 *  - NPC 不會登入,沒有帳號密碼。
 */
export class NpcService {
  constructor(
    private readonly g: Game,
    private readonly mail: MailService,
    private readonly strat?: StrategyService,
    private readonly war?: WarService,
  ) {}

  /** 建立 NPC 與他們的小隊。已存在就跳過,可以重複呼叫。 */
  seed(): void {
    const exists = this.g.db.prepare('SELECT COUNT(*) AS n FROM characters WHERE is_npc = 1').get() as { n: number };
    if (exists.n >= npcs.length) return;
    transaction(this.g.db, () => {
      const now = this.g.now();
      const cfg = this.g.cfg;
      const ids = new Map<string, string>();
      npcs.forEach((d, i) => {
        const found = this.g.db.prepare('SELECT id, is_npc FROM characters WHERE name = ?').get(d.name) as Row | undefined;
        if (found) {
          if (found.is_npc) ids.set(d.name, found.id);
          return; // 真人先用了這個名字,就不建這個 NPC
        }
        const accId = randomUUID();
        // salt 與雜湊故意留空:任何密碼都不可能通過驗證,所以不能登入
        this.g.db.prepare('INSERT INTO accounts (id, username, salt, pass_hash, created_at) VALUES (?, ?, ?, ?, ?)').run(accId, `npc_${i + 1}`, '', '', now);
        const id = randomUUID();
        this.g.db
          .prepare(
            `INSERT INTO characters (id, account_id, name, gender, avatar, level, exp, gold, jade, fame, hp, hp_updated_at,
               exp_points, exp_points_updated_at, city_id, wins, created_at, is_npc)
             VALUES (?, ?, ?, ?, ?, ?, 0, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
          )
          .run(id, accId, d.name, d.gender, d.avatar, d.startLevel, 1_000_000_000, npcFame(d.startLevel), maxHp(d.startLevel, cfg.attributes.start, cfg), now, cfg.points.action.max, now, startCityId, npcWins(d.startLevel, i * 3), now + i);
        ids.set(d.name, id);
      });
      for (const gd of npcGuilds) {
        const leader = ids.get(gd.leader);
        if (!leader) continue;
        if (this.g.db.prepare('SELECT 1 FROM guilds WHERE id = ? OR name = ?').get(gd.id, gd.name)) continue;
        this.g.db.prepare('INSERT INTO guilds (id, name, leader_id, notice, donated_total, created_at, faction_id) VALUES (?, ?, ?, ?, 0, ?, ?)').run(gd.id, gd.name, leader, gd.notice, now, gd.faction);
        for (const d of npcs.filter((x) => x.guild === gd.id)) {
          const id = ids.get(d.name);
          if (!id) continue;
          this.g.db
            .prepare('INSERT INTO guild_members (character_id, guild_id, role, joined_at, donated) VALUES (?, ?, ?, ?, 0)')
            .run(id, gd.id, d.name === gd.leader ? 'leader' : 'member', now);
        }
      }
      this.syncStats(now);
    });
  }

  private feed(kind: string, text: string): void {
    this.g.addFeed(kind, text);
  }

  /** 最近的傳聞(新的在前)。 */
  recentFeed(limit = 12) {
    const rows = this.g.db.prepare('SELECT at, kind, text FROM world_feed ORDER BY id DESC LIMIT ?').all(Math.min(50, Math.max(1, limit))) as Row[];
    return { serverTime: this.g.now(), feed: rows.map((r) => ({ at: r.at as number, kind: r.kind as string, text: r.text as string })) };
  }

  /** 該動了就動。不會丟出例外:NPC 出問題不應該影響真人的請求。 */
  maybeTick(): void {
    try {
      const now = this.g.now();
      const row = this.g.db.prepare("SELECT value FROM meta WHERE key = 'npc_tick_at'").get() as Row | undefined;
      const last = row ? Number(row.value) : null;
      const rounds = npcRounds(last, now, this.g.cfg);
      if (rounds < 1) return;
      transaction(this.g.db, () => {
        this.g.db.prepare("INSERT INTO meta (key, value) VALUES ('npc_tick_at', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(String(now));
        const rng = createRng(this.g.seedSource());
        this.syncStats(now);
        for (let i = 0; i < rounds; i++) this.round(rng, now);
      });
    } catch (e) {
      console.error('NPC tick failed', e);
    }
  }

  private npcRows(): Row[] {
    return this.g.db.prepare('SELECT id, name, level FROM characters WHERE is_npc = 1').all() as Row[];
  }

  /** 等級、名望、勝場隨時間成長;小隊的累計捐獻跟著增加。 */
  private syncStats(now: number): void {
    const cfg = this.g.cfg;
    const hours = (now - this.g.worldEpoch()) / 3_600_000;
    const up = this.g.db.prepare('UPDATE characters SET level = ?, fame = ?, wins = ?, hp = ?, hp_updated_at = ? WHERE id = ?');
    npcs.forEach((d, i) => {
      const r = this.g.db.prepare('SELECT id, level FROM characters WHERE name = ? AND is_npc = 1').get(d.name) as Row | undefined;
      if (!r) return;
      const lv = npcLevelAt(d.startLevel, d.cap, hours, cfg.gameSpeed, cfg);
      if (lv === r.level) return;
      up.run(lv, npcFame(lv), npcWins(lv, i * 3), maxHp(lv, cfg.attributes.start, cfg), now, r.id);
      if (lv > r.level && Math.floor(lv / 5) > Math.floor(r.level / 5)) this.feed('level', feedLines.level(d.name, lv));
    });
    for (const gd of npcGuilds) {
      this.g.db.prepare('UPDATE guild_members SET donated = (SELECT level * 350 FROM characters c WHERE c.id = guild_members.character_id) WHERE guild_id = ? AND character_id IN (SELECT id FROM characters WHERE is_npc = 1)').run(gd.id);
      const total = (this.g.db.prepare('SELECT COALESCE(SUM(donated), 0) AS s FROM guild_members WHERE guild_id = ?').get(gd.id) as { s: number }).s;
      this.g.db.prepare('UPDATE guilds SET donated_total = MAX(donated_total, ?) WHERE id = ?').run(total, gd.id);
    }
  }

  private round(rng: Rng, now: number): void {
    const cfg = this.g.cfg;
    const N = cfg.npc;
    const people = this.npcRows();
    if (people.length === 0) return;
    this.cityRound(rng);
    this.listAuction(rng, people, now);
    this.bidOnPlayers(rng, people, now);
    this.marketRound(rng, people, now);
    for (const gd of npcGuilds) {
      if (!rng.chance(N.chatChance)) continue;
      const members = npcs.filter((x) => x.guild === gd.id);
      const who = rng.pick(members);
      const row = people.find((p) => p.name === who.name);
      if (!row) continue;
      const text = rng.pick(npcChatter[who.voice]).replace('{n}', String(rng.int(2, 5)));
      this.g.db.prepare('INSERT INTO guild_messages (id, guild_id, character_id, text, created_at) VALUES (?, ?, ?, ?, ?)').run(randomUUID(), gd.id, row.id, text, now);
      if (rng.chance(0.3)) this.feed('guild', feedLines.guildTalk(who.name, gd.name));
    }
  }

  /** 勢力 NPC 的內政與出兵:城池自己慢慢建設,偶爾對相鄰的敵城出兵。 */
  private cityRound(rng: Rng): void {
    if (!this.strat || !this.war) return;
    const S = this.g.cfg.strategy;
    this.war.settleDue();
    for (const c of cities) {
      const row = this.strat.settle(c.id);
      const stat = rng.pick(['agri', 'commerce', 'tech', 'training', 'defense'] as const);
      const gain = S.ai.growthPerRound * rng.range(0.5, 1.5);
      this.g.db.prepare(`UPDATE city_state SET ${stat} = MIN(100, ${stat} + ?) WHERE city_id = ?`).run(gain, c.id);
      const room = S.troopCap[c.size] * 0.9 - row.troops;
      const draft = Math.min(Math.floor(rng.range(80, 220)), Math.floor(row.gold / (S.draftGold * 3)), Math.max(0, Math.floor(room)));
      if (draft > 0) this.g.db.prepare('UPDATE city_state SET troops = troops + ?, gold = gold - ? WHERE city_id = ? AND gold >= ?').run(draft, draft * S.draftGold, c.id, draft * S.draftGold);
    }
    for (const f of factions) {
      if (rng.chance(S.ai.warChance)) this.war.aiConsider(f.id, rng);
    }
  }

  /** NPC 自己掛一件裝備。價格高於店面價,所以買它不划算,但偶爾有想要的東西。 */
  private listAuction(rng: Rng, people: Row[], now: number): void {
    const cfg = this.g.cfg;
    const active = (this.g.db.prepare("SELECT COUNT(*) AS n FROM auctions a JOIN characters c ON c.id = a.seller_id WHERE a.status = 'active' AND c.is_npc = 1").get() as { n: number }).n;
    if (active >= cfg.npc.maxAuctions || !rng.chance(cfg.npc.listChance)) return;
    const seller = rng.pick(people.filter((p) => p.level >= 5));
    const level = Math.max(1, seller.level + rng.int(-2, 1));
    const pool = itemTemplates.filter((t) => itemAvailableAt(t, level));
    if (pool.length === 0) return;
    const template = rng.weighted(pool, (t) => t.weight * cfg.loot.slotWeight[t.slot]);
    const item: Item = generateItem(rng, cfg, affixes, { id: randomUUID(), template, itemLevel: level, rarity: rollRarity(rng, cfg) });
    const { start, buyout } = npcListPrice(itemPrice(item, cfg), rng.next(), cfg);
    const hours = rng.pick(cfg.auction.durationsHours);
    this.g.db
      .prepare(
        "INSERT INTO auctions (id, seller_id, item, item_name, slot, rarity, item_level, start_price, buyout_price, current_bid, high_bidder, bid_count, extends, ends_at, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, 0, 0, ?, 'active', ?)",
      )
      .run(randomUUID(), seller.id, JSON.stringify(item), item.name, item.slot, item.rarity, item.itemLevel, start, buyout, now + auctionDurationMs(hours, cfg), now);
    this.feed('auction', feedLines.list(seller.name, item.name));
  }

  /** NPC 對玩家的拍賣出價:只出到店面價的 buyFraction 以內。 */
  private bidOnPlayers(rng: Rng, people: Row[], now: number): void {
    const cfg = this.g.cfg;
    const minAge = cfg.npc.minAgeMinutes * 60_000 / Math.max(0.0001, cfg.gameSpeed);
    const rows = this.g.db
      .prepare(
        `SELECT a.*, c.is_npc AS seller_npc, h.is_npc AS high_npc FROM auctions a
         JOIN characters c ON c.id = a.seller_id LEFT JOIN characters h ON h.id = a.high_bidder
         WHERE a.status = 'active' AND a.ends_at > ? AND a.created_at <= ? AND c.is_npc = 0 ORDER BY a.ends_at`,
      )
      .all(now, now - minAge) as Row[];
    for (const a of rows) {
      if (a.high_npc === 1 || !rng.chance(cfg.npc.bidChance)) continue;
      const item = JSON.parse(a.item) as Item;
      const ceiling = npcBidCeiling(itemPrice(item, cfg), cfg);
      const min = auctionMinBid(a.start_price, a.current_bid, cfg);
      if (min > ceiling) continue;
      const bidders = people.filter((p) => p.level >= item.levelReq);
      if (bidders.length === 0) continue;
      const who = rng.pick(bidders);
      const amount = Math.min(ceiling, Math.max(min, Math.round(min * (1 + rng.range(0, 0.25)))));
      // 退還目前的真人最高出價者
      if (a.high_bidder) this.g.db.prepare('UPDATE characters SET gold = gold + ? WHERE id = ?').run(a.current_bid, a.high_bidder);
      const snipe = antiSnipe(a.ends_at, now, a.extends, cfg);
      const upd = this.g.db
        .prepare("UPDATE auctions SET current_bid = ?, high_bidder = ?, bid_count = bid_count + 1, ends_at = ?, extends = extends + ? WHERE id = ? AND status = 'active' AND current_bid = ?")
        .run(amount, who.id, snipe.endsAt, snipe.extended ? 1 : 0, a.id, a.current_bid);
      if (Number(upd.changes) !== 1) throw new Error('npc bid conflict');
    }
  }

  private marketRound(rng: Rng, people: Row[], now: number): void {
    const cfg = this.g.cfg;
    const N = cfg.npc;
    // 收購:玩家的上架單價不高於公道價 × buyMaterialMax 才收
    const minAge = N.minAgeMinutes * 60_000 / Math.max(0.0001, cfg.gameSpeed);
    const lots = this.g.db
      .prepare(
        `SELECT m.* FROM market_listings m JOIN characters c ON c.id = m.seller_id
         WHERE m.status = 'active' AND c.is_npc = 0 AND m.created_at <= ? ORDER BY m.created_at`,
      )
      .all(now - minAge) as Row[];
    for (const l of lots) {
      if (!rng.chance(N.marketChance)) continue;
      const kind = l.kind as MaterialKind;
      if (l.price / l.qty > materialFairUnit(kind, cfg) * N.buyMaterialMax) continue;
      const buyer = rng.pick(people);
      const res = this.g.db.prepare("UPDATE market_listings SET status = 'sold', buyer_id = ?, settled_at = ? WHERE id = ? AND status = 'active'").run(buyer.id, now, l.id);
      if (Number(res.changes) !== 1) continue;
      const { sellerGets } = auctionSaleSplit(l.price, { ...cfg, auction: { ...cfg.auction, saleFeePct: cfg.market.saleFeePct } });
      this.mail.send(l.seller_id, { kind: 'gold', gold: sellerGets, note: `市集成交:${MATERIAL_NAMES[kind]} ×${l.qty},售價 ${l.price},扣除手續費後所得 ${sellerGets} 金幣` });
      this.feed('market', feedLines.buyMarket(buyer.name, MATERIAL_NAMES[kind], l.qty));
      break; // 每輪最多收一筆
    }
    // 下架一筆過期的 NPC 上架,讓市場不是一成不變
    const mine = this.g.db.prepare("SELECT m.id FROM market_listings m JOIN characters c ON c.id = m.seller_id WHERE m.status = 'active' AND c.is_npc = 1").all() as Row[];
    if (mine.length > 0 && rng.chance(0.2)) {
      this.g.db.prepare("UPDATE market_listings SET status = 'cancelled', settled_at = ? WHERE id = ? AND status = 'active'").run(now, rng.pick(mine).id);
    }
    // 自己上架
    if (mine.length < N.maxMarket && rng.chance(N.marketChance)) {
      const seller = rng.pick(people);
      const kind = rng.pick(MATERIALS);
      const qty = rng.int(5, 40);
      const unit = materialFairUnit(kind, cfg) * rng.range(0.95, 1.3);
      this.g.db
        .prepare("INSERT INTO market_listings (id, seller_id, kind, qty, price, status, created_at) VALUES (?, ?, ?, ?, ?, 'active', ?)")
        .run(randomUUID(), seller.id, kind, qty, Math.max(1, Math.round(unit * qty)), now);
      this.feed('market', feedLines.market(seller.name, MATERIAL_NAMES[kind], qty));
    }
  }
}
