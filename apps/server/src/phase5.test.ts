import { afterEach, describe, expect, it } from 'vitest';
import { type BalanceConfig, type Item } from '@sgz/core';
import { balance, dungeons } from '@sgz/data';
import { buildApp, type BuiltApp } from './app';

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
  let seed = 5000;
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

describe('市集已移除', () => {
  it('市集的路由都不存在', async () => {
    const w = await world();
    const a = await w.join('賣家');
    expect((await a.call('GET', '/api/market')).status).toBe(404);
    expect((await a.call('GET', '/api/market/mine')).status).toBe(404);
    expect((await a.call('POST', '/api/market', { kind: 'iron', qty: 1, price: 10 })).status).toBe(404);
    expect((await a.call('POST', '/api/market/1/buy')).status).toBe(404);
  });
});

describe('防洗錢:同一組買賣雙方的成交次數限制', () => {
  it('方向有關:賣家和買家對調不受影響,同方向超過額度才被擋', async () => {
    const cfg = { ...balance, trade: { pairLimit: 1, windowHours: 24 } };
    const w = await world(cfg);
    const a = await w.join('賣家');
    const b = await w.join('買家');
    w.set(a, { gold: 100000 });
    w.set(b, { gold: 100000 });
    const list = async (seller: Player, id: string, cell: number) => {
      const item: Item = { id, templateId: 'wpn_huanshou', name: `刀${id}`, slot: 'weapon', rarity: 'rare', itemLevel: 5, levelReq: 1, minDamage: 9, maxDamage: 12, armor: 0, block: 0, attrs: {}, crit: 0, prefix: null, suffix: null, sellValue: 5 };
      w.built.db.prepare("INSERT INTO items (id, character_id, data, location, page, cell, created_at) VALUES (?, ?, ?, 'bag', 0, ?, 0)").run(item.id, seller.id, JSON.stringify(item), cell);
      const r = await seller.call('POST', '/api/auctions', { itemId: item.id, startPrice: 100, hours: 12 });
      expect(r.status).toBe(200);
    };
    await list(a, 'wa1', 0);
    await list(a, 'wa2', 1);
    await list(b, 'wb1', 0);
    const all = (await b.call('GET', '/api/auctions')).json.auctions as any[];
    const ofA = all.filter((x) => x.item.id === 'wa1' || x.item.id === 'wa2');
    const ofB = all.filter((x) => x.item.id === 'wb1');
    expect(ofA).toHaveLength(2);
    expect(ofB).toHaveLength(1);
    expect((await b.call('POST', `/api/auctions/${ofA[0].id}/bid`, { amount: 100 })).status).toBe(200);
    // 反方向可以
    expect((await a.call('POST', `/api/auctions/${ofB[0].id}/bid`, { amount: 100 })).status).toBe(200);
    // 同方向的第二場被擋
    expect((await b.call('POST', `/api/auctions/${ofA[1].id}/bid`, { amount: 100 })).json.error.code).toBe('TRADE_LIMIT');
  });

  it('拍賣:進行中的最高出價也算額度,不能同時對同一個賣家得標很多場', async () => {
    const cfg = { ...balance, trade: { pairLimit: 2, windowHours: 24 } };
    const w = await world(cfg);
    const a = await w.join('賣家');
    const b = await w.join('買家');
    w.set(a, { gold: 100000 });
    w.set(b, { gold: 100000 });
    for (let i = 0; i < 3; i++) {
      const item: Item = { id: `w${i}`, templateId: 'wpn_huanshou', name: `刀${i}`, slot: 'weapon', rarity: 'rare', itemLevel: 5, levelReq: 1, minDamage: 9, maxDamage: 12, armor: 0, block: 0, attrs: {}, crit: 0, prefix: null, suffix: null, sellValue: 5 };
      w.built.db.prepare("INSERT INTO items (id, character_id, data, location, page, cell, created_at) VALUES (?, ?, ?, 'bag', 0, ?, 0)").run(item.id, a.id, JSON.stringify(item), i);
      await a.call('POST', '/api/auctions', { itemId: item.id, startPrice: 100, hours: 12 });
    }
    const list = (await b.call('GET', '/api/auctions')).json.auctions;
    expect((await b.call('POST', `/api/auctions/${list[0].id}/bid`, { amount: 100 })).status).toBe(200);
    expect((await b.call('POST', `/api/auctions/${list[1].id}/bid`, { amount: 100 })).status).toBe(200);
    expect((await b.call('POST', `/api/auctions/${list[2].id}/bid`, { amount: 100 })).json.error.code).toBe('TRADE_LIMIT');
    // 已經是最高出價者的那場可以繼續加價
    expect((await b.call('POST', `/api/auctions/${list[0].id}/bid`, { amount: 200 })).status).toBe(200);
    // 結標後寫入成交紀錄
    w.clock.t += 13 * 3_600_000;
    await a.call('GET', '/api/auctions');
    const n = (w.built.db.prepare('SELECT COUNT(*) AS n FROM trade_log').get() as { n: number }).n;
    expect(n).toBe(2);
  });
});

