import { randomUUID } from 'node:crypto';
import {
  antiSnipe,
  auctionDurationMs,
  auctionListingFee,
  auctionMinBid,
  auctionSaleSplit,
  RARITIES,
  SLOTS,
  type Item,
} from '@sgz/core';
import { feedLines } from '@sgz/data';
import { GameError } from './errors';
import type { Game } from './game';
import type { MailService } from './mail';
import type { TradeGuard } from './trade';

type Row = Record<string, any>;

export interface AuctionFilter {
  slot?: string;
  rarity?: string;
  minLevel?: number;
  maxLevel?: number;
  sort?: 'ending' | 'price_asc' | 'price_desc' | 'newest';
  offset?: number;
}

const PAGE = 30;

/**
 * 拍賣行:真人之間的交易(同一台伺服器上的玩家)。
 * 物品與出價的金幣都在拍賣期間託管;結標在「任何人下一次操作拍賣行時」補算,不需要背景排程。
 * 成交的物品與金幣都送進對方的郵箱。
 */
export class AuctionService {
  constructor(
    private readonly g: Game,
    private readonly mail: MailService,
    private readonly guard: TradeGuard,
  ) {}

  /** 結算所有已經到期的拍賣。必須在交易內呼叫。 */
  settleDue(): void {
    const now = this.g.now();
    const due = this.g.db.prepare("SELECT * FROM auctions WHERE status = 'active' AND ends_at <= ? ORDER BY ends_at").all(now) as Row[];
    for (const a of due) this.settleOne(a, now);
  }

  private settleOne(a: Row, now: number): void {
    const item = JSON.parse(a.item) as Item;
    // 條件更新:只有仍是 active 的才結算,同一場拍賣不會結算兩次
    const next = a.high_bidder ? 'sold' : 'expired';
    const res = this.g.db.prepare("UPDATE auctions SET status = ?, settled_at = ? WHERE id = ? AND status = 'active'").run(next, now, a.id);
    if (Number(res.changes) !== 1) return;
    if (a.high_bidder) {
      const { sellerGets } = auctionSaleSplit(a.current_bid, this.g.cfg);
      // NPC 不收信:NPC 賣家的所得與 NPC 得標的物品直接消失(NPC 的錢包是無底的)
      if (!this.g.isNpc(a.seller_id)) this.mail.send(a.seller_id, { kind: 'gold', gold: sellerGets, note: `拍賣成交:${item.name},成交價 ${a.current_bid},扣除手續費後所得 ${sellerGets} 金幣` });
      if (!this.g.isNpc(a.high_bidder)) this.mail.send(a.high_bidder, { kind: 'item', item, note: `競標成功:${item.name}(出價 ${a.current_bid} 金幣)` });
      else this.g.addFeed('auction', feedLines.win((this.g.db.prepare('SELECT name FROM characters WHERE id = ?').get(a.high_bidder) as { name: string }).name, item.name, a.current_bid));
      if (!this.g.isNpc(a.seller_id) && !this.g.isNpc(a.high_bidder)) this.guard.record(a.seller_id, a.high_bidder, a.current_bid);
      this.g.events.emit({ type: 'AuctionSold', characterId: a.seller_id });
    } else {
      if (!this.g.isNpc(a.seller_id)) this.mail.send(a.seller_id, { kind: 'item', item, note: `流標:${item.name} 沒有人出價,物品已退回` });
    }
  }

  private view(r: Row, me: string) {
    const item = JSON.parse(r.item) as Item;
    return {
      id: r.id as string,
      item,
      sellerId: r.seller_id as string,
      sellerName: (r.seller_name ?? '') as string,
      sellerNpc: this.g.isNpc(r.seller_id),
      startPrice: r.start_price as number,
      buyoutPrice: (r.buyout_price ?? null) as number | null,
      currentBid: r.current_bid as number,
      bidCount: r.bid_count as number,
      endsAt: r.ends_at as number,
      status: r.status as string,
      minBid: auctionMinBid(r.start_price, r.current_bid, this.g.cfg),
      mine: r.seller_id === me,
      highBidder: r.high_bidder === me,
    };
  }

