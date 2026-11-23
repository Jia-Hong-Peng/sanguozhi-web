import { randomUUID } from 'node:crypto';
import {
  consumablePrice,
  createRng,
  firstFreeCell,
  generateStock,
  itemPrice,
  shopRefreshMs,
  type Item,
  type Slot,
} from '@sgz/core';
import { affixes, cities, consumableByKind, consumables, itemTemplates } from '@sgz/data';
import type { ConsumableService } from './consumables';
import { GameError } from './errors';
import type { Game } from './game';

export const MERCHANTS = {
  weaponsmith: { name: '兵器鐵匠', slots: ['weapon'] as Slot[] },
  armorsmith: { name: '盔甲鐵匠', slots: ['helmet', 'chest', 'gloves', 'boots', 'shield'] as Slot[] },
  general: { name: '南北雜貨', slots: ['ring', 'amulet'] as Slot[] },
  alchemist: { name: '藥鋪', slots: [] as Slot[] },
} as const;

export type MerchantKey = keyof typeof MERCHANTS;
export const isMerchant = (k: string): k is MerchantKey => k in MERCHANTS;

/** 商店。每個角色在每座城、每種商人各有一份定時刷新的庫存。 */
export class ShopService {
  constructor(
    private readonly g: Game,
    private readonly consumablesSvc: ConsumableService,
  ) {}

  /** 取得(必要時重新產生)庫存。必須在交易內呼叫。 */
  private ensureStock(characterId: string, cityId: string, merchant: Exclude<MerchantKey, 'alchemist'>, level: number) {
    const key = `${cityId}:${merchant}`;
    const now = this.g.now();
    const row = this.g.db
      .prepare('SELECT refresh_at, stock_level, items FROM merchant_stock WHERE character_id = ? AND merchant_key = ?')
      .get(characterId, key) as { refresh_at: number; stock_level: number; items: string } | undefined;
    // 到時間、或玩家等級和進貨時差太多,就重新進貨
    if (row && now < row.refresh_at && Math.abs(row.stock_level - level) < 3) {
      return { items: JSON.parse(row.items) as Item[], refreshAt: row.refresh_at };
    }
    const city = cities.find((c) => c.id === cityId)!;
    const rng = createRng(this.g.seedSource());
    const items = generateStock(
      rng,
      this.g.cfg,
      itemTemplates,
      affixes,
      { playerLevel: level, levelBonus: city.shopLevelBonus, slots: MERCHANTS[merchant].slots, size: this.g.cfg.shop.stockSize[merchant] },
      () => randomUUID(),
    );
    const refreshAt = now + shopRefreshMs(this.g.cfg);
    this.g.db
      .prepare(
        'INSERT INTO merchant_stock (character_id, merchant_key, refresh_at, stock_level, items) VALUES (?, ?, ?, ?, ?) ON CONFLICT(character_id, merchant_key) DO UPDATE SET refresh_at = excluded.refresh_at, stock_level = excluded.stock_level, items = excluded.items',
      )
      .run(characterId, key, refreshAt, level, JSON.stringify(items));
    return { items, refreshAt };
  }

  getShop(characterId: string, merchant: string) {
    if (!isMerchant(merchant)) throw new GameError('BAD_MERCHANT', '找不到這位商人', 404);
    const m = MERCHANTS[merchant];
    return this.g.run(characterId, undefined, () => {
      const r = this.g.loadChar(characterId);
      const cityId = this.g.requireInCity(r);
      this.g.settleTravel(characterId);
      const city = cities.find((c) => c.id === cityId)!;
      const now = this.g.now();
      if (merchant === 'alchemist') {
        const have = this.consumablesSvc.counts(characterId);
        return {
          merchant,
          name: m.name,
          city: { id: city.id, name: city.name },
          serverTime: now,
          refreshAt: null as number | null,
          items: [] as Array<{ item: Item; price: number; levelOk: boolean }>,
          consumables: consumables.map((c) => ({
            kind: c.kind,
            name: c.name,
            description: c.description,
            price: this.g.discounted(consumablePrice(c, r.level, this.g.cfg), this.g.rankPerks(characterId, cityId).discount),
            owned: have[c.kind] ?? 0,
          })),
        };
      }
      const st = this.ensureStock(characterId, cityId, merchant, r.level);
      return {
        merchant,
        name: m.name,
        city: { id: city.id, name: city.name },
        serverTime: now,
        refreshAt: st.refreshAt as number | null,
        items: st.items.map((item) => ({ item, price: this.g.discounted(itemPrice(item, this.g.cfg), this.g.rankPerks(characterId, cityId).discount), levelOk: r.level >= item.levelReq })),
        consumables: [] as Array<{ kind: string; name: string; description: string; price: number; owned: number }>,
      };
    });
  }

