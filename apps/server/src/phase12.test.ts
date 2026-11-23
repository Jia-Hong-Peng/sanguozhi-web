import { afterEach, describe, expect, it } from 'vitest';
import { type BalanceConfig } from '@sgz/core';
import { balance } from '@sgz/data';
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
  set: (p: Player, cols: Record<string, number | string | null>) => void;
}

const open: BuiltApp[] = [];
afterEach(async () => {
  while (open.length) await open.pop()!.close().catch(() => {});
});

const H = 3_600_000;
const hoursMs = (h: number) => (h * H) / balance.gameSpeed + 1000;

async function world(config: BalanceConfig = balance, npc = false): Promise<World> {
  const clock = { t: 1_700_000_000_000 };
  let seed = 9500;
  const built = await buildApp({ dbPath: ':memory:', config, clock: () => clock.t, seedSource: () => ++seed, npc });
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
    p.id = (await p.call('POST', '/api/character', { name, gender: 'male', avatar: n % 12 })).json.id;
    built.db.prepare('UPDATE characters SET level = 14, gold = 1000000 WHERE id = ?').run(p.id);
    return p;
  };
  const set = (p: Player, cols: Record<string, number | string | null>) => {
    const sets = Object.keys(cols).map((k) => `${k} = ?`).join(', ');
    built.db.prepare(`UPDATE characters SET ${sets} WHERE id = ?`).run(...(Object.values(cols) as never[]), p.id);
  };
  return { built, clock, join, set };
}

const status = (p: Player) => p.call('GET', '/api/city');
const nextCity = async (p: Player): Promise<string> => ((await p.call('GET', '/api/world')).json.cities as any[]).find((x) => x.hops === 1 && x.regions.length > 0).id;
const ge400 = (n: number) => expect(n).toBeGreaterThanOrEqual(400);


describe('天下地圖:我在哪、我去過哪、我家在哪', () => {
  it('家鄉預設是出生地;定居要花金幣、有冷卻、同一座城不能重複', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const v0 = (await a.call('GET', '/api/world')).json;
    expect(v0.home.id).toBe(v0.born.id);
    expect(v0.current.id).toBe(v0.home.id);
    ge400((await a.call('POST', '/api/world/home', {})).status); // 已經是家

    await a.call('POST', '/api/world/travel', { cityId: await nextCity(a) });
    w.clock.t += hoursMs(48);
    const g0 = (w.built.db.prepare('SELECT gold, level FROM characters WHERE id = ?').get(a.id) as any);
    const r = await a.call('POST', '/api/world/home', {});
    expect(r.status).toBe(200);
    expect(r.json.world.home.id).toBe(r.json.world.current.id);
    expect(r.json.world.home.id).not.toBe(v0.born.id);
    expect((w.built.db.prepare('SELECT gold FROM characters WHERE id = ?').get(a.id) as any).gold).toBe(g0.gold - balance.city.homeGoldPerLevel * g0.level);
    expect(r.json.world.log[0].kind).toBe('home');
    // 冷卻:再搬回去不行
    await a.call('POST', '/api/world/travel', { cityId: v0.born.id });
    w.clock.t += hoursMs(48 * 0 + 1);
    w.set(a, { travel_to: null, travel_arrives_at: null, city_id: v0.born.id });
    ge400((await a.call('POST', '/api/world/home', {})).status);
    w.clock.t += hoursMs(balance.city.homeCooldownHours);
    expect((await a.call('POST', '/api/world/home', {})).status).toBe(200);
  });

  it('金幣不足不能定居;旅途中不能定居', async () => {
    const w = await world();
    const a = await w.join('甲君');
    await a.call('POST', '/api/world/travel', { cityId: await nextCity(a) });
    ge400((await a.call('POST', '/api/world/home', {})).status); // 旅途中
    w.clock.t += hoursMs(48);
    w.set(a, { gold: 1 });
    ge400((await a.call('POST', '/api/world/home', {})).status);
    expect((w.built.db.prepare('SELECT home_city FROM characters WHERE id = ?').get(a.id) as any).home_city).toBeNull();
  });

  it('行程日誌:出發即記錄,包含起訖、費用、到達時間與是否抵達;旅途中有起點與出發時間', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const dest = await nextCity(a);
    const t0 = w.clock.t;
    await a.call('POST', '/api/world/travel', { cityId: dest });
    const v = (await a.call('GET', '/api/world')).json;
    expect(v.traveling).toMatchObject({ to: dest, departAt: t0 });
    expect(v.traveling.from).toBe(v.born.id);
    expect(v.log).toHaveLength(1);
    expect(v.log[0]).toMatchObject({ kind: 'travel', from: v.born.id, to: dest, arrived: false });
    expect(v.log[0].cost).toBeGreaterThan(0);
    w.clock.t += hoursMs(48);
    const v2 = (await a.call('GET', '/api/world')).json;
    expect(v2.log[0].arrived).toBe(true);
    expect(v2.traveling).toBeNull();
    // 再走一趟:新的在前
    await a.call('POST', '/api/world/travel', { cityId: v.born.id });
    expect(((await a.call('GET', '/api/world')).json.log as any[]).map((x) => x.to)).toEqual([v.born.id, dest]);
  });

  it('天下動態:看得到別人的移動,看不到自己的;城內頁看得到這座城的進出', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const b = await w.join('乙君');
    const dest = await nextCity(b);
    await b.call('POST', '/api/world/travel', { cityId: dest });
    const va = (await a.call('GET', '/api/world')).json;
    expect(va.traffic.map((x: any) => x.who)).toEqual(['乙君']);
    expect(va.traffic[0]).toMatchObject({ to: dest, kind: 'travel' });
    expect(((await b.call('GET', '/api/world')).json.traffic as any[]).length).toBe(0);
    const city = (await a.call('GET', '/api/city')).json;
    expect(city.traffic.map((x: any) => x.who)).toEqual(['乙君']); // 乙從這座城出發
    expect(city.isHome).toBe(true);
  });

  it('在家靜養效果加成', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const lowHp = async () => {
      await a.call('POST', '/api/city/activity', { kind: 'rest', hours: 4 });
      w.clock.t += hoursMs(4);
      w.set(a, { hp: 1, hp_updated_at: w.clock.t });
      return (await a.call('POST', '/api/city/activity/claim', {})).json.reward;
    };
    const home = await lowHp();
    expect(home.home).toBe(25);
    await a.call('POST', '/api/world/travel', { cityId: await nextCity(a) });
    w.clock.t += hoursMs(48);
    const away = await lowHp();
    expect(away.home).toBeUndefined();
    expect(home.heal).toBeGreaterThan(away.heal);
  });
});
