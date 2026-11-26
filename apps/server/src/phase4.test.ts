import { afterEach, describe, expect, it } from 'vitest';
import { auctionMinBid, auctionSaleSplit, dailyReward, type BalanceConfig, type Item } from '@sgz/core';
import { achievements, balance, jadeShop } from '@sgz/data';
import { buildApp, type BuiltApp } from './app';

/** 一台伺服器上的多名玩家。每名玩家有自己的帳號、token 與武將。 */
interface Player {
  token: string;
  id: string;
  name: string;
  call: (method: 'GET' | 'POST', url: string, body?: unknown, headers?: Record<string, string>) => Promise<{ status: number; json: any }>;
}
interface World {
  built: BuiltApp;
  clock: { t: number };
  join: (name: string) => Promise<Player>;
  set: (p: Player, cols: Record<string, number>) => void;
}

const open: BuiltApp[] = [];
afterEach(async () => {
  while (open.length) await open.pop()!.close().catch(() => {});
});

async function world(config: BalanceConfig = balance): Promise<World> {
  const clock = { t: 1_700_000_000_000 };
  let seed = 7000;
  const built = await buildApp({ dbPath: ':memory:', config, clock: () => clock.t, seedSource: () => ++seed });
  open.push(built);
  let n = 0;
  const join = async (name: string): Promise<Player> => {
    n++;
    const p = { token: '', id: '', name } as Player;
    p.call = async (method, url, body, headers = {}) => {
      const res = await built.app.inject({ method, url, payload: body as never, headers: { ...(p.token ? { authorization: `Bearer ${p.token}` } : {}), ...headers } });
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
  return { built, clock, join, set };
}

function giveItem(w: World, p: Player, over: Partial<Item> = {}, page = 0, cell = 0): Item {
  const item: Item = {
    id: `it-${Math.random().toString(36).slice(2)}`, templateId: 'wpn_huanshou', name: '拍賣刀', slot: 'weapon', rarity: 'rare', itemLevel: 10, levelReq: 1,
    minDamage: 30, maxDamage: 40, armor: 0, block: 0, attrs: {}, crit: 0, prefix: null, suffix: null, sellValue: 10, ...over,
  };
  w.built.db.prepare("INSERT INTO items (id, character_id, data, location, page, cell, created_at) VALUES (?, ?, ?, 'bag', ?, ?, 0)").run(item.id, p.id, JSON.stringify(item), page, cell);
  return item;
}

const gold = async (p: Player) => (await p.call('GET', '/api/character')).json.gold as number;
/** 自動結算(簽到與成就):回傳要告訴玩家的話。 */
const auto = async (p: Player) => {
  const r = await p.call('POST', '/api/auto');
  expect(r.status).toBe(200);
  return r.json.notices as string[];
};
const isDaily = (n: string) => n.startsWith('每日簽到');
/** 已經發過獎勵的成就 id。 */
const paidIds = async (p: Player) => ((await p.call('GET', '/api/achievements')).json.achievements as any[]).filter((x) => x.claimed).map((x) => x.id as string);
/** 這些成就的獎勵加總。 */
const rewardOf = (ids: string[]) => ids.reduce((acc, id) => {
  const def = achievements.find((q) => q.id === id)!;
  return { gold: acc.gold + def.reward.gold, jade: acc.jade + def.reward.jade };
}, { gold: 0, jade: 0 });

describe('拍賣', () => {
  it('上架:物品離開背包、扣上架費、出現在拍賣列表', async () => {
    const w = await world();
    const a = await w.join('賣家');
    w.set(a, { gold: 10000 });
    const it = giveItem(w, a);
    const r = await a.call('POST', '/api/auctions', { itemId: it.id, startPrice: 1000, hours: 24 });
    expect(r.status).toBe(200);
    expect(r.json.fee).toBe(20);
    expect(await gold(a)).toBe(10000 - 20);
    expect((await a.call('GET', '/api/inventory')).json.bag.find((b: any) => b.item.id === it.id)).toBeUndefined();
    const b = await w.join('買家');
    const list = (await b.call('GET', '/api/auctions')).json;
    expect(list.total).toBe(1);
    expect(list.auctions[0]).toMatchObject({ sellerName: '賣家', startPrice: 1000, currentBid: 0, minBid: 1000, mine: false });
    expect(list.auctions[0].item).toEqual(it);
  });

  it('只能拍賣背包裡的裝備,上架數量有上限,價格要合理', async () => {
    const w = await world();
    const a = await w.join('賣家');
    w.set(a, { gold: 1_000_000 });
    const worn = (await a.call('GET', '/api/character')).json.equipped.weapon;
    expect((await a.call('POST', '/api/auctions', { itemId: worn.id, startPrice: 100, hours: 24 })).json.error.code).toBe('NOT_IN_BAG');
    const it = giveItem(w, a);
    expect((await a.call('POST', '/api/auctions', { itemId: it.id, startPrice: 0, hours: 24 })).json.error.code).toBe('BAD_PRICE');
    expect((await a.call('POST', '/api/auctions', { itemId: it.id, startPrice: 100, buyoutPrice: 50, hours: 24 })).json.error.code).toBe('BAD_PRICE');
    expect((await a.call('POST', '/api/auctions', { itemId: it.id, startPrice: 100, hours: 7 })).json.error.code).toBe('BAD_DURATION');
    for (let i = 0; i < balance.auction.maxListings; i++) {
      const x = giveItem(w, a, {}, 0, i + 1);
      expect((await a.call('POST', '/api/auctions', { itemId: x.id, startPrice: 100, hours: 12 })).status).toBe(200);
    }
    expect((await a.call('POST', '/api/auctions', { itemId: it.id, startPrice: 100, hours: 12 })).json.error.code).toBe('TOO_MANY');
    // 失敗的上架不會讓物品消失
    expect((await a.call('GET', '/api/inventory')).json.bag.find((b: any) => b.item.id === it.id)).toBeTruthy();
  });

  it('上架費不夠不能上架,物品留在背包', async () => {
    const w = await world();
    const a = await w.join('賣家');
    w.set(a, { gold: 5 });
    const it = giveItem(w, a);
    expect((await a.call('POST', '/api/auctions', { itemId: it.id, startPrice: 10000, hours: 24 })).json.error.code).toBe('NOT_ENOUGH_GOLD');
    expect((await a.call('GET', '/api/inventory')).json.bag.find((b: any) => b.item.id === it.id)).toBeTruthy();
    expect(await gold(a)).toBe(5);
  });

  async function listed(w: World, price = 1000, buyout: number | null = null, name = '賣家') {
    const s = await w.join(name);
    w.set(s, { gold: 100000 });
    const it = giveItem(w, s);
    const r = await s.call('POST', '/api/auctions', { itemId: it.id, startPrice: price, buyoutPrice: buyout, hours: 24 });
    return { s, it, id: r.json.id as string };
  }

  it('出價:扣款託管;被超越時前一位全額退還', async () => {
    const w = await world();
    const { id } = await listed(w);
    const b1 = await w.join('甲士');
    const b2 = await w.join('乙士');
    w.set(b1, { gold: 5000 });
    w.set(b2, { gold: 5000 });
    expect((await b1.call('POST', `/api/auctions/${id}/bid`, { amount: 1000 })).status).toBe(200);
    expect(await gold(b1)).toBe(4000);
    const min = auctionMinBid(1000, 1000, balance);
    expect((await b2.call('POST', `/api/auctions/${id}/bid`, { amount: min - 1 })).json.error.code).toBe('BID_TOO_LOW');
    expect((await b2.call('POST', `/api/auctions/${id}/bid`, { amount: min })).status).toBe(200);
    expect(await gold(b1)).toBe(5000); // 退還
    expect(await gold(b2)).toBe(5000 - min);
    const view = (await b1.call('GET', '/api/auctions')).json.auctions[0];
    expect(view).toMatchObject({ currentBid: min, bidCount: 2, highBidder: false });
  });

  it('自己加價只補差額;不能競標自己的拍賣;金幣不足不能出價', async () => {
    const w = await world();
    const { s, id } = await listed(w);
    expect((await s.call('POST', `/api/auctions/${id}/bid`, { amount: 5000 })).json.error.code).toBe('OWN_AUCTION');
    const b = await w.join('甲士');
    w.set(b, { gold: 3000 });
    await b.call('POST', `/api/auctions/${id}/bid`, { amount: 1000 });
    const min = auctionMinBid(1000, 1000, balance);
    await b.call('POST', `/api/auctions/${id}/bid`, { amount: min });
    expect(await gold(b)).toBe(3000 - min); // 沒有重複扣款
    expect((await b.call('POST', `/api/auctions/${id}/bid`, { amount: 99999 })).json.error.code).toBe('NOT_ENOUGH_GOLD');
    expect(await gold(b)).toBe(3000 - min);
  });

  it('結標:成交價扣手續費給賣家,物品進買家郵箱,都要手動領取', async () => {
    const w = await world();
    const { s, it, id } = await listed(w, 1000);
    const b = await w.join('買家');
    w.set(b, { gold: 5000 });
    await b.call('POST', `/api/auctions/${id}/bid`, { amount: 1200 });
    const sellerGold0 = await gold(s);
    w.clock.t += 24 * 3_600_000 + 1;
    // 任何人操作拍賣行就會觸發結算
    const mailS = (await s.call('GET', '/api/mail')).json;
    expect((await s.call('GET', '/api/auctions/mine')).json.listed[0].status).toBe('sold');
    const mailS2 = (await s.call('GET', '/api/mail')).json;
    const goldMail = mailS2.mails.find((m: any) => m.kind === 'gold');
    expect(mailS.mails.length).toBeLessThanOrEqual(mailS2.mails.length);
    const { sellerGets } = auctionSaleSplit(1200, balance);
    expect(goldMail.gold).toBe(sellerGets);
    expect(await gold(s)).toBe(sellerGold0); // 還沒領
    const claimed = await s.call('POST', '/api/mail/claim', { mailId: goldMail.id });
    expect(claimed.status).toBe(200);
    expect(await gold(s)).toBe(sellerGold0 + sellerGets);
    // 買家領物品
    const mailB = (await b.call('GET', '/api/mail')).json;
    const itemMail = mailB.mails.find((m: any) => m.kind === 'item');
    expect(itemMail.item).toEqual(it);
    expect((await b.call('POST', '/api/mail/claim', { mailId: itemMail.id })).status).toBe(200);
    expect((await b.call('GET', '/api/inventory')).json.bag.find((x: any) => x.item.id === it.id).item).toEqual(it);
    expect(await gold(b)).toBe(5000 - 1200);
    // 重複領取失敗
    expect((await b.call('POST', '/api/mail/claim', { mailId: itemMail.id })).json.error.code).toBe('ALREADY_CLAIMED');
  });

  it('流標:物品退回賣家郵箱', async () => {
    const w = await world();
    const { s, it } = await listed(w);
    w.clock.t += 24 * 3_600_000 + 1;
    const m = (await s.call('GET', '/api/auctions/mine')).json;
    expect(m.listed[0].status).toBe('expired');
    const mail = (await s.call('GET', '/api/mail')).json.mails.find((x: any) => x.kind === 'item');
    expect(mail.item).toEqual(it);
    expect(mail.note).toContain('流標');
  });

  it('直購:立刻成交,多付的不會被收', async () => {
    const w = await world();
    const { s, id } = await listed(w, 1000, 3000);
    const b = await w.join('買家');
    w.set(b, { gold: 10000 });
    const r = await b.call('POST', `/api/auctions/${id}/bid`, { amount: 9999 });
    expect(r.json.bought).toBe(true);
    expect(r.json.price).toBe(3000);
    expect(await gold(b)).toBe(7000);
    expect((await s.call('GET', '/api/auctions/mine')).json.listed[0].status).toBe('sold');
    expect((await b.call('GET', '/api/mail')).json.mails.some((m: any) => m.kind === 'item')).toBe(true);
    // 已經結束
    const c = await w.join('晚到');
    w.set(c, { gold: 10000 });
    expect((await c.call('POST', `/api/auctions/${id}/bid`, { amount: 5000 })).json.error.code).toBe('ENDED');
  });

  it('結標前 5 分鐘內有人出價會延長結標時間,但有上限', async () => {
    const w = await world();
    const { id } = await listed(w);
    const b = await w.join('甲士');
    w.set(b, { gold: 1_000_000 });
    const endsAt0 = (await b.call('GET', '/api/auctions')).json.auctions[0].endsAt;
    w.clock.t = endsAt0 - 60_000;
    let bid = 1000;
    await b.call('POST', `/api/auctions/${id}/bid`, { amount: bid });
    const endsAt1 = (await b.call('GET', '/api/auctions')).json.auctions[0].endsAt;
    expect(endsAt1).toBeGreaterThan(endsAt0);
    for (let i = 0; i < 5; i++) {
      const cur = (await b.call('GET', '/api/auctions')).json.auctions[0];
      w.clock.t = cur.endsAt - 1000;
      bid = auctionMinBid(1000, cur.currentBid, balance);
      await b.call('POST', `/api/auctions/${id}/bid`, { amount: bid });
    }
    const final = (await b.call('GET', '/api/auctions')).json.auctions[0].endsAt;
    const windowMs = balance.auction.antiSnipeMinutes * 60_000;
    expect(final).toBe(endsAt0 + windowMs * balance.auction.antiSnipeMaxExtends);
  });

  it('下架:沒人出價才能,物品退回郵箱,上架費不退;有人出價就不行', async () => {
    const w = await world();
    const { s, it, id } = await listed(w);
    const g0 = await gold(s);
    const r = await s.call('POST', `/api/auctions/${id}/cancel`);
    expect(r.status).toBe(200);
    expect(await gold(s)).toBe(g0);
    expect((await s.call('GET', '/api/mail')).json.mails.find((m: any) => m.kind === 'item').item).toEqual(it);
    const l2 = await listed(w, 1000, null, '賣家二');
    const b = await w.join('甲士');
    w.set(b, { gold: 5000 });
    await b.call('POST', `/api/auctions/${l2.id}/bid`, { amount: 1000 });
    expect((await l2.s.call('POST', `/api/auctions/${l2.id}/cancel`)).json.error.code).toBe('HAS_BIDS');
    // 別人不能下架
    expect((await b.call('POST', `/api/auctions/${l2.id}/cancel`)).status).toBe(404);
  });

  it('同時出價:金幣只能花一次,不會多收、不會讓兩人都成為最高出價者', async () => {
    const w = await world();
    const { id } = await listed(w);
    const b1 = await w.join('甲士');
    const b2 = await w.join('乙士');
    w.set(b1, { gold: 5000 });
    w.set(b2, { gold: 5000 });
    const [x, y] = await Promise.all([b1.call('POST', `/api/auctions/${id}/bid`, { amount: 2000 }), b2.call('POST', `/api/auctions/${id}/bid`, { amount: 2000 })]);
    expect([x.status, y.status].sort()).toEqual([200, 400]);
    const total = (await gold(b1)) + (await gold(b2));
    expect(total).toBe(5000 + 5000 - 2000);
  });

  it('同一個冪等鍵重複出價只扣一次', async () => {
    const w = await world();
    const { id } = await listed(w);
    const b = await w.join('甲士');
    w.set(b, { gold: 5000 });
    const h = { 'idempotency-key': 'bid-1' };
    await b.call('POST', `/api/auctions/${id}/bid`, { amount: 1500 }, h);
    await b.call('POST', `/api/auctions/${id}/bid`, { amount: 1500 }, h);
    expect(await gold(b)).toBe(3500);
  });

  it('篩選與排序', async () => {
    const w = await world();
    const s = await w.join('賣家');
    w.set(s, { gold: 1_000_000 });
    const a = giveItem(w, s, { slot: 'weapon', rarity: 'rare', itemLevel: 20, name: '甲劍' }, 0, 1);
    const b = giveItem(w, s, { slot: 'ring', rarity: 'common', itemLevel: 5, name: '乙戒' }, 0, 2);
    await s.call('POST', '/api/auctions', { itemId: a.id, startPrice: 5000, hours: 24 });
    await s.call('POST', '/api/auctions', { itemId: b.id, startPrice: 100, hours: 12 });
    const v = await w.join('逛街');
    expect((await v.call('GET', '/api/auctions?slot=ring')).json.auctions.map((x: any) => x.item.name)).toEqual(['乙戒']);
    expect((await v.call('GET', '/api/auctions?rarity=rare')).json.auctions.map((x: any) => x.item.name)).toEqual(['甲劍']);
    expect((await v.call('GET', '/api/auctions?minLevel=10')).json.auctions.map((x: any) => x.item.name)).toEqual(['甲劍']);
    expect((await v.call('GET', '/api/auctions?sort=price_desc')).json.auctions.map((x: any) => x.item.name)).toEqual(['甲劍', '乙戒']);
    expect((await v.call('GET', '/api/auctions?sort=ending')).json.auctions.map((x: any) => x.item.name)).toEqual(['乙戒', '甲劍']);
  });

  it('郵箱:背包滿了領不到物品也不會遺失,金幣一次領完', async () => {
    const w = await world();
    const { s, id } = await listed(w);
    w.clock.t += 24 * 3_600_000 + 1;
    await s.call('GET', '/api/auctions/mine');
    const cap = balance.inventory.pages * balance.inventory.cols * balance.inventory.rows;
    const per = cap / balance.inventory.pages;
    const junk = JSON.stringify({ id: 'x', templateId: 'x', name: '雜物', slot: 'boots', rarity: 'common', itemLevel: 1, levelReq: 1, minDamage: 0, maxDamage: 0, armor: 1, block: 0, attrs: {}, crit: 0, prefix: null, suffix: null, sellValue: 1 });
    for (let i = 0; i < cap; i++) {
      w.built.db.prepare("INSERT INTO items (id, character_id, data, location, page, cell, created_at) VALUES (?, ?, ?, 'bag', ?, ?, 0)").run(`j${i}`, s.id, junk, Math.floor(i / per), i % per);
    }
    const mail = (await s.call('GET', '/api/mail')).json.mails.find((m: any) => m.kind === 'item');
    expect((await s.call('POST', '/api/mail/claim', { mailId: mail.id })).json.error.code).toBe('BAG_FULL');
    const all = await s.call('POST', '/api/mail/claim-all');
    expect(all.json.skipped).toBe(1);
    expect((await s.call('GET', '/api/mail')).json.mails.some((m: any) => m.id === mail.id)).toBe(true);
    w.built.db.prepare("DELETE FROM items WHERE id = 'j0'").run();
    expect((await s.call('POST', '/api/mail/claim', { mailId: mail.id })).status).toBe(200);
    expect(id).toBeTruthy();
  });
});

describe('公會', () => {
  it('創立:要等級與金幣,名稱要合法且不重複', async () => {
    const w = await world();
    const a = await w.join('甲士');
    expect((await a.call('POST', '/api/guild/create', { name: '虎賁營' })).json.error.code).toBe('LEVEL_TOO_LOW');
    w.set(a, { level: 10, gold: 100000 });
    expect((await a.call('POST', '/api/guild/create', { name: 'a' })).json.error.code).toBe('BAD_NAME');
    expect((await a.call('POST', '/api/guild/create', { name: '有 空白' })).json.error.code).toBe('BAD_NAME');
    expect((await a.call('POST', '/api/guild/create', { name: '<b>x</b>' })).json.error.code).toBe('BAD_NAME');
    const r = await a.call('POST', '/api/guild/create', { name: '虎賁營' });
    expect(r.status).toBe(200);
    expect(r.json.guild).toMatchObject({ name: '虎賁營', myRole: 'leader', level: 1 });
    expect(await gold(a)).toBe(100000 - balance.guild.createCost);
    expect((await a.call('POST', '/api/guild/create', { name: '另一個' })).json.error.code).toBe('IN_GUILD');
    const b = await w.join('乙士');
    w.set(b, { level: 10, gold: 100000 });
    expect((await b.call('POST', '/api/guild/create', { name: '虎賁營' })).json.error.code).toBe('NAME_TAKEN');
    expect(await gold(b)).toBe(100000);
  });

  async function guildOf(w: World) {
    const a = await w.join('會長');
    w.set(a, { level: 10, gold: 1_000_000 });
    await a.call('POST', '/api/guild/create', { name: '虎賁營' });
    const gid = (await a.call('GET', '/api/guild')).json.guild.id as string;
    return { a, gid };
  }

  it('加入、離開、成員列表與搜尋', async () => {
    const w = await world();
    const { a, gid } = await guildOf(w);
    const b = await w.join('成員');
    const list = (await b.call('GET', '/api/guilds?q=虎')).json;
    expect(list.guilds).toHaveLength(1);
    expect(list.guilds[0]).toMatchObject({ id: gid, name: '虎賁營', members: 1, mine: false });
    expect((await b.call('GET', '/api/guilds?q=沒有')).json.guilds).toHaveLength(0);
    const j = await b.call('POST', '/api/guild/join', { guildId: gid });
    expect(j.json.guild.memberList.map((m: any) => m.name)).toEqual(['會長', '成員']);
    expect((await b.call('POST', '/api/guild/join', { guildId: gid })).json.error.code).toBe('IN_GUILD');
    expect((await b.call('GET', '/api/character')).json.guild).toMatchObject({ name: '虎賁營', role: 'member' });
    // 會長不能直接離開
    expect((await a.call('POST', '/api/guild/leave')).json.error.code).toBe('LEADER_CANT_LEAVE');
    await b.call('POST', '/api/guild/leave');
    expect((await b.call('GET', '/api/guild')).json.guild).toBeNull();
    // 解散
    expect((await a.call('POST', '/api/guild/disband')).status).toBe(200);
    expect((await a.call('GET', '/api/guild')).json.guild).toBeNull();
  });

  it('人數上限:滿了不能再加入', async () => {
    const w = await world();
    const { gid } = await guildOf(w);
    for (let i = 0; i < balance.guild.baseMembers - 1; i++) {
      const p = await w.join(`兵${i}`);
      expect((await p.call('POST', '/api/guild/join', { guildId: gid })).status).toBe(200);
    }
    const late = await w.join('晚到');
    expect((await late.call('POST', '/api/guild/join', { guildId: gid })).json.error.code).toBe('GUILD_FULL');
  });

  it('權限:幹部可以踢成員,不能踢會長與其他幹部;一般成員什麼都不行', async () => {
    const w = await world();
    const { a, gid } = await guildOf(w);
    const o = await w.join('幹部');
    const m = await w.join('成員');
    const m2 = await w.join('成員二');
    for (const p of [o, m, m2]) await p.call('POST', '/api/guild/join', { guildId: gid });
    expect((await o.call('POST', '/api/guild/role', { targetId: m.id, role: 'officer' })).status).toBe(403);
    expect((await a.call('POST', '/api/guild/role', { targetId: o.id, role: 'officer' })).status).toBe(200);
    expect((await m.call('POST', '/api/guild/kick', { targetId: m2.id })).status).toBe(403);
    expect((await o.call('POST', '/api/guild/kick', { targetId: a.id })).status).toBe(403);
    expect((await o.call('POST', '/api/guild/kick', { targetId: m2.id })).status).toBe(200);
    expect((await m2.call('GET', '/api/guild')).json.guild).toBeNull();
    expect((await m.call('POST', '/api/guild/notice', { text: '偷改公告' })).status).toBe(403);
    expect((await o.call('POST', '/api/guild/notice', { text: '明晚集合' })).json.guild.notice).toBe('明晚集合');
  });

  it('轉讓會長', async () => {
    const w = await world();
    const { a, gid } = await guildOf(w);
    const b = await w.join('接班人');
    await b.call('POST', '/api/guild/join', { guildId: gid });
    const r = await a.call('POST', '/api/guild/transfer', { targetId: b.id });
    expect(r.json.guild.myRole).toBe('officer');
    expect((await b.call('GET', '/api/guild')).json.guild.myRole).toBe('leader');
    expect((await a.call('POST', '/api/guild/transfer', { targetId: b.id })).status).toBe(403);
  });

  it('捐獻:扣金幣、累計、提高公會等級與成員的獎勵加成', async () => {
    const w = await world();
    const { a } = await guildOf(w);
    expect((await a.call('POST', '/api/guild/donate', { amount: 10 })).json.error.code).toBe('BAD_AMOUNT');
    const need = Math.round(balance.guild.levelDonation * Math.pow(1, balance.guild.levelExponent));
    const r = await a.call('POST', '/api/guild/donate', { amount: need });
    expect(r.json.guild.donatedTotal).toBe(need);
    expect(r.json.guild.level).toBe(2);
    expect(r.json.guild.bonus.gold).toBeCloseTo(balance.guild.goldBonusPerLevel);
    expect(r.json.guild.myDonated).toBe(need);
    w.set(a, { gold: 50 });
    expect((await a.call('POST', '/api/guild/donate', { amount: 100 })).json.error.code).toBe('NOT_ENOUGH_GOLD');
    expect((await a.call('GET', '/api/character')).json.guild.level).toBe(2);
  });

  it('公會加成會提高出征獲得的金幣與經驗', async () => {
    const w = await world();
    const { a } = await guildOf(w);
    // 先不在公會的對照組(同樣的種子序列無法保證一致,所以直接比 rewardMult)
    const base = w.built.game.rewardMult(a.id);
    await a.call('POST', '/api/guild/donate', { amount: 70000 });
    const after = w.built.game.rewardMult(a.id);
    expect(after.gold).toBeGreaterThan(base.gold);
    expect(after.exp).toBeGreaterThan(base.exp);
    expect(after.gold / base.gold).toBeCloseTo(1 + balance.guild.goldBonusPerLevel * 2, 3);
  });

  it('留言:只存純文字、有長度與頻率限制,只有成員看得到', async () => {
    const w = await world();
    const { a, gid } = await guildOf(w);
    const b = await w.join('路人');
    expect((await b.call('POST', '/api/guild/post', { text: '嗨' })).json.error.code).toBe('NOT_IN_GUILD');
    const r = await a.call('POST', '/api/guild/post', { text: '  <script>alert(1)</script>\n\n 大家好 ' });
    expect(r.json.guild.messages[0].text).toBe('<script>alert(1)</script> 大家好');
    expect(r.json.guild.messages[0].name).toBe('會長');
    expect((await a.call('POST', '/api/guild/post', { text: '太快了' })).json.error.code).toBe('TOO_FAST');
    w.clock.t += 10_000;
    expect((await a.call('POST', '/api/guild/post', { text: 'x'.repeat(500) })).json.guild.messages[0].text).toHaveLength(balance.guild.messageMax);
    expect((await a.call('POST', '/api/guild/post', { text: '   ' })).json.error.code).toBe('EMPTY');
    expect((await b.call('GET', '/api/guild')).json.guild).toBeNull();
    expect(gid).toBeTruthy();
  });
});

describe('成就', () => {
  it('事件推進進度,達成後自動發獎,而且只發一次', async () => {
    const w = await world();
    const p = await w.join('勇者');
    w.set(p, { level: 12, hp: 99999, hp_updated_at: w.clock.t, t_str: 100, t_dex: 100, t_agi: 100, t_con: 100, gold: 100000 });
    w.built.db.prepare("UPDATE items SET data = json_set(data, '$.minDamage', 300, '$.maxDamage', 400) WHERE character_id = ? AND location = 'equip'").run(p.id);
    // 先把今天的簽到結算掉,後面的金幣與玉石只會來自成就
    expect((await auto(p)).some(isDaily)).toBe(true);
    for (let i = 0; i < 12; i++) {
      w.set(p, { hp: 99999, hp_updated_at: w.clock.t, exp_points: 20, exp_points_updated_at: w.clock.t });
      await p.call('POST', '/api/expedition/fight', { enemyId: 'rat' });
    }
    const a = (await p.call('GET', '/api/achievements')).json;
    const win10 = a.achievements.find((x: any) => x.id === 'win_10');
    expect(win10.progress).toBe(10);
    expect(win10.done).toBe(true);
    expect(win10.claimed).toBe(false); // 只看列表不會發獎
    const due = (a.achievements as any[]).filter((x) => x.done && !x.claimed).map((x) => x.id as string);
    expect(due).toContain('win_10');
    expect(a.unclaimed).toBe(due.length);
    const expected = rewardOf(due);
    const jade0 = (await p.call('GET', '/api/character')).json.jade;
    const g0 = await gold(p);
    // 同時送出兩次:每個成就只發一次
    const [x, y] = await Promise.all([p.call('POST', '/api/auto'), p.call('POST', '/api/auto')]);
    expect([x.status, y.status]).toEqual([200, 200]);
    const notices = [...x.json.notices, ...y.json.notices] as string[];
    expect(notices.some(isDaily)).toBe(false);
    expect(notices).toHaveLength(due.length);
    const def = achievements.find((q) => q.id === 'win_10')!;
    expect(notices.filter((n) => n.startsWith(`達成成就「${def.name}」`))).toEqual([`達成成就「${def.name}」:金幣 +${def.reward.gold.toLocaleString()}、玉石 +${def.reward.jade}`]);
    const ch = (await p.call('GET', '/api/character')).json;
    expect(ch.jade).toBe(jade0 + expected.jade);
    expect(ch.gold).toBe(g0 + expected.gold);
    const after = (await p.call('GET', '/api/achievements')).json;
    expect(after.unclaimed).toBe(0);
    expect(after.achievements.find((q: any) => q.id === 'win_10').claimed).toBe(true);
    // 還沒達成的不會發;再結算一次什麼都沒有
    expect(after.achievements.find((q: any) => q.id === 'win_100')).toMatchObject({ done: false, claimed: false });
    expect(await auto(p)).toEqual([]);
    expect(await gold(p)).toBe(ch.gold);
    // 舊的手動領獎路由已經拿掉
    expect((await p.call('POST', '/api/achievements/claim', { id: 'win_10' })).status).toBe(404);
  });

  it('從目前狀態補算的成就(等級)第一次結算就會發', async () => {
    const w = await world();
    const p = await w.join('老手');
    w.set(p, { level: 12 });
    const g0 = await gold(p);
    const me = (await p.call('GET', '/api/character')).json;
    const notices = await auto(p);
    const lv10 = achievements.find((q) => q.id === 'lv_10')!;
    expect(notices.filter(isDaily)).toHaveLength(1);
    expect(notices.some((n) => n.startsWith(`達成成就「${lv10.name}」`))).toBe(true);
    const paid = rewardOf(await paidIds(p));
    expect(await gold(p)).toBe(g0 + dailyReward(me.level, 1, balance).gold + paid.gold);
  });

  it('每個成就的目標與獎勵合理,id 不重複', () => {
    expect(new Set(achievements.map((a) => a.id)).size).toBe(achievements.length);
    for (const a of achievements) {
      expect(a.target).toBeGreaterThan(0);
      expect(a.reward.jade + a.reward.gold).toBeGreaterThan(0);
    }
  });

  it('加入公會、招募部將、簽到都會推進成就', async () => {
    const w = await world();
    const p = await w.join('社交');
    w.set(p, { level: 10, gold: 1_000_000 });
    await p.call('POST', '/api/guild/create', { name: '成就會' });
    expect((await auto(p)).some(isDaily)).toBe(true);
    const m = (await p.call('GET', '/api/mercenaries')).json;
    await p.call('POST', '/api/mercenaries/hire', { candidateId: m.candidates[0].id });
    const a = (await p.call('GET', '/api/achievements')).json.achievements;
    expect(a.find((x: any) => x.id === 'guild_1').done).toBe(true);
    expect(a.find((x: any) => x.id === 'merc_1').done).toBe(true);
    expect(a.find((x: any) => x.id === 'login_7').progress).toBe(1);
  });
});

describe('排行榜', () => {
  it('等級榜:依等級與經驗排序,標出自己的名次', async () => {
    const w = await world();
    const ps: Player[] = [];
    for (let i = 0; i < 5; i++) ps.push(await w.join(`玩家${i}`));
    w.set(ps[0]!, { level: 5 });
    w.set(ps[1]!, { level: 9, exp: 3 });
    w.set(ps[2]!, { level: 9, exp: 7 });
    w.set(ps[3]!, { level: 2 });
    const r = (await ps[0]!.call('GET', '/api/leaderboard/level')).json;
    expect(r.entries.map((e: any) => e.name)).toEqual(['玩家2', '玩家1', '玩家0', '玩家3', '玩家4']);
    expect(r.me).toMatchObject({ rank: 3, name: '玩家0', value: 5, isMe: true });
    expect(r.entries[0]).not.toHaveProperty('username');
    expect(r.boards.length).toBe(6);
    expect(r.boards.map((b: any) => b.key)).not.toContain('guildwar');
  });

  it('其他榜:名聲、勝場、關隘、成就、公會', async () => {
    const w = await world();
    const a = await w.join('甲士');
    const b = await w.join('乙士');
    w.set(a, { fame: 600, wins: 3, level: 10, gold: 100000 });
    w.set(b, { fame: 100, wins: 30 });
    expect((await a.call('GET', '/api/leaderboard/fame')).json.entries[0]).toMatchObject({ name: '甲士', title: '郡中名士', value: 600 });
    expect((await a.call('GET', '/api/leaderboard/wins')).json.entries[0]).toMatchObject({ name: '乙士', value: 30 });
    w.built.db.prepare("INSERT INTO dungeon_progress (character_id, dungeon_id, completions, attempts, best_stage) VALUES (?, 'cao_tomb', 4, 5, 5)").run(b.id);
    expect((await a.call('GET', '/api/leaderboard/dungeons')).json.entries[0]).toMatchObject({ name: '乙士', value: 4 });
    await a.call('POST', '/api/guild/create', { name: '榜上會' });
    await a.call('POST', '/api/guild/donate', { amount: 500 });
    const gb = (await a.call('GET', '/api/leaderboard/guild')).json;
    expect(gb.entries[0]).toMatchObject({ name: '榜上會', value: 500, isMe: true });
    expect((await a.call('GET', '/api/leaderboard/nope')).status).toBe(404);
    expect((await a.call('GET', '/api/leaderboard/guildwar')).status).toBe(404);
    expect((await a.call('GET', '/api/leaderboard/achievements')).status).toBe(200);
  });

  it('必須登入', async () => {
    const w = await world();
    const r = await w.built.app.inject({ method: 'GET', url: '/api/leaderboard/level' });
    expect(r.statusCode).toBe(401);
  });
});

describe('簽到與活動', () => {
  it('簽到是自動的:發金幣,同一天不會再簽,連續簽到加成,第 7 天給玉石', async () => {
    const w = await world();
    const p = await w.join('勤快');
    const cd = balance.daily.cooldownHours * 3_600_000;
    let prevGold = 0;
    let achJade = 0;
    for (let day = 1; day <= 7; day++) {
      const s = (await p.call('GET', '/api/daily')).json;
      expect(s.available).toBe(true);
      const me = (await p.call('GET', '/api/character')).json;
      const paid0 = await paidIds(p);
      const reward = dailyReward(me.level, day, balance);
      expect(s.preview).toEqual(reward);
      const notices = await auto(p);
      expect(notices.filter(isDaily)).toEqual([`每日簽到(連續 ${day} 天):金幣 +${reward.gold.toLocaleString()}${day === 7 ? `、玉石 +${balance.daily.jadeAmount}` : ''}`]);
      expect(reward.gold).toBeGreaterThan(prevGold - 1);
      prevGold = reward.gold;
      expect(reward.jade).toBe(day === 7 ? balance.daily.jadeAmount : 0);
      // 同一次結算裡順手發掉的成就(例如連續簽到的成就)另外算
      const paid1 = await paidIds(p);
      const ach = rewardOf(paid1.filter((id) => !paid0.includes(id)));
      achJade += ach.jade;
      expect(notices).toHaveLength(1 + paid1.length - paid0.length);
      expect(await gold(p)).toBe(me.gold + reward.gold + ach.gold);
      // 同一天再結算:沒有簽到的訊息,也不會多拿
      expect((await p.call('GET', '/api/daily')).json).toMatchObject({ available: false, currentStreak: day });
      const g1 = await gold(p);
      expect(await auto(p)).toEqual([]);
      expect(await gold(p)).toBe(g1);
      w.clock.t += cd + 1;
    }
    expect((await p.call('GET', '/api/character')).json.jade).toBe(balance.daily.jadeAmount + achJade);
    // 舊的手動簽到路由已經拿掉
    expect((await p.call('POST', '/api/daily/claim')).status).toBe(404);
  });

  it('間隔太久,連續天數歸零;同時結算只會簽到一次', async () => {
    const w = await world();
    const p = await w.join('偷懶');
    expect((await auto(p)).filter(isDaily)).toHaveLength(1);
    w.clock.t += balance.daily.cooldownHours * 3_600_000 + 1;
    expect((await auto(p)).find(isDaily)).toContain('連續 2 天');
    w.clock.t += (balance.daily.resetHours + 1) * 3_600_000;
    expect((await auto(p)).find(isDaily)).toContain('連續 1 天');
    expect((await p.call('GET', '/api/daily')).json).toMatchObject({ currentStreak: 1, bestStreak: 2 });
    w.clock.t += balance.daily.cooldownHours * 3_600_000 + 1;
    const me = (await p.call('GET', '/api/character')).json;
    const paid0 = await paidIds(p);
    const [x, y] = await Promise.all([p.call('POST', '/api/auto'), p.call('POST', '/api/auto')]);
    expect([x.status, y.status]).toEqual([200, 200]);
    const daily = ([...x.json.notices, ...y.json.notices] as string[]).filter(isDaily);
    expect(daily).toHaveLength(1);
    expect(daily[0]).toContain('連續 2 天');
    const ach = rewardOf((await paidIds(p)).filter((id) => !paid0.includes(id)));
    expect((await gold(p)) - me.gold).toBe(dailyReward(me.level, 2, balance).gold + ach.gold);
  });

  it('遊戲曆的月份決定活動:正月有新春慶典,獎勵倍率會套用', async () => {
    const w = await world();
    const p = await w.join('節慶');
    const d = (await p.call('GET', '/api/daily')).json;
    expect(d.month).toBe(1);
    expect(d.events.map((e: any) => e.id)).toEqual(['new_year']);
    expect((await p.call('GET', '/api/character')).json.events[0].name).toBe('新春慶典');
    expect(w.built.game.rewardMult(p.id).gold).toBeCloseTo(1.25);
    // 現實 30 × realHoursPerGameDay 小時 = 遊戲 1 個月;進入 2 月沒有活動,3 月有春季演武
    w.clock.t += balance.calendar.realHoursPerGameDay * 30 * 3_600_000;
    expect((await p.call('GET', '/api/daily')).json.events).toEqual([]);
    expect(w.built.game.rewardMult(p.id)).toMatchObject({ gold: 1, exp: 1, drop: 1 });
    w.clock.t += balance.calendar.realHoursPerGameDay * 30 * 3_600_000;
    expect(w.built.game.rewardMult(p.id).exp).toBeCloseTo(1.2);
  });

  it('活動加成會反映在出征獎勵上', async () => {
    const w = await world();
    const p = await w.join('獵人');
    w.set(p, { level: 6, hp: 99999, hp_updated_at: w.clock.t, t_str: 100, t_dex: 100, t_agi: 100, t_con: 100 });
    w.built.db.prepare("UPDATE items SET data = json_set(data, '$.minDamage', 300, '$.maxDamage', 400) WHERE character_id = ? AND location = 'equip'").run(p.id);
    const goldFor = async (): Promise<number> => {
      w.set(p, { hp: 99999, hp_updated_at: w.clock.t, exp_points: 20, exp_points_updated_at: w.clock.t });
      const r = await p.call('POST', '/api/expedition/fight', { enemyId: 'rat' });
      return r.json.battle.rewards.gold;
    };
    // 正月(×1.25)與沒有活動的月份,同一隻怪的金幣期望值不同:各打幾場比平均
    const avg = async (n: number) => {
      let t = 0;
      for (let i = 0; i < n; i++) t += await goldFor();
      return t / n;
    };
    const jan = await avg(30);
    w.clock.t += 30 * 3_600_000; // 2 月
    const feb = await avg(30);
    expect(jan / feb).toBeGreaterThan(1.1);
    expect(jan / feb).toBeLessThan(1.45);
  });
});

describe('玉石商人', () => {
  it('列出商品,玉石不足不能買', async () => {
    const w = await world();
    const p = await w.join('窮人');
    const l = (await p.call('GET', '/api/jade')).json;
    expect(l.skus.map((s: any) => s.id)).toEqual(jadeShop.map((s) => s.id));
    expect((await p.call('POST', '/api/jade/buy', { skuId: 'essence_pack' })).json.error.code).toBe('NOT_ENOUGH_JADE');
    expect((await p.call('POST', '/api/jade/buy', { skuId: 'nope' })).status).toBe(404);
  });

  it('買材料包與藥品:扣玉石、得到東西', async () => {
    const w = await world();
    const p = await w.join('玉客');
    w.set(p, { jade: 20 });
    const r = await p.call('POST', '/api/jade/buy', { skuId: 'essence_pack' });
    expect(r.json.character.jade).toBe(16);
    expect(r.json.character.materials.essence).toBe(5);
    const h = await p.call('POST', '/api/jade/buy', { skuId: 'heal_pack' });
    expect(h.json.character.jade).toBe(13);
    expect((await p.call('GET', '/api/items')).json.items.find((i: any) => i.kind === 'heal_large').count).toBe(5);
  });

  it('擴編名冊:提高部將上限,有上限', async () => {
    const w = await world();
    const p = await w.join('統帥');
    w.set(p, { jade: 100, level: 10 });
    for (let i = 0; i < 4; i++) expect((await p.call('POST', '/api/jade/buy', { skuId: 'roster_slot' })).status).toBe(200);
    expect((await p.call('POST', '/api/jade/buy', { skuId: 'roster_slot' })).json.error.code).toBe('SOLD_OUT');
    expect((await p.call('GET', '/api/mercenaries')).json.maxRoster).toBe(balance.mercenary.maxRoster + 4);
    expect((await p.call('GET', '/api/character')).json.jade).toBe(100 - 60);
  });

  it('改名:檢查格式與重複,扣玉石;失敗不扣', async () => {
    const w = await world();
    const a = await w.join('甲士');
    await w.join('乙士');
    w.set(a, { jade: 30 });
    expect((await a.call('POST', '/api/jade/buy', { skuId: 'rename', name: '乙士' })).json.error.code).toBe('NAME_TAKEN');
    expect((await a.call('POST', '/api/jade/buy', { skuId: 'rename', name: '<x>' })).json.error.code).toBe('BAD_NAME');
    expect((await a.call('POST', '/api/jade/buy', { skuId: 'rename', name: '新' })).json.error.code).toBe('BAD_NAME');
    expect((await a.call('GET', '/api/character')).json.jade).toBe(30);
    const r = await a.call('POST', '/api/jade/buy', { skuId: 'rename', name: '趙子龍' });
    expect(r.json.character.name).toBe('趙子龍');
    expect(r.json.character.jade).toBe(10);
  });
});

describe('部將資質', () => {
  it('候選人有資質,資質越高越貴、能力越強', async () => {
    const w = await world();
    const p = await w.join('伯樂');
    w.set(p, { level: 12, gold: 5_000_000 });
    const grades = new Set<string>();
    for (let i = 0; i < 12; i++) {
      w.built.db.prepare('DELETE FROM recruit_pool').run();
      const m = (await p.call('GET', '/api/mercenaries')).json;
      for (const c of m.candidates) grades.add(c.grade);
      expect(['C', 'B', 'A', 'S']).toContain(m.candidates[0].grade);
      expect(m.candidates[0].gradeName).toBeTruthy();
    }
    expect(grades.size).toBeGreaterThanOrEqual(2);
    const m = (await p.call('GET', '/api/mercenaries')).json;
    const c = m.candidates[0];
    const hired = await p.call('POST', '/api/mercenaries/hire', { candidateId: c.id });
    const r = hired.json.mercenaries.roster[0];
    expect(r.grade).toBe(c.grade);
    expect(hired.json.character.gold).toBe(5_000_000 - c.cost);
  });

  it('資質分布接近設計的 50 / 28 / 16 / 6', async () => {
    const w = await world();
    const p = await w.join('統計');
    w.set(p, { level: 12 });
    const count: Record<string, number> = { C: 0, B: 0, A: 0, S: 0 };
    for (let i = 0; i < 150; i++) {
      w.built.db.prepare('DELETE FROM recruit_pool').run();
      const m = (await p.call('GET', '/api/mercenaries')).json;
      for (const c of m.candidates) count[c.grade]!++;
    }
    const total = Object.values(count).reduce((a, b) => a + b, 0);
    expect(count.C! / total).toBeGreaterThan(0.4);
    expect(count.C! / total).toBeLessThan(0.6);
    expect(count.S! / total).toBeLessThan(0.12);
    expect(count.B! / total).toBeGreaterThan(0.2);
  });
});

describe('多玩家互不干擾', () => {
  it('兩名玩家的背包、金幣、公會、拍賣各自獨立', async () => {
    const w = await world();
    const a = await w.join('甲士');
    const b = await w.join('乙士');
    w.set(a, { gold: 1234 });
    expect(await gold(b)).toBe(balance.start.gold);
    const it = giveItem(w, a);
    expect((await b.call('GET', '/api/inventory')).json.bag.find((x: any) => x.item.id === it.id)).toBeUndefined();
    // 乙不能拍賣甲的物品
    expect((await b.call('POST', '/api/auctions', { itemId: it.id, startPrice: 100, hours: 24 })).status).toBe(404);
    // 乙不能領甲的信
    w.built.db.prepare("INSERT INTO mailbox (id, character_id, kind, gold, item, note, created_at) VALUES ('m1', ?, 'gold', 500, NULL, 'x', 0)").run(a.id);
    expect((await b.call('POST', '/api/mail/claim', { mailId: 'm1' })).status).toBe(404);
    expect((await a.call('POST', '/api/mail/claim', { mailId: 'm1' })).status).toBe(200);
  });
});
