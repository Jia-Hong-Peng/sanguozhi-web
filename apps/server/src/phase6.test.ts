import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { auctionSaleSplit, itemPrice, npcBidCeiling, npcLevelAt, npcRounds, npcTickMs, type BalanceConfig, type Item } from '@sgz/core';
import { balance, itemTemplates, npcGuilds, npcs } from '@sgz/data';
import { buildApp, type BuiltApp } from './app';

interface Player {
  token: string;
  id: string;
  name: string;
  call: (method: 'GET' | 'POST', url: string, body?: unknown) => Promise<{ status: number; json: any }>;
}
interface World {
  built: BuiltApp;
  clock: { t: number };
  join: (name: string) => Promise<Player>;
  set: (p: Player, cols: Record<string, number>) => void;
  tick: (n?: number) => Promise<void>;
  p: Player;
}

const open: BuiltApp[] = [];
afterEach(async () => {
  while (open.length) await open.pop()!.close().catch(() => {});
});

const busy = (over: Partial<BalanceConfig['npc']> = {}): BalanceConfig => ({ ...balance, npc: { ...balance.npc, ...over } });

async function world(config: BalanceConfig = balance, npc = true): Promise<World> {
  const clock = { t: 1_700_000_000_000 };
  let seed = 3000;
  const built = await buildApp({ dbPath: ':memory:', config, clock: () => clock.t, seedSource: () => ++seed, npc });
  open.push(built);
  let n = 0;
  const join = async (name: string): Promise<Player> => {
    n++;
    const p = { token: '', id: '', name } as Player;
    p.call = async (method, url, body) => {
      const res = await built.app.inject({ method, url, payload: body as never, headers: p.token ? { authorization: `Bearer ${p.token}` } : {} });
      return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : null };
    };
    const reg = await p.call('POST', '/api/auth/register', { username: `user${n}`, password: 'secret123' });
    p.token = reg.json.token;
    const c = await p.call('POST', '/api/character', { name, gender: 'male', avatar: n % 12 });
    p.id = c.json.id;
    return p;
  };
  const set = (p: Player, cols: Record<string, number>) => {
    const sets = Object.keys(cols).map((k) => `${k} = ?`).join(', ');
    built.db.prepare(`UPDATE characters SET ${sets} WHERE id = ?`).run(...Object.values(cols), p.id);
  };
  const p = await join('旅人');
  // 每個「輪」之間隔一個 tick 週期,再由真人的任何請求觸發
  const tick = async (rounds = 1) => {
    for (let i = 0; i < rounds; i++) {
      clock.t += npcTickMs(config) + 1000;
      await p.call('GET', '/api/character');
      await p.call('GET', '/api/auctions');
    }
  };
  return { built, clock, join, set, tick, p };
}

const giveItem = (w: World, p: Player, over: Partial<Item> = {}, cell = 0): Item => {
  const item: Item = {
    id: `it-${Math.random().toString(36).slice(2)}`, templateId: 'wpn_huanshou', name: '旅人的刀', slot: 'weapon', rarity: 'rare', itemLevel: 10, levelReq: 1,
    minDamage: 30, maxDamage: 40, armor: 0, block: 0, attrs: {}, crit: 0, prefix: null, suffix: null, sellValue: 10, ...over,
  };
  w.built.db.prepare("INSERT INTO items (id, character_id, data, location, page, cell, created_at) VALUES (?, ?, ?, 'bag', 0, ?, 0)").run(item.id, p.id, JSON.stringify(item), cell);
  return item;
};

const count = (w: World, sql: string, ...args: unknown[]) => (w.built.db.prepare(sql).get(...(args as never[])) as { n: number }).n;

