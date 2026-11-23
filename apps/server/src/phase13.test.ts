import { afterEach, describe, expect, it } from 'vitest';
import { type BalanceConfig } from '@sgz/core';
import { balance, cities, figures, historyEvents } from '@sgz/data';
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
  let seed = 9600;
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

const DAY = balance.calendar.realHoursPerGameDay * H;
/** 把時鐘撥到某年某月(遊戲日曆) */
const goto = (w: World, year: number, month: number) => {
  const epoch = Number((w.built.db.prepare("SELECT value FROM meta WHERE key = 'world_epoch'").get() as any).value);
  w.clock.t = epoch + (((year - balance.calendar.startYear) * 360 + (month - 1) * 30) * DAY + DAY / 2) / balance.gameSpeed;
};
const goCity = (w: World, p: Player, cityId: string) => w.built.db.prepare('UPDATE characters SET city_id = ? WHERE id = ?').run(cityId, p.id);
const hist = (p: Player) => p.call('GET', '/api/history');
const roster = async (p: Player) => (await p.call('GET', '/api/city')).json.roster as any[];

describe('歷史人物與歷史劇情', () => {
  it('日曆依設定推進,歷史大事隨日期出現;下一件大事有倒數但不洩漏內容', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const v0 = (await hist(a)).json;
    expect(v0.date.year).toBe(170);
    expect(v0.events.map((e: any) => e.id)).toEqual(['h170']);
    expect(v0.next.title).toBeUndefined();
    expect(v0.next.inMs).toBeGreaterThan(0);

    goto(w, 184, 3);
    const v = (await hist(a)).json;
    expect(v.date).toMatchObject({ year: 184, month: 3 });
    expect(v.events[0].id).toBe('h184');
    expect(v.events[0].actors.map((x: any) => x.name)).toContain('劉備');
    expect(v.eras.map((e: any) => e.name)).toEqual(['黃巾之亂']);
    expect(v.done).toBeLessThan(v.total);

    goto(w, 300, 1);
    const end = (await hist(a)).json;
    expect(end.next).toBeNull();
    expect(end.done).toBe(end.total);
    expect(end.figures).toEqual([]);
  });

  it('時代加成:隨大事開始、結束', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goto(w, 184, 3);
    const base = w.built.game.rewardMult(a.id).exp;
    expect(base).toBeGreaterThanOrEqual(1.2); // 黃巾之亂 ×1.2(再乘上當月的季節活動)
    goto(w, 186, 1);
    expect(w.built.game.rewardMult(a.id).exp).toBeLessThan(base);
  });

  it('歷史人物依年份登場與退場,出現在他們所在的城,並帶有勢力(公會)', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goCity(w, a, 'chenliu');
    expect((await roster(a)).filter((x) => x.figure)).toEqual([]);

    goto(w, 190, 6);
    const r = (await roster(a)).find((x) => x.name === '曹操');
    expect(r).toBeTruthy();
    expect(r).toMatchObject({ figure: true, guild: '曹魏', courtesy: '孟德', npc: false });
    expect(r.says.length).toBeGreaterThan(0);
    expect(r.doing.length).toBeGreaterThan(0);

    goto(w, 197, 6);
    goCity(w, a, 'xuchang');
    expect((await roster(a)).map((x) => x.name)).toContain('曹操');

    goto(w, 221, 1);
    expect((await roster(a)).map((x) => x.name)).not.toContain('曹操');
  });

  it('同一個人隨年份改變勢力:趙雲先是群雄,後來屬蜀漢', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const guildOf = async (year: number, city: string) => {
      goto(w, year, 6);
      goCity(w, a, city);
      return ((await roster(a)).find((x) => x.name === '趙雲') ?? {}).guild;
    };
    expect(await guildOf(195, 'beiping')).toBe('群雄');
    expect(await guildOf(215, 'chengdu')).toBe('蜀漢');
  });

  it('君主與勢力名隨歷史改變,地圖也用新名字', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const f = async () => ((await hist(a)).json.factions as any[]).reduce((o, x) => ({ ...o, [x.id]: x }), {} as Record<string, any>);
    let fs = await f();
    expect(fs.yu).toMatchObject({ name: '豫潁盟', lord: '豫州刺史' });
    expect(fs.court.lord).toBe('劉宏');
    goto(w, 196, 10);
    fs = await f();
    expect(fs.yu.lord).toBe('曹操');
    expect(fs.court.lord).toBe('劉協');
    goto(w, 230, 1);
    fs = await f();
    expect(fs.yu).toMatchObject({ name: '曹魏', lord: '曹丕' });
    expect(fs.yi.name).toBe('蜀漢');
    expect(fs.jiang.name).toBe('東吳');
    const map = (await a.call('GET', '/api/map')).json;
    expect(map.factions.find((x: any) => x.id === 'yu').name).toBe('曹魏');
  });

  it('和歷史人物切磋:只能找此刻在這座城的人;退場的找不到', async () => {
    const w = await world();
    const a = await w.join('甲君');
    w.set(a, { level: 30 });
    goto(w, 190, 6);
    goCity(w, a, 'chenliu');
    const r = await a.call('POST', '/api/city/spar', { target: 'fig:caocao' });
    expect(r.status).toBe(200);
    expect(r.json.battle.enemy.name).toContain('曹操');
    expect(r.json.battle.enemy.level).toBe(55);
    expect((await a.call('POST', '/api/city/spar', { target: 'fig:liubei' })).status).toBe(404);
    expect((await a.call('POST', '/api/city/spar', { target: 'fig:nobody' })).status).toBe(404);
    goto(w, 230, 1);
    w.clock.t += hoursMs(1);
    expect((await a.call('POST', '/api/city/spar', { target: 'fig:caocao' })).status).toBe(404);
  });

  it('人物詳情:未登場不洩漏去向,登場有現況與參與的大事,退場只留紀錄', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const fig = async (id: string) => (await a.call('GET', `/api/history/figures/${id}`)).json;
    let z = await fig('zhugeliang');
    expect(z).toMatchObject({ status: 'unborn', birth: 181, death: 234, card: null, says: null });
    goto(w, 208, 12);
    z = await fig('zhugeliang');
    expect(z.status).toBe('active');
    expect(z.card.campName).toBe('蜀漢');
    expect(z.events.map((e: any) => e.title)).toContain('三顧茅廬');
    goto(w, 240, 1);
    z = await fig('zhugeliang');
    expect(z).toMatchObject({ status: 'gone', card: null });
    expect(z.events.length).toBeGreaterThan(3);
    expect((await a.call('GET', '/api/history/figures/nobody')).status).toBe(404);
  });

  it('大事發生時在傳聞裡播報一次,不重複', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goto(w, 184, 3);
    await a.call('GET', '/api/character');
    const feed = () => (w.built.db.prepare("SELECT text FROM world_feed WHERE kind = 'history'").all() as any[]).map((x) => x.text as string).filter((t) => !t.startsWith('【劇情】'));
    expect(feed().some((t) => t.includes('黃巾之亂'))).toBe(true);
    const n = feed().length;
    await a.call('GET', '/api/character');
    await a.call('GET', '/api/character');
    expect(feed().length).toBe(n);
    goto(w, 184, 12);
    await a.call('GET', '/api/character');
    expect(feed().length).toBe(n + 1);
  });

  it('資料自洽:人物與事件的參照都存在、等級合理、城池 id 有效、事件依時間排序', () => {
    const cityIds = new Set(cities.map((c) => c.id));
    const ids = new Set(figures.map((f) => f.id));
    expect(ids.size).toBe(figures.length);
    for (const f of figures) {
      expect(f.level).toBeGreaterThanOrEqual(25);
      expect(f.level).toBeLessThanOrEqual(60);
      for (const [, c] of f.where) expect(cityIds.has(c)).toBe(true);
      expect(f.where[0]![0]).toBeLessThanOrEqual(f.debut + 20);
      if (f.exit) expect(f.exit[0]).toBeGreaterThanOrEqual(f.debut);
      expect(f.lines.length).toBeGreaterThan(0);
    }
    const seen = new Set<string>();
    let last = 0;
    for (const e of historyEvents) {
      expect(seen.has(e.id)).toBe(false);
      seen.add(e.id);
      for (const a of e.actors) expect(ids.has(a)).toBe(true);
      expect(e.year * 12 + e.month).toBeGreaterThanOrEqual(last);
      last = e.year * 12 + e.month;
    }
  });
});
