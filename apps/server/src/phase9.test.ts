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

async function world(config: BalanceConfig = balance, npc = false): Promise<World> {
  const clock = { t: 1_700_000_000_000 };
  let seed = 9100;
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

describe('資料庫', () => {
  it('migration 到第 9 版', async () => {
    const w = await world();
    const v = w.built.db.prepare('SELECT version FROM schema_migrations ORDER BY version').all() as Array<{ version: number }>;
    expect(v.at(-1)!.version).toBe(32);
  });
});