describe('NPC 純函式', () => {
  it('等級隨時間成長,飽和在上限之下,而且不會倒退', () => {
    let prev = 0;
    for (const h of [0, 1, 10, 50, 200, 1000, 100000]) {
      const lv = npcLevelAt(10, 40, h, 1, balance);
      expect(lv).toBeGreaterThanOrEqual(prev);
      expect(lv).toBeLessThanOrEqual(40);
      prev = lv;
    }
    expect(npcLevelAt(10, 40, 0, 1, balance)).toBe(10);
    expect(npcLevelAt(10, 40, 100000, 1, balance)).toBe(40);
    expect(npcLevelAt(10, 40, 5, 5, balance)).toBeGreaterThanOrEqual(npcLevelAt(10, 40, 5, 1, balance));
  });

  it('出價上限一定低於店面價(沒有「店裡買、賣給 NPC」的套利)', () => {
    for (const t of itemTemplates) {
      for (const rarity of ['common', 'uncommon', 'rare', 'epic', 'legendary'] as const) {
        const item = { slot: t.slot, itemLevel: Math.max(1, t.minLevel), rarity } as Item;
        const shop = itemPrice(item, balance);
        expect(npcBidCeiling(shop, balance)).toBeLessThan(shop);
      }
    }
  });

  it('補算的輪數有上限', () => {
    const ms = npcTickMs(balance);
    expect(npcRounds(null, 0, balance)).toBe(1);
    expect(npcRounds(1000, 1000 + ms - 1, balance)).toBe(0);
    expect(npcRounds(1000, 1000 + ms * 3, balance)).toBe(3);
    expect(npcRounds(1000, 1000 + ms * 1000, balance)).toBe(balance.npc.maxCatchUp);
  });

  it('名冊:名字不重複、長度合法、公會與會長都存在', () => {
    const names = new Set(npcs.map((n) => n.name));
    expect(names.size).toBe(npcs.length);
    for (const n of npcs) {
      expect(n.name.length).toBeGreaterThanOrEqual(2);
      expect(n.name.length).toBeLessThanOrEqual(8);
      expect(n.name).not.toMatch(/[<>&"'\\\s]/);
      expect(n.cap).toBeGreaterThan(n.startLevel);
      expect(n.avatar).toBeGreaterThanOrEqual(0);
      expect(n.avatar).toBeLessThanOrEqual(11);
    }
    for (const g of npcGuilds) {
      expect(npcs.find((n) => n.name === g.leader)?.guild).toBe(g.id);
    }
  });
});

describe('NPC 建立', () => {
  it('啟動時建立 NPC 與公會,重複建立不會變多', async () => {
    const w = await world();
    expect(count(w, 'SELECT COUNT(*) AS n FROM characters WHERE is_npc = 1')).toBe(npcs.length);
    expect(count(w, 'SELECT COUNT(*) AS n FROM guilds')).toBe(npcGuilds.length);
    expect(count(w, 'SELECT COUNT(*) AS n FROM guild_members')).toBe(npcs.filter((n) => n.guild).length);
  });

  it('沒開 NPC 時世界是空的', async () => {
    const w = await world(balance, false);
    expect(count(w, 'SELECT COUNT(*) AS n FROM characters WHERE is_npc = 1')).toBe(0);
    await w.tick(3);
    expect(count(w, 'SELECT COUNT(*) AS n FROM auctions')).toBe(0);
    // 傳聞裡只會有歷史大事(不是 NPC 產生的)
    expect(((await w.p.call('GET', '/api/feed')).json.feed as any[]).filter((f) => f.kind !== 'history')).toEqual([]);
  });

  it('NPC 不能登入(任何密碼都不行),也不會讓伺服器出錯', async () => {
    const w = await world();
    for (const pw of ['', 'secret123', 'npc_1', 'x'.repeat(50)]) {
      const r = await w.built.app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: 'npc_1', password: pw } });
      expect(r.statusCode).toBe(401);
    }
  });

  it('NPC 的名字被先佔了,真人不能用', async () => {
    const w = await world();
    const reg = await w.built.app.inject({ method: 'POST', url: '/api/auth/register', payload: { username: 'someone', password: 'secret123' } });
    const token = JSON.parse(reg.body).token;
    const c = await w.built.app.inject({ method: 'POST', url: '/api/character', payload: { name: '白眉客', gender: 'male', avatar: 1 }, headers: { authorization: `Bearer ${token}` } });
    expect(c.statusCode).toBe(409);
  });
});

