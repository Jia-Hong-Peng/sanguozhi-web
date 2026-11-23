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


const emit = (w: World, p: Player, e: Record<string, unknown>) => w.built.game.events.emit({ characterId: p.id, ...e } as never);
const contribution = (w: World, p: Player) => (w.built.db.prepare('SELECT contribution FROM faction_members WHERE character_id = ?').get(p.id) as any)?.contribution as number | undefined;
const setContribution = (w: World, p: Player, n: number) => w.built.db.prepare('UPDATE faction_members SET contribution = ? WHERE character_id = ?').run(n, p.id);

describe('戰功與官階特權', () => {
  it('仕官後,出征、擂台、關隘的勝利與首領累積戰功;沒仕官的人不累積', async () => {
    const w = await world();
    const a = await w.join('甲君');
    emit(w, a, { type: 'BattleWon', source: 'expedition' });
    expect(contribution(w, a)).toBeUndefined();
    expect((await a.call('POST', '/api/hall/join', {})).status).toBe(200);
    const c0 = contribution(w, a)!;
    const M = balance.merit;
    emit(w, a, { type: 'BattleWon', source: 'expedition' });
    emit(w, a, { type: 'BattleWon', source: 'arena' });
    emit(w, a, { type: 'BattleWon', source: 'dungeon' });
    emit(w, a, { type: 'MonsterDefeated', enemyId: 'x', boss: true });
    emit(w, a, { type: 'MonsterDefeated', enemyId: 'x', boss: false });
    emit(w, a, { type: 'DungeonCompleted', dungeonId: 'cao_tomb' });
    emit(w, a, { type: 'BattleWon', source: 'war' }); // 參戰有自己的貢獻,不重複計算
    expect(contribution(w, a)! - c0).toBe(M.expeditionWin + M.arenaWin + M.dungeonStageWin + M.bossKill + M.dungeonClear);
  });

  it('官階越高,部將名額越多', async () => {
    const w = await world();
    const a = await w.join('甲君');
    await a.call('POST', '/api/hall/join', {});
    const base = (await a.call('GET', '/api/mercenaries')).json.maxRoster;
    setContribution(w, a, balance.strategy.ranks[4]!.contribution); // 校尉
    expect((await a.call('GET', '/api/mercenaries')).json.maxRoster).toBe(base + 2 * balance.merit.rosterPerTwoRanks);
  });

  it('自己勢力的城:商店與醫館有折扣;別人的城沒有', async () => {
    const w = await world();
    const a = await w.join('甲君');
    expect((await a.call('POST', '/api/hall/join', {})).status).toBe(200);
    const own = (await a.call('GET', '/api/character')).json.city.id as string;
    const priceOf = async () => ((await a.call('GET', '/api/shops/alchemist')).json.consumables[0].price) as number;
    const clinicCost = async () => ((await a.call('GET', '/api/city/care')).json.clinic[2].cost) as number;
    w.set(a, { hp: 1, hp_updated_at: w.clock.t });
    setContribution(w, a, 0);
    const p0 = await priceOf();
    const c0 = await clinicCost();
    setContribution(w, a, balance.strategy.ranks[5]!.contribution); // 將軍:5 階
    const p1 = await priceOf();
    const c1 = await clinicCost();
    expect(p1).toBeLessThan(p0);
    expect(c1).toBeLessThan(c0);
    expect(p1).toBe(Math.round(p0 * (1 - 5 * balance.merit.discountPerRank)));
    expect((await a.call('GET', '/api/city/care')).json.discount).toBeCloseTo(5 * balance.merit.discountPerRank);
    // 搬到別的勢力的城,折扣消失
    w.built.db.prepare("UPDATE city_state SET faction_id = 'wei_x' WHERE city_id = ?").run(own);
    expect((await a.call('GET', '/api/city/care')).json.discount).toBe(0);
    expect(await priceOf()).toBe(p0);
  });
});
