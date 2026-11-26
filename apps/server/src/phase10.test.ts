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
  return { built, clock, join };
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

  it('城內行程、見聞、在野武將已移除:路由不存在,城內頁也不再回傳這些欄位;名冊只有「在做什麼」的文字', async () => {
    const w = await world(balance, true);
    const a = await w.join('甲君');
    expect((await a.call('POST', '/api/city/activity', { kind: 'drill', hours: 1 })).status).toBe(404);
    expect((await a.call('POST', '/api/city/activity/claim', {})).status).toBe(404);
    expect((await a.call('POST', '/api/city/activity/cancel', {})).status).toBe(404);
    const v = (await status(a)).json;
    for (const k of ['activities', 'durations', 'consult', 'encounters', 'officers']) expect(v, k).not.toHaveProperty(k);
    expect(v.me).not.toHaveProperty('activity');
    expect(v.roster.length).toBeGreaterThan(0);
    for (const x of v.roster) {
      expect(x, x.name).not.toHaveProperty('activity');
      expect(x, x.name).not.toHaveProperty('busyUntil');
      expect(x.doing === null || typeof x.doing === 'string', x.name).toBe(true);
    }
    expect(v.roster.find((x: any) => x.me).doing).toBeNull();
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
