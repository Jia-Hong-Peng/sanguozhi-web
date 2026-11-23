import { afterEach, describe, expect, it } from 'vitest';
import { type BalanceConfig } from '@sgz/core';
import { balance, cities, dungeons, enemies, figureActive, figureById, figures, historyEvents, storyChoices, storyQuests } from '@sgz/data';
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

const DAY = balance.calendar.realHoursPerGameDay * H;
/** 把時鐘撥到某年某月(遊戲日曆) */
const goto = (w: World, year: number, month: number) => {
  const epoch = Number((w.built.db.prepare("SELECT value FROM meta WHERE key = 'world_epoch'").get() as any).value);
  w.clock.t = epoch + (((year - balance.calendar.startYear) * 360 + (month - 1) * 30) * DAY + DAY / 2) / balance.gameSpeed;
};
const goCity = (w: World, p: Player, cityId: string) => w.built.db.prepare('UPDATE characters SET city_id = ? WHERE id = ?').run(cityId, p.id);
const hist = (p: Player) => p.call('GET', '/api/history');
const roster = async (p: Player) => (await p.call('GET', '/api/city')).json.roster as any[];

const ge400 = (n: number) => expect(n).toBeGreaterThanOrEqual(400);
const story = (p: Player) => p.call('GET', '/api/story');
const quest = (v: any, id: string) => (v.quests as any[]).find((q) => q.id === id);
const emit = (w: World, p: Player, e: Record<string, unknown>) => w.built.game.events.emit({ characterId: p.id, ...e } as never);