  buyItem(characterId: string, merchant: string, itemId: string, key?: string) {
    if (!isMerchant(merchant) || merchant === 'alchemist') throw new GameError('BAD_MERCHANT', '這位商人不賣裝備', 404);
    this.g.run(characterId, key, () => {
      const r = this.g.loadChar(characterId);
      const cityId = this.g.requireInCity(r);
      this.g.settleTravel(characterId);
      const st = this.ensureStock(characterId, cityId, merchant, r.level);
      const item = st.items.find((i) => i.id === itemId);
      if (!item) throw new GameError('SOLD_OUT', '這件商品已經賣掉或下架了', 404);
      const price = this.g.discounted(itemPrice(item, this.g.cfg), this.g.rankPerks(characterId, cityId).discount);
      const cell = firstFreeCell(this.g.bagCells(this.g.loadItems(characterId)), this.g.cfg);
      if (!cell) throw new GameError('BAG_FULL', '背包已滿');
      const pay = this.g.db.prepare('UPDATE characters SET gold = gold - ? WHERE id = ? AND gold >= ?').run(price, characterId, price);
      if (Number(pay.changes) !== 1) throw new GameError('NOT_ENOUGH_GOLD', `金幣不足,需要 ${price} 金幣`);
      const rest = st.items.filter((i) => i.id !== itemId);
      this.g.db
        .prepare('UPDATE merchant_stock SET items = ? WHERE character_id = ? AND merchant_key = ?')
        .run(JSON.stringify(rest), characterId, `${cityId}:${merchant}`);
      this.g.insertItem(characterId, item, { location: 'bag', page: cell.page, cell: cell.cell });
      return { ok: true };
    });
    return { shop: this.getShop(characterId, merchant), character: this.g.getOverview(characterId) };
  }

  buyConsumable(characterId: string, kind: string, count: number, key?: string) {
    const def = consumableByKind.get(kind);
    if (!def) throw new GameError('BAD_ITEM', '未知的道具', 404);
    const n = Math.floor(count);
    if (!Number.isFinite(n) || n < 1 || n > this.g.cfg.consumables.stackMax) throw new GameError('BAD_COUNT', '數量不正確');
    this.g.run(characterId, key, () => {
      const r = this.g.loadChar(characterId);
      const buyCity = this.g.requireInCity(r);
      this.g.settleTravel(characterId);
      const owned = this.consumablesSvc.counts(characterId)[kind] ?? 0;
      if (owned + n > this.g.cfg.consumables.stackMax) throw new GameError('STACK_FULL', `最多只能帶 ${this.g.cfg.consumables.stackMax} 個`);
      const total = this.g.discounted(consumablePrice(def, r.level, this.g.cfg), this.g.rankPerks(characterId, buyCity).discount) * n;
      const pay = this.g.db.prepare('UPDATE characters SET gold = gold - ? WHERE id = ? AND gold >= ?').run(total, characterId, total);
      if (Number(pay.changes) !== 1) throw new GameError('NOT_ENOUGH_GOLD', `金幣不足,需要 ${total} 金幣`);
      this.consumablesSvc.add(characterId, kind, n);
      return { ok: true };
    });
    return { shop: this.getShop(characterId, 'alchemist'), character: this.g.getOverview(characterId) };
  }
}
