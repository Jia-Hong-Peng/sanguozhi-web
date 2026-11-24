import { randomUUID } from 'node:crypto';
import { MATERIALS, MATERIAL_NAMES, auctionSaleSplit, type MaterialKind } from '@sgz/core';
import { GameError } from './errors';
import type { Game } from './game';
import type { MailService } from './mail';
import type { TradeGuard } from './trade';

type Row = Record<string, any>;
const PAGE = 30;
/** 參考價看最近幾筆成交 */
const RECENT = 10;

/**
 * 材料市集:玩家之間以固定價格買賣整批材料。
 * 材料在上架時託管;買家付款後材料直接入帳,賣家的金幣(扣手續費)寄到郵箱。
 */
export class MarketService {
  constructor(
    private readonly g: Game,
    private readonly mail: MailService,
    private readonly guard: TradeGuard,
  ) {}

  private view(r: Row, me: string) {
    return {
      id: r.id as string,
      kind: r.kind as MaterialKind,
      kindName: MATERIAL_NAMES[r.kind as MaterialKind],
      qty: r.qty as number,
      price: r.price as number,
      unitPrice: Math.round((r.price / r.qty) * 100) / 100,
      sellerName: (r.seller_name ?? '') as string,
      sellerNpc: this.g.isNpc(r.seller_id),
      mine: r.seller_id === me,
      createdAt: r.created_at as number,
    };
  }

  browse(characterId: string, kind?: string, sort: string = 'unit', offset = 0) {
    const where = ["m.status = 'active'"];
    const args: Array<string | number> = [];
    if (kind && (MATERIALS as readonly string[]).includes(kind)) {
      where.push('m.kind = ?');
      args.push(kind);
    }
    const order = sort === 'newest' ? 'm.created_at DESC' : sort === 'price' ? 'm.price ASC' : '(1.0 * m.price / m.qty) ASC, m.created_at ASC';
    const off = Math.max(0, Math.floor(Number(offset)) || 0);
    const total = (this.g.db.prepare(`SELECT COUNT(*) AS n FROM market_listings m WHERE ${where.join(' AND ')}`).get(...args) as { n: number }).n;
    const rows = this.g.db
      .prepare(`SELECT m.*, c.name AS seller_name FROM market_listings m JOIN characters c ON c.id = m.seller_id WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ${PAGE} OFFSET ${off}`)
      .all(...args) as Row[];
    return { serverTime: this.g.now(), total, pageSize: PAGE, offset: off, listings: rows.map((r) => this.view(r, characterId)), maxListings: this.g.cfg.market.maxListings, feePct: this.g.cfg.market.saleFeePct, reference: this.reference() };
  }

  /**
   * 參考價:每種材料的公道單價(NPC 商人用的那個)、最近成交的平均單價、目前最低的上架單價。
   * 只是給定價的人參考,不限制價格。
   */
  reference() {
    const round = (v: number) => Math.round(v * 100) / 100;
    const out = {} as Record<MaterialKind, { fair: number; recent: number | null; recentCount: number; lowest: number | null }>;
    for (const kind of MATERIALS) {
      const sold = this.g.db.prepare("SELECT qty, price FROM market_listings WHERE status = 'sold' AND kind = ? ORDER BY settled_at DESC LIMIT ?").all(kind, RECENT) as Array<{ qty: number; price: number }>;
      const qty = sold.reduce((a, r) => a + r.qty, 0);
      const low = this.g.db.prepare("SELECT MIN(1.0 * price / qty) AS v FROM market_listings WHERE status = 'active' AND kind = ?").get(kind) as { v: number | null };
      out[kind] = { fair: this.g.cfg.npc.materialPrice[kind], recent: qty > 0 ? round(sold.reduce((a, r) => a + r.price, 0) / qty) : null, recentCount: sold.length, lowest: low.v === null ? null : round(low.v) };
    }
    return out;
  }

  mine(characterId: string) {
    const rows = this.g.db
      .prepare("SELECT m.*, c.name AS seller_name FROM market_listings m JOIN characters c ON c.id = m.seller_id WHERE m.seller_id = ? AND m.status = 'active' ORDER BY m.created_at DESC")
      .all(characterId) as Row[];
    return { listings: rows.map((r) => this.view(r, characterId)), maxListings: this.g.cfg.market.maxListings };
  }

