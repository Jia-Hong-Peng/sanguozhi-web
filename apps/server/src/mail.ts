import { randomUUID } from 'node:crypto';
import { firstFreeCell, type Item } from '@sgz/core';
import { GameError } from './errors';
import type { Game } from './game';

type Row = Record<string, any>;

export type MailInput =
  | { kind: 'gold'; gold: number; note: string }
  | { kind: 'item'; item: Item; note: string };

/**
 * 郵箱。拍賣成交、流標、退回的金幣與物品都先進郵箱,
 * 玩家自己領取,所以背包滿了也不會讓物品或金幣消失。
 */
export class MailService {
  constructor(private readonly g: Game) {}

  /** 寄信。必須在交易內呼叫。 */
  send(characterId: string, m: MailInput): string {
    const id = randomUUID();
    this.g.db
      .prepare('INSERT INTO mailbox (id, character_id, kind, gold, item, note, created_at, claimed_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)')
      .run(id, characterId, m.kind, m.kind === 'gold' ? m.gold : 0, m.kind === 'item' ? JSON.stringify(m.item) : null, m.note, this.g.now());
    return id;
  }

  unclaimedCount(characterId: string): number {
    return (this.g.db.prepare('SELECT COUNT(*) AS n FROM mailbox WHERE character_id = ? AND claimed_at IS NULL').get(characterId) as { n: number }).n;
  }

  private view(r: Row) {
    return {
      id: r.id as string,
      kind: r.kind as 'gold' | 'item',
      gold: r.gold as number,
      item: r.item ? (JSON.parse(r.item) as Item) : null,
      note: r.note as string,
      createdAt: r.created_at as number,
      claimedAt: (r.claimed_at ?? null) as number | null,
    };
  }

  list(characterId: string) {
    const open = this.g.db
      .prepare('SELECT * FROM mailbox WHERE character_id = ? AND claimed_at IS NULL ORDER BY created_at DESC, rowid DESC LIMIT 100')
      .all(characterId) as Row[];
    const done = this.g.db
      .prepare('SELECT * FROM mailbox WHERE character_id = ? AND claimed_at IS NOT NULL ORDER BY claimed_at DESC, rowid DESC LIMIT 10')
      .all(characterId) as Row[];
    return { serverTime: this.g.now(), mails: open.map((r) => this.view(r)), recent: done.map((r) => this.view(r)) };
  }

  /** 領取一封。必須在交易內呼叫。 */
  private claimOne(characterId: string, mailId: string): void {
    const row = this.g.db.prepare('SELECT * FROM mailbox WHERE id = ? AND character_id = ?').get(mailId, characterId) as Row | undefined;
    if (!row) throw new GameError('NOT_FOUND', '找不到這封信', 404);
    if (row.claimed_at !== null) throw new GameError('ALREADY_CLAIMED', '這封信已經領過了');
    let cell = null as ReturnType<typeof firstFreeCell>;
    if (row.kind === 'item') {
      cell = firstFreeCell(this.g.bagCells(this.g.loadItems(characterId)), this.g.cfg);
      if (!cell) throw new GameError('BAG_FULL', '背包已滿,請先整理背包再領取');
    }
    // 條件更新:只有未領取的才能領,同一封信不會領到兩次
    const res = this.g.db.prepare('UPDATE mailbox SET claimed_at = ? WHERE id = ? AND character_id = ? AND claimed_at IS NULL').run(this.g.now(), mailId, characterId);
    if (Number(res.changes) !== 1) throw new GameError('ALREADY_CLAIMED', '這封信已經領過了');
    if (row.kind === 'gold') {
      this.g.db.prepare('UPDATE characters SET gold = gold + ? WHERE id = ?').run(row.gold, characterId);
    } else {
      const item = JSON.parse(row.item) as Item;
      this.g.insertItem(characterId, item, { location: 'bag', page: cell!.page, cell: cell!.cell });
    }
  }

  claim(characterId: string, mailId: string, key?: string) {
    this.g.run(characterId, key, () => {
      this.claimOne(characterId, mailId);
      return { ok: true };
    });
    return { mail: this.list(characterId), character: this.g.getOverview(characterId) };
  }

  /** 一次領完。背包滿了的物品會留在郵箱。 */
  claimAll(characterId: string, key?: string) {
    const res = this.g.run(characterId, key, () => {
      const ids = (this.g.db.prepare('SELECT id FROM mailbox WHERE character_id = ? AND claimed_at IS NULL ORDER BY created_at, rowid').all(characterId) as Array<{ id: string }>).map((r) => r.id);
      let claimed = 0;
      let skipped = 0;
      for (const id of ids) {
        try {
          // 每封信在自己的保存點裡領取,失敗(背包滿)只影響那一封
          this.g.db.exec('SAVEPOINT mail_one');
          this.claimOne(characterId, id);
          this.g.db.exec('RELEASE mail_one');
          claimed++;
        } catch (e) {
          this.g.db.exec('ROLLBACK TO mail_one');
          this.g.db.exec('RELEASE mail_one');
          if (e instanceof GameError && e.code === 'BAG_FULL') skipped++;
          else throw e;
        }
      }
      return { claimed, skipped };
    });
    return { ...res, mail: this.list(characterId), character: this.g.getOverview(characterId) };
  }
}
