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

const hpOf = (w: World, p: Player) => w.built.db.prepare('SELECT hp, gold, exp_points FROM characters WHERE id = ?').get(p.id) as any;

describe('醫館與客棧', () => {
  it('醫館:花金幣依補的比例計價,補不超過上限,金幣不足不能治', async () => {
    const w = await world();
    const a = await w.join('甲君');
    w.set(a, { hp: 1, hp_updated_at: w.clock.t });
    const v = (await a.call('GET', '/api/city/care')).json;
    expect(v.clinic.map((c: any) => c.pct)).toEqual([0.3, 0.6, 1]);
    expect(v.clinic[0].cost).toBeLessThan(v.clinic[2].cost);
    const before = hpOf(w, a);
    const r = await a.call('POST', '/api/city/care/clinic', { pct: 0.6 });
    expect(r.status).toBe(200);
    const after = hpOf(w, a);
    expect(after.hp).toBeGreaterThan(before.hp);
    expect(before.gold - after.gold).toBe(v.clinic[1].cost);
    expect((await a.call('POST', '/api/city/care/clinic', { pct: 0.77 })).status).toBeGreaterThanOrEqual(400);
    w.set(a, { gold: 0, hp: 1, hp_updated_at: w.clock.t });
    expect((await a.call('POST', '/api/city/care/clinic', { pct: 1 })).status).toBeGreaterThanOrEqual(400);
    // 滿血不收費
    w.set(a, { gold: 1000 });
    await a.call('POST', '/api/city/care/clinic', { pct: 1 }).catch(() => {});
    w.set(a, { gold: 1000, hp: 999999, hp_updated_at: w.clock.t });
    const full = await a.call('POST', '/api/city/care/clinic', { pct: 1 });
    expect(full.status).toBeGreaterThanOrEqual(400);
    expect(hpOf(w, a).gold).toBe(1000);
  });

  it('客棧:回復生命與出征點數,有冷卻;在出生地免費', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goCity(w, a, 'xuchang');
    w.set(a, { hp: 1, hp_updated_at: w.clock.t, exp_points: 0, exp_points_updated_at: w.clock.t });
    const v = (await a.call('GET', '/api/city/care')).json;
    expect(v.inn.free).toBe(false);
    expect(v.inn.cost).toBeGreaterThan(0);
    const before = hpOf(w, a);
    expect((await a.call('POST', '/api/city/care/inn', {})).status).toBe(200);
    const after = hpOf(w, a);
    expect(after.hp).toBeGreaterThan(before.hp);
    expect(after.exp_points).toBe(3);
    expect(before.gold - after.gold).toBe(v.inn.cost);
    // 冷卻中
    w.set(a, { hp: 1, hp_updated_at: w.clock.t });
    expect((await a.call('POST', '/api/city/care/inn', {})).status).toBeGreaterThanOrEqual(400);
    w.clock.t += (balance.care.innCooldownMinutes * 60_000) / balance.gameSpeed + 1000;
    expect((await a.call('POST', '/api/city/care/inn', {})).status).toBe(200);
    // 回到出生地(新野)免費
    goCity(w, a, 'xinye');
    w.set(a, { hp: 1, hp_updated_at: w.clock.t });
    w.clock.t += (balance.care.innCooldownMinutes * 60_000) / balance.gameSpeed + 1000;
    const g0 = hpOf(w, a).gold;
    expect((await a.call('GET', '/api/city/care')).json.inn.free).toBe(true);
    expect((await a.call('POST', '/api/city/care/inn', {})).status).toBe(200);
    expect(hpOf(w, a).gold).toBe(g0);
  });

  it('醫館也能治療關隘中受傷的部將,依補的量計價', async () => {
    const w = await world();
    const a = await w.join('甲君');
    expect((await a.call('GET', '/api/city/care')).json.party).toBeNull();
    expect((await a.call('POST', '/api/city/care/party', { pct: 1 })).status).toBeGreaterThanOrEqual(400);
    w.built.db.prepare("INSERT INTO mercenaries (id, character_id, name, role, level, exp, priority, recruited_at, grade) VALUES ('m1', ?, '丙兵', 'tank', 10, 0, 'weakest', 0, 'B')").run(a.id);
    w.built.db.prepare("INSERT INTO dungeon_runs (character_id, dungeon_id, stage, level, priority, party, started_at, tier) VALUES (?, ?, 0, 10, 'weakest', ?, 0, 0)").run(a.id, 'x', JSON.stringify([{ mercId: 'm1', hp: 1 }]));
    const v = (await a.call('GET', '/api/city/care')).json;
    expect(v.party.members[0]).toMatchObject({ name: '丙兵', hp: 1 });
    const max = v.party.members[0].maxHp;
    expect(v.party.steps[0].cost).toBeLessThan(v.party.steps[2].cost);
    const g0 = hpOf(w, a).gold;
    const r = await a.call('POST', '/api/city/care/party', { pct: 0.6 });
    expect(r.status).toBe(200);
    expect(r.json.party.members[0].hp).toBe(Math.round(max * 0.6));
    expect(g0 - hpOf(w, a).gold).toBe(v.party.steps[1].cost);
    // 已經夠高的檔位不能再選
    expect((await a.call('POST', '/api/city/care/party', { pct: 0.3 })).status).toBeGreaterThanOrEqual(400);
    w.set(a, { gold: 0 });
    expect((await a.call('POST', '/api/city/care/party', { pct: 1 })).status).toBeGreaterThanOrEqual(400);
  });
});
