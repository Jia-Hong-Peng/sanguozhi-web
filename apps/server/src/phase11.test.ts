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
  let seed = 9400;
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

describe('同城互動:聊天、結伴、切磋', () => {
  it('聊天:只讀得到自己這座城的話;空白、過長、太快、旅途中都會被擋', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const b = await w.join('乙君');
    const c = await w.join('丙君');
    const dest = await nextCity(c);
    await c.call('POST', '/api/world/travel', { cityId: dest });
    w.clock.t += hoursMs(48);

    expect((await a.call('POST', '/api/city/chat', { text: '  各位好\n\t啊  ' })).status).toBe(200);
    w.clock.t += 5000;
    expect((await b.call('POST', '/api/city/chat', { text: '你好' })).status).toBe(200);
    const va = (await status(a)).json;
    expect(va.chat.map((m: any) => m.text)).toEqual(['各位好 啊', '你好']);
    expect(va.chat[0].me).toBe(true);
    expect((await status(c)).json.chat).toEqual([]);

    ge400((await a.call('POST', '/api/city/chat', { text: '   ' })).status);
    expect((await a.call('POST', '/api/city/chat', { text: '好' })).status).toBe(200);
    ge400((await a.call('POST', '/api/city/chat', { text: '太快' })).status);
    w.clock.t += 5000;
    const long = await a.call('POST', '/api/city/chat', { text: 'x'.repeat(500) });
    expect(long.status).toBe(200);
    expect(long.json.chat.at(-1).text.length).toBe(balance.city.chatMax);
    await a.call('POST', '/api/world/travel', { cityId: dest });
    w.clock.t += 5000;
    ge400((await a.call('POST', '/api/city/chat', { text: '路上' })).status);
  });

  it('聊天室只保留最近的 chatKeep 則', async () => {
    const w = await world();
    const a = await w.join('甲君');
    for (let i = 0; i < balance.city.chatKeep + 5; i++) {
      w.clock.t += 5000;
      await a.call('POST', '/api/city/chat', { text: `第${i}句` });
    }
    expect((w.built.db.prepare('SELECT COUNT(*) AS n FROM city_messages').get() as any).n).toBe(balance.city.chatKeep);
    expect((await status(a)).json.chat.length).toBe(balance.city.chatShow);
  });

  it('結伴:邀請、接受、一人一位伴侶;同城時行程獎勵加成,分開就沒有', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const b = await w.join('乙君');
    const c = await w.join('丙君');
    ge400((await a.call('POST', '/api/city/companion/invite', { targetId: a.id })).status);
    expect((await a.call('POST', '/api/city/companion/invite', { targetId: b.id })).status).toBe(200);
    expect((await status(b)).json.companion.incoming.map((x: any) => x.fromId)).toEqual([a.id]);
    expect((await b.call('POST', '/api/city/companion/respond', { fromId: a.id, accept: true })).status).toBe(200);
    expect((await status(a)).json.companion.partner.name).toBe('乙君');
    ge400((await a.call('POST', '/api/city/companion/invite', { targetId: c.id })).status);
    ge400((await c.call('POST', '/api/city/companion/invite', { targetId: a.id })).status);

    await a.call('POST', '/api/city/activity', { kind: 'trade', hours: 4 });
    await c.call('POST', '/api/city/activity', { kind: 'trade', hours: 4 });
    w.clock.t += hoursMs(4);
    const withP = (await a.call('POST', '/api/city/activity/claim', {})).json.reward;
    const solo = (await c.call('POST', '/api/city/activity/claim', {})).json.reward;
    expect(withP.companion).toBe(20);
    expect(withP.gold).toBeGreaterThan(solo.gold);
    expect(solo.companion).toBeUndefined();

    const dest = await nextCity(b);
    await b.call('POST', '/api/world/travel', { cityId: dest });
    await a.call('POST', '/api/city/activity', { kind: 'trade', hours: 4 });
    w.clock.t += hoursMs(1);
    expect((await status(a)).json.companion.partner.together).toBe(false);
    w.clock.t += hoursMs(3);
    const apart = (await a.call('POST', '/api/city/activity/claim', {})).json.reward;
    expect(apart.companion).toBeUndefined();

    expect((await a.call('POST', '/api/city/companion/dissolve', {})).status).toBe(200);
    expect((await status(b)).json.companion.partner).toBeNull();
    ge400((await a.call('POST', '/api/city/companion/dissolve', {})).status);
  });

  it('結伴:拒絕、互相邀請直接成立、邀請會過期、對方離開同城後不能接受', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const b = await w.join('乙君');
    const c = await w.join('丙君');
    await a.call('POST', '/api/city/companion/invite', { targetId: b.id });
    expect((await b.call('POST', '/api/city/companion/respond', { fromId: a.id, accept: false })).status).toBe(200);
    expect((await b.call('POST', '/api/city/companion/respond', { fromId: a.id, accept: true })).status).toBe(404);

    await a.call('POST', '/api/city/companion/invite', { targetId: b.id });
    await b.call('POST', '/api/city/companion/invite', { targetId: a.id });
    expect((await status(a)).json.companion.partner.name).toBe('乙君');

    const d = await w.join('丁君');
    await d.call('POST', '/api/city/companion/invite', { targetId: c.id });
    w.clock.t += hoursMs(2);
    expect((await status(c)).json.companion.incoming).toEqual([]);
    expect((await c.call('POST', '/api/city/companion/respond', { fromId: d.id, accept: true })).status).toBe(404);

    await d.call('POST', '/api/city/companion/invite', { targetId: c.id });
    await d.call('POST', '/api/world/travel', { cityId: await nextCity(d) });
    ge400((await c.call('POST', '/api/city/companion/respond', { fromId: d.id, accept: true })).status);
  });

  it('切磋(玩家):雙方生命不受損、發起者得經驗、有戰報;冷卻;不在同城不行', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const b = await w.join('乙君');
    w.set(a, { level: 20 });
    const hp = (p: Player) => (w.built.db.prepare('SELECT hp FROM characters WHERE id = ?').get(p.id) as any).hp;
    const hpA = hp(a);
    const hpB = hp(b);
    const r = await a.call('POST', '/api/city/spar', { target: b.id });
    expect(r.status).toBe(200);
    expect(r.json.battle.rewards.exp).toBeGreaterThan(0);
    expect(r.json.battle.enemy.name).toContain('切磋');
    expect(hp(a)).toBe(hpA);
    expect(hp(b)).toBe(hpB);
    expect(w.built.db.prepare('SELECT wins, losses FROM characters WHERE id = ?').get(a.id)).toEqual({ wins: 0, losses: 0 });
    expect((await a.call('GET', `/api/battles/${r.json.battleId}`)).status).toBe(200);
    expect((await status(b)).json.spar.history[0]).toMatchObject({ opponent: '甲君', initiated: false });
    ge400((await a.call('POST', '/api/city/spar', { target: b.id })).status);
    w.clock.t += hoursMs(1);
    expect((await a.call('POST', '/api/city/spar', { target: b.id })).status).toBe(200);
    ge400((await a.call('POST', '/api/city/spar', { target: a.id })).status);
    await b.call('POST', '/api/world/travel', { cityId: await nextCity(b) });
    w.clock.t += hoursMs(1);
    ge400((await a.call('POST', '/api/city/spar', { target: b.id })).status);
  });

  it('切磋每日上限,過了一天恢復', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const b = await w.join('乙君');
    let ok = 0;
    for (let i = 0; i < balance.city.sparDailyMax + 3; i++) {
      w.clock.t += hoursMs(1);
      if ((await a.call('POST', '/api/city/spar', { target: b.id })).status === 200) ok++;
    }
    expect(ok).toBeLessThanOrEqual(balance.city.sparDailyMax);
    expect((await status(a)).json.spar.left).toBe(balance.city.sparDailyMax - ok);
    w.clock.t += hoursMs(30);
    expect((await a.call('POST', '/api/city/spar', { target: b.id })).status).toBe(200);
  });

  it('切磋(江湖客):只能找此刻在這座城的人;說話內容固定', async () => {
    const w = await world(balance, true);
    const a = await w.join('甲君');
    w.set(a, { level: 20 });
    const ids = ((await a.call('GET', '/api/world')).json.cities as any[]).map((c) => c.id);
    for (const id of ids) {
      w.built.db.prepare('UPDATE characters SET city_id = ? WHERE id = ?').run(id, a.id);
      if ((await status(a)).json.roster.some((x: any) => x.npc)) break;
    }
    const v = (await status(a)).json;
    const npc = v.roster.find((x: any) => x.npc);
    expect(npc).toBeTruthy();
    expect(npc.says).toBeTruthy();
    expect((await status(a)).json.roster.find((x: any) => x.name === npc.name).says).toBe(npc.says);
    const r = await a.call('POST', '/api/city/spar', { target: npc.id });
    expect(r.status).toBe(200);
    expect(r.json.battle.enemy.level).toBe(npc.level);
    const away = (w.built.db.prepare('SELECT name FROM characters WHERE is_npc = 1').all() as any[]).map((x) => x.name).find((n) => !v.roster.some((x: any) => x.name === n))!;
    expect((await a.call('POST', '/api/city/spar', { target: `npc:${away}` })).status).toBe(404);
    expect((await a.call('POST', '/api/city/spar', { target: 'npc:不存在的人' })).status).toBe(404);
  });
});