describe('NPC 與排行榜、公會', () => {
  it('排行榜有 NPC 並且標示;玩家排在後面也看得到自己的名次', async () => {
    const w = await world();
    const lb = (await w.p.call('GET', '/api/leaderboard/level')).json;
    expect(lb.entries.length).toBe(Math.min(50, npcs.length + 1));
    expect(lb.entries.filter((e: any) => e.npc).length).toBe(npcs.length);
    expect(lb.entries.find((e: any) => e.isMe).npc).toBe(false);
    expect(lb.me.rank).toBeGreaterThan(1);
  });

  it('NPC 的等級隨時間成長', async () => {
    const w = await world();
    const before = (w.built.db.prepare("SELECT level FROM characters WHERE name = '宋小豆'").get() as { level: number }).level;
    w.clock.t += 200 * 3_600_000;
    await w.tick(1);
    const after = (w.built.db.prepare("SELECT level FROM characters WHERE name = '宋小豆'").get() as { level: number }).level;
    expect(after).toBeGreaterThan(before);
    expect(after).toBeLessThanOrEqual(24);
  });

  it('可以加入 NPC 公會,會看到 NPC 成員與公會留言,而且成員標示為 NPC', async () => {
    const w = await world(busy({ chatChance: 1 }));
    w.set(w.p, { level: 12 });
    const gid = (await w.p.call('GET', '/api/guilds')).json.guilds[0].id;
    expect((await w.p.call('POST', '/api/guild/join', { guildId: gid })).status).toBe(200);
    await w.tick(3);
    const mine = (await w.p.call('GET', '/api/guild')).json.guild;
    expect(mine.memberList.filter((m: any) => m.npc).length).toBeGreaterThanOrEqual(3);
    expect(mine.messages.length).toBeGreaterThan(0);
    expect(mine.messages[0].text).not.toContain('{n}');
    expect(mine.donatedTotal).toBeGreaterThan(0);
  });
});