  create(characterId: string, kind: string, qtyRaw: number, priceRaw: number, key?: string) {
    const cfg = this.g.cfg.market;
    const qty = Math.floor(Number(qtyRaw));
    const price = Math.floor(Number(priceRaw));
    if (!(MATERIALS as readonly string[]).includes(kind)) throw new GameError('BAD_KIND', '未知的材料');
    if (!Number.isFinite(qty) || qty < 1 || qty > cfg.maxQty) throw new GameError('BAD_QTY', `數量需為 1–${cfg.maxQty}`);
    if (!Number.isFinite(price) || price < 1 || price > cfg.maxPrice) throw new GameError('BAD_PRICE', '價格不正確');
    this.g.run(characterId, key, () => {
      const n = (this.g.db.prepare("SELECT COUNT(*) AS n FROM market_listings WHERE seller_id = ? AND status = 'active'").get(characterId) as { n: number }).n;
      if (n >= cfg.maxListings) throw new GameError('TOO_MANY', `最多同時上架 ${cfg.maxListings} 筆`);
      this.g.spendMaterials(characterId, { [kind]: qty });
      this.g.db
        .prepare("INSERT INTO market_listings (id, seller_id, kind, qty, price, status, created_at) VALUES (?, ?, ?, ?, ?, 'active', ?)")
        .run(randomUUID(), characterId, kind, qty, price, this.g.now());
      return { ok: true };
    });
    return { mine: this.mine(characterId), character: this.g.getOverview(characterId) };
  }

  cancel(characterId: string, id: string, key?: string) {
    this.g.run(characterId, key, () => {
      const r = this.g.db.prepare('SELECT * FROM market_listings WHERE id = ?').get(id) as Row | undefined;
      if (!r || r.seller_id !== characterId) throw new GameError('NOT_FOUND', '找不到這筆上架', 404);
      const res = this.g.db.prepare("UPDATE market_listings SET status = 'cancelled', settled_at = ? WHERE id = ? AND status = 'active'").run(this.g.now(), id);
      if (Number(res.changes) !== 1) throw new GameError('GONE', '這筆已經被買走或下架了', 409);
      this.g.addMaterials(characterId, { [r.kind]: r.qty });
      return { ok: true };
    });
    return { mine: this.mine(characterId), character: this.g.getOverview(characterId) };
  }

  buy(characterId: string, id: string, key?: string) {
    this.g.run(characterId, key, () => {
      const r = this.g.db.prepare('SELECT * FROM market_listings WHERE id = ?').get(id) as Row | undefined;
      if (!r) throw new GameError('NOT_FOUND', '找不到這筆上架', 404);
      if (r.seller_id === characterId) throw new GameError('OWN_LISTING', '不能買自己的上架');
      const npcSeller = this.g.isNpc(r.seller_id);
      if (!npcSeller) this.guard.check(r.seller_id, characterId);
      // 條件更新:同一筆只會被一個人買到;後面任何一步失敗,整筆交易回滾
      const sold = this.g.db.prepare("UPDATE market_listings SET status = 'sold', buyer_id = ?, settled_at = ? WHERE id = ? AND status = 'active'").run(characterId, this.g.now(), id);
      if (Number(sold.changes) !== 1) throw new GameError('GONE', '這筆已經被買走或下架了', 409);
      const pay = this.g.db.prepare('UPDATE characters SET gold = gold - ? WHERE id = ? AND gold >= ?').run(r.price, characterId, r.price);
      if (Number(pay.changes) !== 1) throw new GameError('NOT_ENOUGH_GOLD', `金幣不足,需要 ${r.price} 金幣`);
      this.g.addMaterials(characterId, { [r.kind]: r.qty });
      const { sellerGets } = auctionSaleSplit(r.price, { ...this.g.cfg, auction: { ...this.g.cfg.auction, saleFeePct: this.g.cfg.market.saleFeePct } });
      if (!npcSeller) this.mail.send(r.seller_id, { kind: 'gold', gold: sellerGets, note: `市集成交:${MATERIAL_NAMES[r.kind as MaterialKind]} ×${r.qty},售價 ${r.price},扣除手續費後所得 ${sellerGets} 金幣` });
      if (!npcSeller) this.guard.record(r.seller_id, characterId, r.price);
      return { ok: true };
    });
    return { character: this.g.getOverview(characterId), ...this.browse(characterId) };
  }
}
