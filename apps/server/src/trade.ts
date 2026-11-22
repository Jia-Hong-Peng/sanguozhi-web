import { GameError } from './errors';
import type { Game } from './game';

/**
 * 防洗錢:同一組「賣家→買家」在視窗時間內只能成交有限次數(拍賣與市集共用)。
 * 這擋不住有心人用很多帳號,但讓「兩個帳號互相轉金幣或裝備」變得很慢。
 * 進行中、且對方是最高出價者的拍賣也算進去,避免一口氣同時掛很多場。
 */
export class TradeGuard {
  constructor(private readonly g: Game) {}

  private count(sellerId: string, buyerId: string, excludeAuctionId?: string): number {
    const since = this.g.now() - this.g.cfg.trade.windowHours * 3_600_000;
    const done = this.g.db.prepare('SELECT COUNT(*) AS n FROM trade_log WHERE seller_id = ? AND buyer_id = ? AND at >= ?').get(sellerId, buyerId, since) as { n: number };
    const open = this.g.db
      .prepare("SELECT COUNT(*) AS n FROM auctions WHERE seller_id = ? AND high_bidder = ? AND status = 'active' AND id != ?")
      .get(sellerId, buyerId, excludeAuctionId ?? '') as { n: number };
    return done.n + open.n;
  }

  /** 必須在交易內呼叫。超過上限就丟出例外。 */
  check(sellerId: string, buyerId: string, excludeAuctionId?: string): void {
    const limit = this.g.cfg.trade.pairLimit;
    if (this.count(sellerId, buyerId, excludeAuctionId) >= limit) {
      throw new GameError('TRADE_LIMIT', `你和這位賣家 ${this.g.cfg.trade.windowHours} 小時內最多只能成交 ${limit} 次`);
    }
  }

  record(sellerId: string, buyerId: string, gold: number): void {
    this.g.db.prepare('INSERT INTO trade_log (seller_id, buyer_id, gold, at) VALUES (?, ?, ?, ?)').run(sellerId, buyerId, gold, this.g.now());
  }
}