describe('NPC 的拍賣', () => {
  it('NPC 會自己上架,數量有上限,價格高於店面價', async () => {
    const w = await world(busy({ listChance: 1 }));
    await w.tick(20);
    const n = count(w, "SELECT COUNT(*) AS n FROM auctions a JOIN characters c ON c.id = a.seller_id WHERE a.status = 'active' AND c.is_npc = 1");
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThanOrEqual(balance.npc.maxAuctions);
    const rows = w.built.db.prepare('SELECT item, start_price, buyout_price FROM auctions').all() as Array<{ item: string; start_price: number; buyout_price: number }>;
    for (const r of rows) {
      const item = JSON.parse(r.item) as Item;
      const shop = itemPrice(item, balance);
      expect(r.start_price).toBeGreaterThanOrEqual(Math.floor(shop * balance.npc.listMarkup[0]) - 1);
      expect(r.buyout_price).toBeGreaterThan(r.start_price);
    }
  });

  it('玩家可以標 NPC 的拍賣,得標後物品寄到郵箱,NPC 不會收到信', async () => {
    const w = await world(busy({ listChance: 1, bidChance: 0 }));
    w.set(w.p, { gold: 10_000_000, level: 50 });
    await w.tick(2);
    const list = (await w.p.call('GET', '/api/auctions')).json.auctions;
    const a = list[0];
    expect(a.sellerName).toBeTruthy();
    const r = await w.p.call('POST', `/api/auctions/${a.id}/bid`, { amount: a.buyoutPrice });
    expect(r.status).toBe(200);
    expect(r.json.bought).toBe(true);
    const mail = (await w.p.call('GET', '/api/mail')).json.mails;
    expect(mail.some((m: any) => m.kind === 'item' && m.item.id === a.item.id)).toBe(true);
    expect(count(w, 'SELECT COUNT(*) AS n FROM mailbox m JOIN characters c ON c.id = m.character_id WHERE c.is_npc = 1')).toBe(0);
  });

  it('NPC 會買玩家的拍賣:價格在上限以內就成交,賣家拿到扣手續費的金幣', async () => {
    const w = await world(busy({ bidChance: 1, minAgeMinutes: 0, listChance: 0 }));
    w.set(w.p, { gold: 100000 });
    const item = giveItem(w, w.p, { itemLevel: 8, rarity: 'uncommon', slot: 'weapon' });
    const shop = itemPrice(item, balance);
    const start = Math.max(1, Math.floor(shop * 0.3));
    expect((await w.p.call('POST', '/api/auctions', { itemId: item.id, startPrice: start, hours: 12 })).status).toBe(200);
    await w.tick(1);
    const a = (await w.p.call('GET', '/api/auctions/mine')).json.listed[0];
    expect(a.bidCount).toBeGreaterThanOrEqual(1);
    expect(a.currentBid).toBeGreaterThanOrEqual(start);
    expect(a.currentBid).toBeLessThanOrEqual(npcBidCeiling(shop, balance));
    // 結標
    w.clock.t += 13 * 3_600_000;
    await w.p.call('GET', '/api/auctions');
    const mails = (await w.p.call('GET', '/api/mail')).json.mails;
    const gold = mails.find((m: any) => m.kind === 'gold');
    expect(gold).toBeTruthy();
    expect(gold.gold).toBe(auctionSaleSplit(a.currentBid > 0 ? (w.built.db.prepare('SELECT current_bid AS c FROM auctions WHERE id = ?').get(a.id) as { c: number }).c : 0, balance).sellerGets);
    expect(mails.some((m: any) => m.kind === 'item')).toBe(false);
    expect(count(w, "SELECT COUNT(*) AS n FROM auctions WHERE status = 'sold'")).toBe(1);
  });

  it('起標價高過 NPC 的上限:NPC 不會出價,流標後物品退回', async () => {
    const w = await world(busy({ bidChance: 1, minAgeMinutes: 0, listChance: 0 }));
    w.set(w.p, { gold: 100000 });
    const item = giveItem(w, w.p, { itemLevel: 8, rarity: 'uncommon' });
    const shop = itemPrice(item, balance);
    await w.p.call('POST', '/api/auctions', { itemId: item.id, startPrice: shop * 2, hours: 12 });
    await w.tick(5);
    expect((await w.p.call('GET', '/api/auctions/mine')).json.listed[0].bidCount).toBe(0);
    w.clock.t += 13 * 3_600_000;
    await w.p.call('GET', '/api/auctions');
    const mails = (await w.p.call('GET', '/api/mail')).json.mails;
    expect(mails.some((m: any) => m.kind === 'item' && m.item.id === item.id)).toBe(true);
  });

  it('NPC 出價時,被超越的真人拿回金幣;NPC 超越真人時也一樣', async () => {
    const w = await world(busy({ bidChance: 1, minAgeMinutes: 0, listChance: 0 }));
    const seller = await w.join('賣家');
    w.set(seller, { gold: 100000 });
    w.set(w.p, { gold: 100000 });
    const item = giveItem(w, seller, { itemLevel: 8, rarity: 'rare' });
    const shop = itemPrice(item, balance);
    const start = Math.floor(shop * 0.2);
    await seller.call('POST', '/api/auctions', { itemId: item.id, startPrice: start, hours: 24 });
    const id = (await w.p.call('GET', '/api/auctions')).json.auctions[0].id;
    const before = (await w.p.call('GET', '/api/character')).json.gold;
    expect((await w.p.call('POST', `/api/auctions/${id}/bid`, { amount: start })).status).toBe(200);
    expect((await w.p.call('GET', '/api/character')).json.gold).toBe(before - start);
    await w.tick(1);
    // NPC 超越了我:金幣全額退還
    const after = (await w.p.call('GET', '/api/character')).json.gold;
    expect(after).toBe(before);
    expect((w.built.db.prepare('SELECT high_bidder FROM auctions WHERE id = ?').get(id) as { high_bidder: string }).high_bidder).not.toBe(w.p.id);
  });
});

