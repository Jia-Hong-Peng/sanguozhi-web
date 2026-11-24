import { BOON_NAMES, boonKey, buffAmount, consumablePrice, healAmount, type Attr } from '@sgz/core';
import { consumableByKind, consumables } from '@sgz/data';
import { GameError } from './errors';
import type { Game } from './game';

/** 道具:回復藥與限時增益(計謀)。以數量記錄,不佔背包格。 */
export class ConsumableService {
  constructor(private readonly g: Game) {}

  counts(characterId: string): Record<string, number> {
    const rows = this.g.db.prepare('SELECT kind, count FROM consumables WHERE character_id = ? AND count > 0').all(characterId) as Array<{ kind: string; count: number }>;
    return Object.fromEntries(rows.map((r) => [r.kind, r.count]));
  }

  list(characterId: string) {
    const r = this.g.loadChar(characterId);
    const have = this.counts(characterId);
    const now = this.g.now();
    const live = this.g.liveState(r, this.g.equippedOf(this.g.loadItems(characterId)), now);
    return {
      serverTime: now,
      items: consumables.map((c) => ({
        kind: c.kind,
        name: c.name,
        description: c.description,
        type: c.type,
        attr: c.type === 'buff' ? c.attr : null,
        count: have[c.kind] ?? 0,
        effectText:
          c.type === 'heal'
            ? `回復 ${healAmount(c, live.max, this.g.cfg)} 點生命`
            : c.type === 'boon'
              ? `出征、擂台、關隘的${BOON_NAMES[c.boon]} +${this.g.cfg.consumables.boon.pct[c.boon]}%,持續 ${this.g.cfg.consumables.boon.minutes} 分鐘`
              : `${buffAmount(r.level, this.g.cfg)} 點,持續 ${this.g.cfg.consumables.buff.minutes} 分鐘`,
      })),
      effects: live.effects.map((e) => ({ attr: e.attr, amount: e.amount, expiresAt: e.expiresAt })),
    };
  }

  /** 在交易內增加數量。 */
  add(characterId: string, kind: string, n: number): void {
    this.g.db
      .prepare('INSERT INTO consumables (character_id, kind, count) VALUES (?, ?, ?) ON CONFLICT(character_id, kind) DO UPDATE SET count = count + excluded.count')
      .run(characterId, kind, n);
  }

  use(characterId: string, kind: string, key?: string) {
    const def = consumableByKind.get(kind);
    if (!def) throw new GameError('BAD_ITEM', '未知的道具', 404);
    this.g.run(characterId, key, () => {
      const r = this.g.loadChar(characterId);
      const equipped = this.g.equippedOf(this.g.loadItems(characterId));
      const now = this.g.now();
      const live = this.g.liveState(r, equipped, now);
      if (def.type === 'heal' && live.hp.hp >= live.max) throw new GameError('HP_FULL', '生命已經是滿的');
      // 先扣數量(條件更新,沒有庫存就失敗),再產生效果
      const dec = this.g.db
        .prepare('UPDATE consumables SET count = count - 1 WHERE character_id = ? AND kind = ? AND count >= 1')
        .run(characterId, kind);
      if (Number(dec.changes) !== 1) throw new GameError('NO_STOCK', '你沒有這個道具');
      if (def.type === 'heal') {
        const hp = Math.min(live.max, live.hp.hp + healAmount(def, live.max, this.g.cfg));
        this.g.db.prepare('UPDATE characters SET hp = ?, hp_updated_at = ?, exp_points = ?, exp_points_updated_at = ? WHERE id = ?')
          .run(hp, now, live.ap.points, live.ap.updatedAt, characterId);
      } else if (def.type === 'boon') {
        const B = this.g.cfg.consumables.boon;
        const expires = now + Math.round((B.minutes * 60_000) / Math.max(0.0001, this.g.cfg.gameSpeed));
        this.g.db
          .prepare('INSERT INTO effects (character_id, attr, amount, expires_at) VALUES (?, ?, ?, ?) ON CONFLICT(character_id, attr) DO UPDATE SET amount = excluded.amount, expires_at = excluded.expires_at')
          .run(characterId, boonKey(def.boon), B.pct[def.boon], expires);
      } else {
        this.g.settleVitals(characterId);
        const expires = now + Math.round((this.g.cfg.consumables.buff.minutes * 60_000) / Math.max(0.0001, this.g.cfg.gameSpeed));
        this.g.db
          .prepare('INSERT INTO effects (character_id, attr, amount, expires_at) VALUES (?, ?, ?, ?) ON CONFLICT(character_id, attr) DO UPDATE SET amount = excluded.amount, expires_at = excluded.expires_at')
          .run(characterId, def.attr as Attr, buffAmount(r.level, this.g.cfg), expires);
      }
      return { ok: true };
    });
    return { items: this.list(characterId), character: this.g.getOverview(characterId) };
  }

  price(kind: string, level: number): number {
    const def = consumableByKind.get(kind)!;
    return consumablePrice(def, level, this.g.cfg);
  }
}