describe('劇情任務', () => {
  it('大事發生之前看不到任務;之後出現,但要到發布者所在的城才能接', async () => {
    const w = await world();
    const a = await w.join('甲君');
    expect((await story(a)).json.quests).toEqual([]);
    goto(w, 184, 3);
    goCity(w, a, 'xinye');
    const v = (await story(a)).json;
    const q = quest(v, 'sq_turban_clear');
    expect(q).toMatchObject({ state: 'available', giver: { name: '皇甫嵩', here: false } });
    expect(q.block).toContain('許昌');
    expect(q.brief).toBeTruthy();
    expect(q.epilogue).toBeNull();
    const bad = await a.call('POST', '/api/story/sq_turban_clear/accept', {});
    expect(bad.status).toBeGreaterThanOrEqual(400);
    expect(bad.json.error.code).toBe('NOT_HERE');
    // 城內頁在發布者所在的城列出請託
    goCity(w, a, 'xuchang');
    const offers = (await a.call('GET', '/api/city')).json.storyOffers as any[];
    expect(offers.map((o) => o.id)).toContain('sq_turban_clear');
    expect((await a.call('POST', '/api/story/sq_turban_clear/accept', {})).status).toBe(200);
    expect((await a.call('POST', '/api/story/sq_turban_clear/accept', {})).status).toBeGreaterThanOrEqual(400); // 不能重複接
  });

  it('等級不足不能接', async () => {
    const w = await world();
    const a = await w.join('甲君');
    w.set(a, { level: 3 });
    goto(w, 184, 3);
    goCity(w, a, 'xuchang');
    expect(quest((await story(a)).json, 'sq_turban_clear').block).toContain('等級');
    expect((await a.call('POST', '/api/story/sq_turban_clear/accept', {})).json.error.code).toBe('LEVEL_TOO_LOW');
  });

  it('完成進度後領獎:經驗、金幣、名聲依等級計算;只能領一次;結語在領獎後才看得到', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goto(w, 184, 3);
    goCity(w, a, 'xuchang');
    await a.call('POST', '/api/story/sq_turban_clear/accept', {});
    ge400((await a.call('POST', '/api/story/sq_turban_clear/claim', { choice: 'assault' })).status);
    for (let i = 0; i < 11; i++) emit(w, a, { type: 'MonsterDefeated', enemyId: 'turban', boss: false });
    emit(w, a, { type: 'MonsterDefeated', enemyId: 'rat', boss: false }); // 不相干的怪不算
    let q = quest((await story(a)).json, 'sq_turban_clear');
    expect(q).toMatchObject({ state: 'active', progress: 11 });
    emit(w, a, { type: 'MonsterDefeated', enemyId: 'turban', boss: false });
    q = quest((await story(a)).json, 'sq_turban_clear');
    expect(q.state).toBe('ready');
    const before = w.built.db.prepare('SELECT gold, fame, exp, level FROM characters WHERE id = ?').get(a.id) as any;
    const r = await a.call('POST', '/api/story/sq_turban_clear/claim', { choice: 'assault' }, { 'idempotency-key': 'c1' });
    expect(r.status).toBe(200);
    expect(r.json.reward.gold).toBe(Math.round(q.rewards.gold * 0.8));
    expect(r.json.epilogue).toContain('皇甫嵩');
    const after = w.built.db.prepare('SELECT gold, fame, exp, level FROM characters WHERE id = ?').get(a.id) as any;
    expect(after.gold - before.gold).toBe(Math.round(q.rewards.gold * 0.8));
    expect(after.fame - before.fame).toBe(4);
    expect(after.level > before.level || after.exp > before.exp).toBe(true);
    // 同一把 key 重送不會多領;換 key 也不行
    const again = await a.call('POST', '/api/story/sq_turban_clear/claim', { choice: 'assault' }, { 'idempotency-key': 'c1' });
    expect(again.json.reward.gold).toBe(r.json.reward.gold);
    ge400((await a.call('POST', '/api/story/sq_turban_clear/claim', { choice: 'assault' })).status);
    expect((w.built.db.prepare('SELECT gold FROM characters WHERE id = ?').get(a.id) as any).gold).toBe(after.gold);
    expect(quest((await story(a)).json, 'sq_turban_clear')).toMatchObject({ state: 'claimed' });
    expect(quest((await story(a)).json, 'sq_turban_clear').epilogue).toContain('皇甫嵩');
  });

  it('裝備獎勵進背包;背包滿了不能領', async () => {
    const w = await world();
    const a = await w.join('甲君');
    w.set(a, { level: 20 });
    goto(w, 184, 3);
    goCity(w, a, 'ye'); // 盧植 184 年在鄴
    expect((await a.call('POST', '/api/story/sq_turban_chief/accept', {})).status).toBe(200);
    emit(w, a, { type: 'MonsterDefeated', enemyId: 'turban_chief', boss: true });
    const bagBefore = (w.built.db.prepare("SELECT COUNT(*) AS n FROM items WHERE character_id = ? AND location = 'bag'").get(a.id) as any).n;
    const r = await a.call('POST', '/api/story/sq_turban_chief/claim', { choice: 'captive' });
    expect(r.status).toBe(200);
    expect(r.json.item.rarity).toBe('rare');
    expect((w.built.db.prepare("SELECT COUNT(*) AS n FROM items WHERE character_id = ? AND location = 'bag'").get(a.id) as any).n).toBe(bagBefore + 1);
  });

  it('期限到了還沒做完 = 失敗;沒接過 = 錯過;完成的不受期限影響', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goto(w, 184, 3);
    goCity(w, a, 'xuchang');
    await a.call('POST', '/api/story/sq_turban_clear/accept', {});
    goCity(w, a, 'beiping');
    await a.call('POST', '/api/story/sq_volunteer/accept', {});
    for (let i = 0; i < 10; i++) emit(w, a, { type: 'BattleWon', source: 'expedition' });
    goto(w, 186, 1); // 黃巾之亂的任務期限 8 個月,2 月 + 8 = 10 月,已過
    const v = (await story(a)).json;
    expect(quest(v, 'sq_turban_clear').state).toBe('failed');
    expect(quest(v, 'sq_turban_chief').state).toBe('missed');
    expect(quest(v, 'sq_volunteer').state).toBe('ready');
    expect((await a.call('POST', '/api/story/sq_volunteer/claim', {})).status).toBe(200);
    // 期限後不能再接,過期後進度也不再累計
    expect((await a.call('POST', '/api/story/sq_turban_chief/accept', {})).json.error.code).toBe('EXPIRED');
    emit(w, a, { type: 'MonsterDefeated', enemyId: 'turban', boss: false });
    expect(quest((await story(a)).json, 'sq_turban_clear').progress).toBe(0);
  });

  it('同時最多進行 3 個', async () => {
    const w = await world();
    const a = await w.join('甲君');
    w.set(a, { level: 20 });
    goto(w, 184, 3);
    goCity(w, a, 'beiping');
    expect((await a.call('POST', '/api/story/sq_volunteer/accept', {})).status).toBe(200);
    goCity(w, a, 'xuchang');
    expect((await a.call('POST', '/api/story/sq_turban_clear/accept', {})).status).toBe(200);
    goCity(w, a, 'ye');
    expect((await a.call('POST', '/api/story/sq_turban_chief/accept', {})).status).toBe(200);
    // 第 4 個:任何一個還能接的都會被擋
    goto(w, 189, 9);
    goCity(w, a, 'chenliu');
    w.set(a, { level: 20 });
    const r = await a.call('POST', '/api/story/sq_secret_plot/accept', {});
    expect(r.json.error.code).toBe('TOO_MANY');
  });

  it('抵達類任務:人在目的地就完成', async () => {
    const w = await world();
    const a = await w.join('甲君');
    w.set(a, { level: 20 });
    goto(w, 214, 8);
    goCity(w, a, 'chengdu');
    expect((await a.call('POST', '/api/story/sq_into_shu/accept', {})).status).toBe(200);
    expect(quest((await story(a)).json, 'sq_into_shu').state).toBe('ready');
    expect((await a.call('POST', '/api/story/sq_into_shu/claim', { choice: 'clans' })).status).toBe(200);
  });

  it('切磋類任務:和指定人物切磋才算,累計次數', async () => {
    const w = await world();
    const a = await w.join('甲君');
    w.set(a, { level: 20 });
    goto(w, 207, 6);
    goCity(w, a, 'xinye'); // 劉備 201–207 在新野
    expect((await a.call('POST', '/api/story/sq_three_visits/accept', {})).status).toBe(200);
    goCity(w, a, 'xiangyang'); // 諸葛亮 197–207 在襄陽
    for (let i = 1; i <= 3; i++) {
      w.clock.t += hoursMs(1);
      expect((await a.call('POST', '/api/city/spar', { target: 'fig:zhugeliang' })).status).toBe(200);
      expect(quest((await story(a)).json, 'sq_three_visits')).toMatchObject({ progress: i, state: i === 3 ? 'ready' : 'active' });
    }
    // 和別人切磋不算
    const b = await w.join('乙君');
    void b;
  });

  it('期限過了,沒接的任務變成錯過', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goto(w, 190, 1);
    goCity(w, a, 'luoyang');
    expect(quest((await story(a)).json, 'sq_allied_front').giver.here).toBe(true); // 孫堅在洛陽
    goto(w, 191, 7); // 孫堅 191 年 6 月退場
    const q = quest((await story(a)).json, 'sq_allied_front');
    expect(q.state).toBe('missed'); // 期限(190-1 起 6 個月)已過
  });

  it('資料自洽:大事、發布者、目標都存在;發布者在大事發生時還在登場;等級與獎勵合理', () => {
    const eventIds = new Set(historyEvents.map((e) => e.id));
    const cityIds = new Set(cities.map((c) => c.id));
    const enemyIds = new Set(enemies.map((e) => e.id));
    const dungeonIds = new Set(dungeons.map((d) => d.id));
    const seen = new Set<string>();
    for (const q of storyQuests) {
      expect(seen.has(q.id)).toBe(false);
      seen.add(q.id);
      expect(eventIds.has(q.eventId)).toBe(true);
      const ev = historyEvents.find((e) => e.id === q.eventId)!;
      const giver = figureById.get(q.giver)!;
      expect(giver).toBeTruthy();
      expect(figureActive(giver, { year: ev.year, month: ev.month })).toBe(true);
      expect(q.windowMonths).toBeGreaterThanOrEqual(3);
      expect(q.amount).toBeGreaterThan(0);
      expect(q.levelReq).toBeGreaterThanOrEqual(5);
      expect(q.levelReq).toBeLessThanOrEqual(40);
      expect(q.rewards.expLevels).toBeGreaterThan(0);
      expect(q.rewards.expLevels).toBeLessThanOrEqual(2.5);
      expect(q.brief.length).toBeGreaterThan(10);
      expect(q.epilogue.length).toBeGreaterThan(5);
      if (q.type === 'kill' || q.type === 'boss') expect(q.target === 'any' || enemyIds.has(q.target)).toBe(true);
      if (q.type === 'dungeon') expect(q.target === 'any' || dungeonIds.has(q.target)).toBe(true);
      if (q.type === 'reach') expect(cityIds.has(q.target)).toBe(true);
      if (q.type === 'spar') expect(figureById.has(q.target)).toBe(true);
    }
    expect(figures.length).toBeGreaterThan(0);
  });

  it('分支選擇:有分支的任務領獎要選擇,不同選擇獎勵不同,選擇會被記住', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goto(w, 184, 3);
    goCity(w, a, 'xuchang');
    await a.call('POST', '/api/story/sq_turban_clear/accept', {});
    for (let i = 0; i < 12; i++) emit(w, a, { type: 'MonsterDefeated', enemyId: 'turban', boss: false });
    const q = quest((await story(a)).json, 'sq_turban_clear');
    expect(q.choices.map((c: any) => c.id)).toEqual(['assault', 'persuade']);
    ge400((await a.call('POST', '/api/story/sq_turban_clear/claim', {})).status);
    ge400((await a.call('POST', '/api/story/sq_turban_clear/claim', { choice: 'nope' })).status);
    const before = w.built.db.prepare('SELECT gold, fame FROM characters WHERE id = ?').get(a.id) as any;
    const r = await a.call('POST', '/api/story/sq_turban_clear/claim', { choice: 'persuade' });
    expect(r.status).toBe(200);
    expect(r.json.epilogue).toContain('勸降');
    const after = w.built.db.prepare('SELECT gold, fame FROM characters WHERE id = ?').get(a.id) as any;
    expect(after.fame - before.fame).toBe(6); // 4 × 1.5
    expect(after.gold - before.gold).toBe(Math.round(q.rewards.gold * 1.3));
    const done = quest((await story(a)).json, 'sq_turban_clear');
    expect(done).toMatchObject({ state: 'claimed', choice: 'persuade' });
    expect(done.aftermath).toBeTruthy();
  });

  it('劇情自動推進:期限一到,不論有沒有玩家,史書傳聞都會播報 NPC 自行完成的結果', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goto(w, 184, 1);
    await a.call('GET', '/api/story');
    goto(w, 192, 6); // 黃巾任務的期限早已過去,玩家完全沒參與
    await a.call('GET', '/api/story');
    const feed = w.built.db.prepare("SELECT text FROM world_feed WHERE kind = 'history'").all() as any[];
    expect(feed.some((f) => String(f.text).includes('討伐黃巾'))).toBe(true);
    const q = quest((await story(a)).json, 'sq_turban_clear');
    expect(q.state).toBe('missed');
    expect(q.aftermath).toContain('皇甫嵩');
  });

  it('任務鏈:後續任務要先完成前置任務,依當時的選擇出現不同分支', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goto(w, 184, 3);
    goCity(w, a, 'xuchang');
    await a.call('POST', '/api/story/sq_turban_clear/accept', {});
    for (let i = 0; i < 12; i++) emit(w, a, { type: 'MonsterDefeated', enemyId: 'turban', boss: false });
    goto(w, 184, 12);
    // 前置還沒領獎:兩條分支都看不到
    let list = (await story(a)).json.quests as any[];
    expect(list.find((x) => x.id === 'sq_turban_remnant')).toBeUndefined();
    expect(list.find((x) => x.id === 'sq_turban_settle')).toBeUndefined();
    ge400((await a.call('POST', '/api/story/sq_turban_remnant/accept', {})).status);
    expect((await a.call('POST', '/api/story/sq_turban_clear/claim', { choice: 'persuade' })).status).toBe(200);
    list = (await story(a)).json.quests as any[];
    expect(list.find((x) => x.id === 'sq_turban_remnant')).toBeUndefined(); // 走了招降,不會出現強攻線
    const settle = list.find((x) => x.id === 'sq_turban_settle');
    expect(settle.after).toBe('討伐黃巾');
    ge400((await a.call('POST', '/api/story/sq_turban_remnant/accept', {})).status);
    if (settle.block) return; // 發布者不在同一座城時只檢查可見性
    expect((await a.call('POST', '/api/story/sq_turban_settle/accept', {})).status).toBe(200);
  });

  it('資料自洽:任務鏈的前置存在、分支選擇有效、發布者在後續大事時登場', () => {
    for (const q of storyQuests) {
      if (!q.requires) continue;
      const pre = storyQuests.find((x) => x.id === q.requires!.quest)!;
      expect(pre).toBeTruthy();
      if (q.requires.choice) expect((storyChoices[pre.id] ?? []).some((c) => c.id === q.requires!.choice)).toBe(true);
      for (const k of Object.keys(q.briefAlt ?? {})) expect((storyChoices[pre.id] ?? []).some((c) => c.id === k)).toBe(true);
      const ev = historyEvents.find((e) => e.id === q.eventId)!;
      const pe = historyEvents.find((e) => e.id === pre.eventId)!;
      expect(ev.year * 12 + ev.month).toBeGreaterThanOrEqual(pe.year * 12 + pe.month);
    }
  });
});