describe('NPC 的市集', () => {
  it('NPC 會上架材料,數量有上限', async () => {
    const w = await world(busy({ marketChance: 1 }));
    await w.tick(20);
    const n = count(w, "SELECT COUNT(*) AS n FROM market_listings m JOIN characters c ON c.id = m.seller_id WHERE m.status = 'active' AND c.is_npc = 1");
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThanOrEqual(balance.npc.maxMarket);
  });

  it('NPC 收公道價以內的玩家材料,不收太貴的', async () => {
    const w = await world(busy({ marketChance: 1, minAgeMinutes: 0, listChance: 0 }));
    w.built.db.prepare("INSERT INTO materials (character_id, kind, count) VALUES (?, 'iron', 100)").run(w.p.id);
    await w.p.call('POST', '/api/market', { kind: 'iron', qty: 10, price: 10 * 100 }); // 單價 100,遠高於公道價
    await w.p.call('POST', '/api/market', { kind: 'iron', qty: 10, price: 10 * 10 }); // 單價 10,公道
    await w.tick(3);
    const mine = (await w.p.call('GET', '/api/market/mine')).json.listings;
    expect(mine).toHaveLength(1);
    expect(mine[0].unitPrice).toBe(100);
    const mails = (await w.p.call('GET', '/api/mail')).json.mails;
    expect(mails.filter((m: any) => m.kind === 'gold')).toHaveLength(1);
    expect(mails[0].gold).toBe(95);
  });

  it('玩家買 NPC 的材料:付金幣拿材料,不受同一賣家的成交次數限制', async () => {
    const w = await world(busy({ marketChance: 1 }));
    w.set(w.p, { gold: 10_000_000 });
    await w.tick(10);
    let bought = 0;
    for (let i = 0; i < balance.trade.pairLimit + 2; i++) {
      const l = (await w.p.call('GET', '/api/market')).json.listings.find((x: any) => x.sellerName === '白眉客' || true);
      if (!l) break;
      const r = await w.p.call('POST', `/api/market/${l.id}/buy`);
      if (r.status === 200) bought++;
    }
    expect(bought).toBe(balance.trade.pairLimit + 2);
    expect(count(w, 'SELECT COUNT(*) AS n FROM mailbox m JOIN characters c ON c.id = m.character_id WHERE c.is_npc = 1')).toBe(0);
  });
});

describe('江湖傳聞', () => {
  it('NPC 的活動會留下傳聞,新的在前,而且有數量上限', async () => {
    const w = await world(busy({ listChance: 1, marketChance: 1, feedMax: 10 }));
    await w.tick(30);
    const feed = (await w.p.call('GET', '/api/feed?limit=50')).json.feed;
    expect(feed.length).toBeGreaterThan(0);
    expect(feed.length).toBeLessThanOrEqual(10);
    for (let i = 1; i < feed.length; i++) expect(feed[i - 1].at).toBeGreaterThanOrEqual(feed[i].at);
    expect(feed[0].text.length).toBeGreaterThan(5);
  });

  it('沒登入不能看傳聞', async () => {
    const w = await world();
    expect((await w.built.app.inject({ method: 'GET', url: '/api/feed' })).statusCode).toBe(401);
  });
});

describe('補算與穩定性', () => {
  it('伺服器停很久之後,一次最多補 maxCatchUp 輪', async () => {
    const w = await world(busy({ listChance: 1, maxAuctions: 1000 }));
    await w.tick(1);
    const base = count(w, 'SELECT COUNT(*) AS n FROM auctions');
    w.clock.t += 10_000 * npcTickMs(balance);
    await w.p.call('GET', '/api/character');
    const added = count(w, 'SELECT COUNT(*) AS n FROM auctions') - base;
    expect(added).toBeLessThanOrEqual(balance.npc.maxCatchUp);
    expect(added).toBeGreaterThan(0);
  });

  it('同一個週期內多次請求不會重複動作', async () => {
    const w = await world(busy({ listChance: 1 }));
    await w.tick(1);
    const base = count(w, 'SELECT COUNT(*) AS n FROM auctions');
    for (let i = 0; i < 10; i++) await w.p.call('GET', '/api/character');
    expect(count(w, 'SELECT COUNT(*) AS n FROM auctions')).toBe(base);
  });

  it('重啟(同一個資料庫重新建立 app)後不會再多建 NPC 或公會', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sgz-npc-'));
    try {
      const dbPath = join(dir, 'g.sqlite');
      const first = await buildApp({ dbPath, npc: true });
      first.db.prepare("UPDATE characters SET gold = 5 WHERE name = '白眉客'").run();
      await first.close();
      const second = await buildApp({ dbPath, npc: true });
      const n = (second.db.prepare('SELECT COUNT(*) AS n FROM characters WHERE is_npc = 1').get() as { n: number }).n;
      const g = (second.db.prepare('SELECT COUNT(*) AS n FROM guilds').get() as { n: number }).n;
      const a = (second.db.prepare('SELECT COUNT(*) AS n FROM accounts').get() as { n: number }).n;
      expect(n).toBe(npcs.length);
      expect(g).toBe(npcGuilds.length);
      expect(a).toBe(npcs.length);
      expect((second.db.prepare("SELECT gold FROM characters WHERE name = '白眉客'").get() as { gold: number }).gold).toBe(5);
      await second.close();
    } finally {
      await new Promise((r) => setTimeout(r, 50));
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
