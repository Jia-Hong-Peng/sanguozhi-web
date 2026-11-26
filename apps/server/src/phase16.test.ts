import { afterEach, describe, expect, it } from 'vitest';
import { type BalanceConfig } from '@sgz/core';
import { balance } from '@sgz/data';
import { buildApp, type BuiltApp } from './app';
import { openDb } from './db';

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

async function world(config: BalanceConfig = balance): Promise<World> {
  const clock = { t: 1_700_000_000_000 };
  let seed = 9700;
  const built = await buildApp({ dbPath: ':memory:', config, clock: () => clock.t, seedSource: () => ++seed, npc: false });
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

const goCity = (w: World, p: Player, cityId: string) => w.built.db.prepare('UPDATE characters SET city_id = ? WHERE id = ?').run(cityId, p.id);


const row = (w: World, p: Player) => w.built.db.prepare('SELECT exp_points, exp_points_updated_at FROM characters WHERE id = ?').get(p.id) as any;

describe('行動力(三種點數合併)', () => {
  it('角色只有一個行動力池:出征、內政共用,關隘每關花 3 點', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const c = (await a.call('GET', '/api/character')).json;
    expect(c.points.action).toMatchObject({ current: balance.points.action.max, max: balance.points.action.max });
    expect(c.points.dungeon).toBeUndefined();
    expect(c.gov.current).toBe(c.points.action.current);
    // 內政用掉的行動力,出征看得到
    w.set(a, { exp_points: 10, exp_points_updated_at: w.clock.t });
    const d = (await a.call('GET', '/api/dungeons')).json;
    expect(d.points).toEqual({ current: 10, max: balance.points.action.max, cost: balance.points.dungeonStageCost });
    expect((await a.call('GET', '/api/character')).json.gov.current).toBe(10);
  });

  it('行動力不夠一關的成本時不能打關隘', async () => {
    const w = await world();
    const a = await w.join('甲君');
    w.set(a, { level: 10, exp_points: 2, exp_points_updated_at: w.clock.t, hp: 99999, hp_updated_at: w.clock.t });
    const e = await a.call('POST', '/api/dungeons/enter', { dungeonId: 'cao_tomb', mercIds: [], priority: 'weakest' });
    expect(e.status).toBe(200);
    const r = await a.call('POST', '/api/dungeons/fight');
    expect(r.json.error.code).toBe('NO_POINTS');
    expect(row(w, a).exp_points).toBe(2);
  });

  it('遷移 32:舊的關隘與政務點數欄位已經刪掉,行動力欄位還在', () => {
    const db = openDb(':memory:');
    db.prepare("INSERT INTO accounts (id, username, salt, pass_hash, created_at) VALUES ('a1', 'u1', 's', 'h', 0)").run();
    const cols = (db.prepare('PRAGMA table_info(characters)').all() as any[]).map((c) => c.name);
    expect(cols).not.toContain('dungeon_points');
    expect(cols).not.toContain('gov_points');
    expect(cols).toContain('exp_points');
  });
});