describe('關隘難度階級', () => {
  const setChar = (w: World, p: Player, cols: Record<string, number>) => w.set(p, cols);
  const hero = (w: World, p: Player, level: number) => {
    setChar(w, p, { level, gold: 1_000_000, t_str: 200, t_dex: 200, t_agi: 200, t_con: 200, hp: 999999, hp_updated_at: w.clock.t, exp_points: 30, exp_points_updated_at: w.clock.t });
    w.built.db
      .prepare("UPDATE items SET data = json_set(data, '$.minDamage', 4000, '$.maxDamage', 5000, '$.armor', 4000) WHERE character_id = ? AND location = 'equip' AND slot = 'weapon'")
      .run(p.id);
  };
  const clear = async (w: World, p: Player, tier: number) => {
    hero(w, p, 16);
    const r = await p.call('POST', '/api/dungeons/enter', { dungeonId: 'cao_tomb', mercIds: [], priority: 'weakest', tier });
    if (r.status !== 200) return r;
    let last: any = null;
    for (let i = 0; i < 5; i++) {
      hero(w, p, 16);
      last = await p.call('POST', '/api/dungeons/fight');
      expect(last.json.battle.won).toBe(true);
    }
    return last;
  };

  it('一開始只有普通可選,選未解鎖或不存在的難度會被拒絕', async () => {
    const w = await world();
    const p = await w.join('勇者');
    hero(w, p, 16);
    const info = (await p.call('GET', '/api/dungeons')).json.dungeons[0];
    expect(info.tiers.map((t: any) => [t.name, t.unlocked])).toEqual([['普通', true], ['困難', false], ['惡夢', false]]);
    expect((await p.call('POST', '/api/dungeons/enter', { dungeonId: 'cao_tomb', mercIds: [], priority: 'weakest', tier: 1 })).json.error.code).toBe('TIER_LOCKED');
    expect((await p.call('POST', '/api/dungeons/enter', { dungeonId: 'cao_tomb', mercIds: [], priority: 'weakest', tier: 9 })).json.error.code).toBe('BAD_TIER');
    expect((await p.call('POST', '/api/dungeons/enter', { dungeonId: 'cao_tomb', mercIds: [], priority: 'weakest', tier: -1 })).json.error.code).toBe('BAD_TIER');
    expect((await p.call('POST', '/api/dungeons/enter', { dungeonId: 'cao_tomb', mercIds: [], priority: 'weakest' })).status).toBe(200);
  });

  it('通關普通解鎖困難,通關困難解鎖惡夢;獎勵隨難度增加', async () => {
    const w = await world();
    const p = await w.join('勇者');
    const normal = await clear(w, p, 0);
    expect(normal.json.battle.rewards.completed).toBe(true);
    const info = normal.json.dungeons.dungeons[0];
    expect(info.tiers.map((t: any) => t.unlocked)).toEqual([true, true, false]);
    const normalExp = normal.json.battle.rewards.exp;
    const hard = await clear(w, p, 1);
    expect(hard.json.battle.rewards.completed).toBe(true);
    expect(hard.json.battle.title).toContain('困難');
    expect(hard.json.battle.rewards.exp).toBeGreaterThan(normalExp);
    expect(hard.json.battle.rewards.jade).toBe(Math.round(dungeons[0]!.reward.jade * balance.dungeon.tiers[1]!.loot));
    expect(hard.json.dungeons.dungeons[0].tiers.map((t: any) => t.unlocked)).toEqual([true, true, true]);
    const nightmare = await clear(w, p, 2);
    expect(nightmare.json.battle.rewards.completed).toBe(true);
    expect(nightmare.json.battle.rewards.jade).toBeGreaterThan(hard.json.battle.rewards.jade);
  });

  it('進行中的關隘記得難度,重新讀取後還在', async () => {
    const w = await world();
    const p = await w.join('勇者');
    await clear(w, p, 0);
    hero(w, p, 16);
    await p.call('POST', '/api/dungeons/enter', { dungeonId: 'cao_tomb', mercIds: [], priority: 'weakest', tier: 1 });
    const run = (await p.call('GET', '/api/dungeons')).json.run;
    expect(run).toMatchObject({ tier: 1, tierName: '困難' });
  });

  it('難度敵人比較強:同一場戰鬥困難的敵人生命較高', async () => {
    const w = await world();
    const p = await w.join('勇者');
    const normal = await clear(w, p, 0);
    const lastNormal = (await p.call('GET', `/api/battles/${normal.json.battle.id}`)).json;
    const hard = await clear(w, p, 1);
    const lastHard = (await p.call('GET', `/api/battles/${hard.json.battle.id}`)).json;
    expect(lastHard.enemies[0].maxHp).toBeGreaterThan(lastNormal.enemies[0].maxHp);
  });
});

describe('資料庫版本', () => {
  it('migration 到第 5 版,舊資料保留', async () => {
    const w = await world();
    const v = w.built.db.prepare('SELECT version FROM schema_migrations ORDER BY version').all() as Array<{ version: number }>;
    expect(v.map((x) => x.version)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33]);
  });
});

describe('登入與註冊限流', () => {
  it('超過次數回 429,過了視窗才恢復;沒開限流時不受影響', async () => {
    const built = await buildApp({ dbPath: ':memory:', authRateLimit: { loginPerMinute: 3, registerPerHour: 2 } });
    open.push(built);
    const post = (url: string, payload: unknown) => built.app.inject({ method: 'POST', url, payload: payload as never });
    expect((await post('/api/auth/register', { username: 'rate_a', password: 'secret123' })).statusCode).toBe(200);
    expect((await post('/api/auth/register', { username: 'rate_b', password: 'secret123' })).statusCode).toBe(200);
    const blocked = await post('/api/auth/register', { username: 'rate_c', password: 'secret123' });
    expect(blocked.statusCode).toBe(429);
    expect(JSON.parse(blocked.body).error.code).toBe('RATE_LIMITED');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    for (let i = 0; i < 3; i++) expect((await post('/api/auth/login', { username: 'rate_a', password: 'wrong-pass' })).statusCode).toBe(401);
    expect((await post('/api/auth/login', { username: 'rate_a', password: 'secret123' })).statusCode).toBe(429);
    // 其他路由不受影響
    expect((await built.app.inject({ method: 'GET', url: '/api/health' })).statusCode).toBe(200);
  });
});
