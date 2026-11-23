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
/** 遊戲小時換成測試時鐘要推進的毫秒 */
const hoursMs = (h: number) => (h * H) / balance.gameSpeed + 1000;

async function world(config: BalanceConfig = balance, npc = false): Promise<World> {
  const clock = { t: 1_700_000_000_000 };
  let seed = 9300;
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

describe('城中:同城武將與行程', () => {
  it('同城的真人看得到彼此;旅途中的不在名冊,抵達後出現在目的地', async () => {
    const w = await world();
    const a = await w.join('甲君');
    await w.join('乙君');
    const c = await w.join('丙君');
    let v = (await status(a)).json;
    expect(v.roster.filter((x: any) => !x.npc).map((x: any) => x.name).sort()).toEqual(['丙君', '乙君', '甲君']);
    expect(v.roster.find((x: any) => x.me).name).toBe('甲君');

    const dest = await nextCity(c);
    expect((await c.call('POST', '/api/world/travel', { cityId: dest })).status).toBe(200);
    v = (await status(a)).json;
    expect(v.roster.map((x: any) => x.name)).not.toContain('丙君');
    expect((await status(c)).json.traveling).toBe(true);

    w.clock.t += hoursMs(48);
    v = (await status(a)).json;
    expect(v.roster.map((x: any) => x.name)).not.toContain('丙君');
    const vc = (await status(c)).json;
    expect(vc.city.id).toBe(dest);
    expect(vc.roster.map((x: any) => x.name)).toContain('丙君');
  });

  it('閉關:時間未到不能回報、到了領經驗、不能重複領;別人看得到我在做什麼', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const b = await w.join('乙君');
    const start = await a.call('POST', '/api/city/activity', { kind: 'drill', hours: 2 });
    expect(start.status).toBe(200);
    expect(start.json.city.me.activity.kind).toBe('drill');
    expect((await a.call('POST', '/api/city/activity', { kind: 'rest', hours: 1 })).status).toBeGreaterThanOrEqual(400);
    expect((await a.call('POST', '/api/city/activity/claim', {})).status).toBeGreaterThanOrEqual(400);
    const seen = (await status(b)).json.roster.find((x: any) => x.name === '甲君');
    expect(seen.activity).toBe('drill');
    expect(seen.doing).toContain('閉關');

    w.clock.t += hoursMs(2);
    const before = w.built.db.prepare('SELECT exp, level FROM characters WHERE id = ?').get(a.id) as any;
    const got = await a.call('POST', '/api/city/activity/claim', {}, { 'idempotency-key': 'k1' });
    expect(got.status).toBe(200);
    expect(got.json.reward.exp).toBeGreaterThan(0);
    const after = w.built.db.prepare('SELECT exp, level FROM characters WHERE id = ?').get(a.id) as any;
    expect(after.level > before.level || after.exp > before.exp).toBe(true);
    const again = await a.call('POST', '/api/city/activity/claim', {}, { 'idempotency-key': 'k1' });
    expect(again.json.reward.exp).toBe(got.json.reward.exp);
    expect((await a.call('POST', '/api/city/activity/claim', {})).status).toBeGreaterThanOrEqual(400);
    expect((w.built.db.prepare('SELECT act_kind FROM characters WHERE id = ?').get(a.id) as any).act_kind).toBeNull();
  });

  it('經商賺金幣、靜養回血', async () => {
    const w = await world();
    const a = await w.join('甲君');
    await a.call('POST', '/api/city/activity', { kind: 'trade', hours: 4 });
    w.clock.t += hoursMs(4);
    const g0 = (w.built.db.prepare('SELECT gold FROM characters WHERE id = ?').get(a.id) as any).gold;
    const r = await a.call('POST', '/api/city/activity/claim', {});
    expect(r.json.reward.gold).toBeGreaterThan(0);
    expect((w.built.db.prepare('SELECT gold FROM characters WHERE id = ?').get(a.id) as any).gold).toBe(g0 + r.json.reward.gold);

    await a.call('POST', '/api/city/activity', { kind: 'rest', hours: 4 });
    w.clock.t += hoursMs(4);
    w.set(a, { hp: 10, hp_updated_at: w.clock.t });
    const rest = await a.call('POST', '/api/city/activity/claim', {});
    expect(rest.json.reward.heal).toBeGreaterThan(0);
  });

  it('巡視要仕官在自己的城;完成後加功勳與城防', async () => {
    const w = await world();
    const a = await w.join('甲君');
    expect((await a.call('POST', '/api/city/activity', { kind: 'patrol', hours: 2 })).status).toBeGreaterThanOrEqual(400);
    expect((await a.call('POST', '/api/hall/join', {})).status).toBe(200);
    const city = (await status(a)).json.city.id;
    w.built.db.prepare('UPDATE city_state SET defense = 10 WHERE city_id = ?').run(city);
    expect((await a.call('POST', '/api/city/activity', { kind: 'patrol', hours: 2 })).status).toBe(200);
    w.clock.t += hoursMs(2);
    const before = (w.built.db.prepare('SELECT contribution FROM faction_members WHERE character_id = ?').get(a.id) as any).contribution;
    const r = await a.call('POST', '/api/city/activity/claim', {});
    expect(r.status).toBe(200);
    expect(r.json.reward.contribution).toBeGreaterThan(0);
    expect((w.built.db.prepare('SELECT contribution FROM faction_members WHERE character_id = ?').get(a.id) as any).contribution).toBeGreaterThan(before);
    expect((w.built.db.prepare('SELECT defense FROM city_state WHERE city_id = ?').get(city) as any).defense).toBeGreaterThan(10);
  });

  it('打聽消息:至少 2 小時,完成後取得相鄰城池的情報', async () => {
    const w = await world();
    const a = await w.join('甲君');
    expect((await a.call('POST', '/api/city/activity', { kind: 'gossip', hours: 1 })).status).toBeGreaterThanOrEqual(400);
    expect((await a.call('POST', '/api/city/activity', { kind: 'gossip', hours: 2 })).status).toBe(200);
    w.clock.t += hoursMs(2);
    expect((await a.call('POST', '/api/city/activity/claim', {})).status).toBe(200);
    expect((w.built.db.prepare('SELECT COUNT(*) AS n FROM intel WHERE character_id = ?').get(a.id) as any).n).toBeGreaterThan(0);
  });

  it('出發旅行會取消行程;取消沒有獎勵', async () => {
    const w = await world();
    const a = await w.join('甲君');
    await a.call('POST', '/api/city/activity', { kind: 'drill', hours: 1 });
    const dest = await nextCity(a);
    expect((await a.call('POST', '/api/world/travel', { cityId: dest })).status).toBe(200);
    expect((w.built.db.prepare('SELECT act_kind FROM characters WHERE id = ?').get(a.id) as any).act_kind).toBeNull();
    w.clock.t += hoursMs(48);
    expect((await a.call('POST', '/api/city/activity', { kind: 'rest', hours: 1 })).status).toBe(200);
    const c = await a.call('POST', '/api/city/activity/cancel', {});
    expect(c.status).toBe(200);
    expect(c.json.city.me.activity).toBeNull();
    expect((await a.call('POST', '/api/city/activity/cancel', {})).status).toBeGreaterThanOrEqual(400);
  });

  it('不合法的行程與時間會被擋下', async () => {
    const w = await world();
    const a = await w.join('甲君');
    expect((await a.call('POST', '/api/city/activity', { kind: 'fly', hours: 1 })).status).toBe(404);
    expect((await a.call('POST', '/api/city/activity', { kind: 'drill', hours: 99 })).status).toBeGreaterThanOrEqual(400);
    expect((await a.call('POST', '/api/city/activity', { kind: 'drill' })).status).toBeGreaterThanOrEqual(400);
  });

  it('江湖客會在各城走動:每位 NPC 此刻恰好在一座城,且每隔一陣子換地方', async () => {
    const w = await world(balance, true);
    const a = await w.join('甲君');
    const total = (w.built.db.prepare('SELECT COUNT(*) AS n FROM characters WHERE is_npc = 1').get() as any).n;
    expect(total).toBeGreaterThan(0);
    const ids = ((await a.call('GET', '/api/world')).json.cities as any[]).map((c) => c.id);
    const where = async () => {
      const seen = new Map<string, string>();
      for (const id of ids) {
        w.built.db.prepare('UPDATE characters SET city_id = ? WHERE id = ?').run(id, a.id);
        for (const x of (await status(a)).json.roster) if (x.npc) seen.set(x.name, id);
      }
      return seen;
    };
    const t1 = await where();
    expect(t1.size).toBe(total);
    w.clock.t += hoursMs(7 * 24);
    const t2 = await where();
    expect(t2.size).toBe(total);
    expect([...t1].some(([n, c]) => t2.get(n) !== c)).toBe(true);
  });
});