  /** 瀏覽進行中的拍賣。 */
  browse(characterId: string, f: AuctionFilter) {
    return this.g.run(characterId, undefined, () => {
      this.settleDue();
      const where: string[] = ["a.status = 'active'"];
      const args: Array<string | number> = [];
      if (f.slot && (SLOTS as readonly string[]).includes(f.slot)) {
        where.push('a.slot = ?');
        args.push(f.slot);
      }
      if (f.rarity && (RARITIES as readonly string[]).includes(f.rarity)) {
        where.push('a.rarity = ?');
        args.push(f.rarity);
      }
      if (Number.isFinite(f.minLevel)) {
        where.push('a.item_level >= ?');
        args.push(Number(f.minLevel));
      }
      if (Number.isFinite(f.maxLevel)) {
        where.push('a.item_level <= ?');
        args.push(Number(f.maxLevel));
      }
      const order =
        f.sort === 'price_asc' ? 'MAX(a.current_bid, a.start_price) ASC' :
        f.sort === 'price_desc' ? 'MAX(a.current_bid, a.start_price) DESC' :
        f.sort === 'newest' ? 'a.created_at DESC' : 'a.ends_at ASC';
      const offset = Math.max(0, Math.floor(Number(f.offset ?? 0)) || 0);
      const total = (this.g.db.prepare(`SELECT COUNT(*) AS n FROM auctions a WHERE ${where.join(' AND ')}`).get(...args) as { n: number }).n;
      const rows = this.g.db
        .prepare(`SELECT a.*, c.name AS seller_name FROM auctions a JOIN characters c ON c.id = a.seller_id WHERE ${where.join(' AND ')} ORDER BY ${order}, a.id LIMIT ${PAGE} OFFSET ?`)
        .all(...args, offset) as Row[];
      return { serverTime: this.g.now(), total, pageSize: PAGE, offset, auctions: rows.map((r) => this.view(r, characterId)) };
    });
  }

  /** 我的拍賣:我上架的(含最近結束的)與我正在競標的。 */
  mine(characterId: string) {
    return this.g.run(characterId, undefined, () => {
      this.settleDue();
      const listed = this.g.db
        .prepare("SELECT a.*, c.name AS seller_name FROM auctions a JOIN characters c ON c.id = a.seller_id WHERE a.seller_id = ? AND (a.status = 'active' OR a.settled_at > ?) ORDER BY a.created_at DESC LIMIT 50")
        .all(characterId, this.g.now() - 24 * 3_600_000) as Row[];
      const bidding = this.g.db
        .prepare("SELECT a.*, c.name AS seller_name FROM auctions a JOIN characters c ON c.id = a.seller_id WHERE a.high_bidder = ? AND a.status = 'active' ORDER BY a.ends_at LIMIT 50")
        .all(characterId) as Row[];
      return {
        serverTime: this.g.now(),
        maxListings: this.g.cfg.auction.maxListings,
        durations: this.g.cfg.auction.durationsHours,
        listed: listed.map((r) => this.view(r, characterId)),
        bidding: bidding.map((r) => this.view(r, characterId)),
      };
    });
  }

  create(characterId: string, input: { itemId: string; startPrice: number; buyoutPrice?: number | null; hours: number }, key?: string) {
    const cfg = this.g.cfg;
    const start = Math.floor(Number(input.startPrice));
    const buyout = input.buyoutPrice === null || input.buyoutPrice === undefined ? null : Math.floor(Number(input.buyoutPrice));
    if (!Number.isFinite(start) || start < 1 || start > cfg.auction.maxPrice) throw new GameError('BAD_PRICE', `起標價需為 1 到 ${cfg.auction.maxPrice.toLocaleString()} 金幣`);
    if (buyout !== null && (!Number.isFinite(buyout) || buyout <= start || buyout > cfg.auction.maxPrice)) throw new GameError('BAD_PRICE', '直購價必須高於起標價');
    if (!cfg.auction.durationsHours.includes(Number(input.hours))) throw new GameError('BAD_DURATION', '請選擇 12、24 或 48 小時');
    const res = this.g.run(characterId, key, () => {
      this.settleDue();
      const active = (this.g.db.prepare("SELECT COUNT(*) AS n FROM auctions WHERE seller_id = ? AND status = 'active'").get(characterId) as { n: number }).n;
      if (active >= cfg.auction.maxListings) throw new GameError('TOO_MANY', `最多同時上架 ${cfg.auction.maxListings} 件`);
      const row = this.g.loadItems(characterId).find((i) => i.item.id === input.itemId);
      if (!row) throw new GameError('NOT_FOUND', '找不到這件物品', 404);
      if (row.location !== 'bag') throw new GameError('NOT_IN_BAG', '只能拍賣背包裡的裝備(穿在身上的要先卸下)');
      const fee = auctionListingFee(start, cfg);
      const pay = this.g.db.prepare('UPDATE characters SET gold = gold - ? WHERE id = ? AND gold >= ?').run(fee, characterId, fee);
      if (Number(pay.changes) !== 1) throw new GameError('NOT_ENOUGH_GOLD', `金幣不足,上架費 ${fee} 金幣`);
      // 先把物品從背包拿走(條件刪除),再建立拍賣:同一件物品不會同時在兩個地方
      const del = this.g.db.prepare("DELETE FROM items WHERE id = ? AND character_id = ? AND location = 'bag'").run(input.itemId, characterId);
      if (Number(del.changes) !== 1) throw new GameError('CONFLICT', '物品已不存在', 409);
      const id = randomUUID();
      const now = this.g.now();
      const item = row.item;
      this.g.db
        .prepare(
          "INSERT INTO auctions (id, seller_id, item, item_name, slot, rarity, item_level, start_price, buyout_price, current_bid, high_bidder, bid_count, extends, ends_at, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, 0, 0, ?, 'active', ?)",
        )
        .run(id, characterId, JSON.stringify(item), item.name, item.slot, item.rarity, item.itemLevel, start, buyout, now + auctionDurationMs(Number(input.hours), cfg), now);
      return { id, fee };
    });
    return { ...res, mine: this.mine(characterId), character: this.g.getOverview(characterId) };
  }

  /** 出價。金額是你這次要付到的總出價(不是加價的差額)。 */
  bid(characterId: string, auctionId: string, amount: number, key?: string) {
    const cfg = this.g.cfg;
    const want = Math.floor(Number(amount));
    if (!Number.isFinite(want) || want < 1 || want > cfg.auction.maxPrice) throw new GameError('BAD_PRICE', '出價金額不正確');
    const res = this.g.run(characterId, key, () => {
      this.settleDue();
      const a = this.g.db.prepare('SELECT * FROM auctions WHERE id = ?').get(auctionId) as Row | undefined;
      if (!a) throw new GameError('NOT_FOUND', '找不到這場拍賣', 404);
      if (a.status !== 'active') throw new GameError('ENDED', '這場拍賣已經結束了');
      const now = this.g.now();
      if (a.seller_id === characterId) throw new GameError('OWN_AUCTION', '不能競標自己的拍賣');
      if (a.high_bidder !== characterId && !this.g.isNpc(a.seller_id)) this.guard.check(a.seller_id, characterId, auctionId);
      let price = want;
      const buyout: number | null = a.buyout_price;
      const isBuyout = buyout !== null && price >= buyout;
      if (isBuyout) price = buyout!;
      const min = auctionMinBid(a.start_price, a.current_bid, cfg);
      if (!isBuyout && price < min) throw new GameError('BID_TOO_LOW', `出價至少要 ${min} 金幣`);
      if (a.current_bid > 0 && price <= a.current_bid) throw new GameError('BID_TOO_LOW', `出價至少要 ${min} 金幣`);

      // 扣款:如果我就是目前最高出價者,只補差額
      const mine = a.high_bidder === characterId;
      const charge = price - (mine ? a.current_bid : 0);
      const pay = this.g.db.prepare('UPDATE characters SET gold = gold - ? WHERE id = ? AND gold >= ?').run(charge, characterId, charge);
      if (Number(pay.changes) !== 1) throw new GameError('NOT_ENOUGH_GOLD', `金幣不足,需要 ${charge} 金幣`);
      // 退還上一位最高出價者
      if (a.high_bidder && !mine) {
        this.g.db.prepare('UPDATE characters SET gold = gold + ? WHERE id = ?').run(a.current_bid, a.high_bidder);
      }
      const snipe = antiSnipe(a.ends_at, now, a.extends, cfg);
      const upd = this.g.db
        .prepare("UPDATE auctions SET current_bid = ?, high_bidder = ?, bid_count = bid_count + 1, ends_at = ?, extends = extends + ? WHERE id = ? AND status = 'active' AND current_bid = ?")
        .run(price, characterId, isBuyout ? now : snipe.endsAt, snipe.extended && !isBuyout ? 1 : 0, auctionId, a.current_bid);
      if (Number(upd.changes) !== 1) throw new GameError('CONFLICT', '拍賣已變動,請重試', 409);
      // 直購:立刻結算
      if (isBuyout) this.settleDue();
      return { price, bought: isBuyout };
    });
    return { ...res, character: this.g.getOverview(characterId) };
  }

  /** 下架。只有沒人出價時才能,物品退回郵箱(上架費不退)。 */
  cancel(characterId: string, auctionId: string, key?: string) {
    this.g.run(characterId, key, () => {
      this.settleDue();
      const a = this.g.db.prepare('SELECT * FROM auctions WHERE id = ?').get(auctionId) as Row | undefined;
      if (!a || a.seller_id !== characterId) throw new GameError('NOT_FOUND', '找不到這場拍賣', 404);
      if (a.status !== 'active') throw new GameError('ENDED', '這場拍賣已經結束了');
      if (a.bid_count > 0) throw new GameError('HAS_BIDS', '已經有人出價,不能下架');
      const res = this.g.db.prepare("UPDATE auctions SET status = 'cancelled', settled_at = ? WHERE id = ? AND status = 'active' AND bid_count = 0").run(this.g.now(), auctionId);
      if (Number(res.changes) !== 1) throw new GameError('CONFLICT', '拍賣已變動,請重試', 409);
      this.mail.send(characterId, { kind: 'item', item: JSON.parse(a.item) as Item, note: `下架退回:${a.item_name}` });
      return { ok: true };
    });
    return { mine: this.mine(characterId) };
  }
}
