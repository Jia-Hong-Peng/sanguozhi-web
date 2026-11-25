import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { maxHp, type BalanceConfig, type Item } from '@sgz/core';
import { balance, dungeons } from '@sgz/data';
import { buildApp, type BuiltApp } from './app';

interface Ctx {
  built: BuiltApp;
  clock: { t: number };
  token: string;
  charId: string;
  call: (method: 'GET' | 'POST', url: string, body?: unknown, headers?: Record<string, string>) => Promise<{ status: number; json: any }>;
}

const open: BuiltApp[] = [];
const dirs: string[] = [];
afterEach(async () => {
  while (open.length) await open.pop()!.close().catch(() => {});
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

async function setup(config: BalanceConfig = balance, dbPath = ':memory:', t0 = 1_700_000_000_000, login?: { token: string }): Promise<Ctx> {
  const clock = { t: t0 };
  let seed = 9000;
  const built = await buildApp({ dbPath, config, clock: () => clock.t, seedSource: () => ++seed });
  open.push(built);
  const ctx = { built, clock, token: login?.token ?? '', charId: '' } as Ctx;
  ctx.call = async (method, url, body, headers = {}) => {
    const res = await built.app.inject({ method, url, payload: body as never, headers: { ...(ctx.token ? { authorization: `Bearer ${ctx.token}` } : {}), ...headers } });
    return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : null };
  };
  if (!login) {
    const reg = await ctx.call('POST', '/api/auth/register', { username: 'tester', password: 'secret123' });
    ctx.token = reg.json.token;
    const c = await ctx.call('POST', '/api/character', { name: '趙雲', gender: 'male', avatar: 0 });
    ctx.charId = c.json.id;
  } else {
    ctx.charId = (built.db.prepare('SELECT id FROM characters').get() as { id: string }).id;
  }
  return ctx;
}

function setChar(ctx: Ctx, cols: Record<string, number>) {
  const sets = Object.keys(cols).map((k) => `${k} = ?`).join(', ');
  ctx.built.db.prepare(`UPDATE characters SET ${sets} WHERE id = ?`).run(...Object.values(cols), ctx.charId);
}

/** 一個很強的角色:隊伍戰鬥幾乎一定贏。 */
function hero(ctx: Ctx, level = 12) {
  setChar(ctx, { level, gold: 1_000_000, t_str: 200, t_dex: 200, t_agi: 200, t_con: 200, t_cha: 20, t_int: 20, hp: 99999, hp_updated_at: ctx.clock.t });
  // 一把超強的武器與護甲,讓隊伍戰鬥的測試可以穩定地贏
  ctx.built.db
    .prepare("UPDATE items SET data = json_set(data, '$.minDamage', 400, '$.maxDamage', 500, '$.armor', 400) WHERE character_id = ? AND location = 'equip' AND slot = 'weapon'")
    .run(ctx.charId);
}

const heal = (ctx: Ctx) => setChar(ctx, { hp: 999999, hp_updated_at: ctx.clock.t });

async function hire(ctx: Ctx, role?: string) {
  const m = (await ctx.call('GET', '/api/mercenaries')).json;
  const known = new Set(m.roster.map((x: any) => x.id));
  const cand = m.candidates.find((c: any) => !role || c.role === role);
  const r = await ctx.call('POST', '/api/mercenaries/hire', { candidateId: cand.id });
  expect(r.status).toBe(200);
  return r.json.mercenaries.roster.find((x: any) => !known.has(x.id));
}

function giveItem(ctx: Ctx, over: Partial<Item>, page = 0, cell = 0): Item {
  const item: Item = {
    id: `it-${Math.random().toString(36).slice(2)}`, templateId: 'wpn_huanshou', name: '測試刀', slot: 'weapon', rarity: 'rare', itemLevel: 10, levelReq: 1,
    minDamage: 30, maxDamage: 40, armor: 0, block: 0, attrs: {}, crit: 0, prefix: null, suffix: null, sellValue: 10, ...over,
  };
  ctx.built.db.prepare("INSERT INTO items (id, character_id, data, location, page, cell, created_at) VALUES (?, ?, ?, 'bag', ?, ?, 0)").run(item.id, ctx.charId, JSON.stringify(item), page, cell);
  return item;
}

function fillBag(ctx: Ctx) {
  const cap = balance.inventory.pages * balance.inventory.cols * balance.inventory.rows;
  const per = cap / balance.inventory.pages;
  const junk = JSON.stringify({ id: 'x', templateId: 'x', name: '雜物', slot: 'boots', rarity: 'common', itemLevel: 1, levelReq: 1, minDamage: 0, maxDamage: 0, armor: 1, block: 0, attrs: {}, crit: 0, prefix: null, suffix: null, sellValue: 1 });
  for (let i = 0; i < cap; i++) {
    ctx.built.db.prepare("INSERT INTO items (id, character_id, data, location, page, cell, created_at) VALUES (?, ?, ?, 'bag', ?, ?, 0)").run(`j${i}`, ctx.charId, junk, Math.floor(i / per), i % per);
  }
}

describe('部將', () => {
  it('10 級才能招募', async () => {
    const ctx = await setup();
    const m = (await ctx.call('GET', '/api/mercenaries')).json;
    expect(m.unlocked).toBe(false);
    expect(m.candidates).toEqual([]);
    expect((await ctx.call('POST', '/api/mercenaries/hire', { candidateId: 'x' })).json.error.code).toBe('LOCKED');
  });

  it('候選人有四種職位,招募後進名冊、從候選名單移除,金幣扣除', async () => {
    const ctx = await setup();
    hero(ctx);
    const before = (await ctx.call('GET', '/api/mercenaries')).json;
    expect(new Set(before.candidates.slice(0, 4).map((c: any) => c.role))).toEqual(new Set(['tank', 'dps', 'healer', 'support']));
    const cand = before.candidates[0];
    const gold0 = (await ctx.call('GET', '/api/character')).json.gold;
    const r = await ctx.call('POST', '/api/mercenaries/hire', { candidateId: cand.id });
    expect(r.status).toBe(200);
    expect(r.json.character.gold).toBe(gold0 - cand.cost);
    expect(r.json.mercenaries.roster).toHaveLength(1);
    expect(r.json.mercenaries.roster[0]).toMatchObject({ name: cand.name, role: cand.role, level: cand.level });
    expect(r.json.mercenaries.candidates.find((c: any) => c.id === cand.id)).toBeUndefined();
    // 同一個候選人不能招兩次
    expect((await ctx.call('POST', '/api/mercenaries/hire', { candidateId: cand.id })).status).toBe(404);
  });

  it('金幣不足不能招募,名冊有上限', async () => {
    const ctx = await setup();
    hero(ctx);
    setChar(ctx, { gold: 5 });
    const m = (await ctx.call('GET', '/api/mercenaries')).json;
    expect((await ctx.call('POST', '/api/mercenaries/hire', { candidateId: m.candidates[0].id })).json.error.code).toBe('NOT_ENOUGH_GOLD');
    hero(ctx);
    for (let i = 0; i < balance.mercenary.maxRoster; i++) {
      ctx.built.db.prepare("INSERT INTO mercenaries (id, character_id, name, role, level, exp, priority, recruited_at) VALUES (?, ?, ?, 'dps', 5, 0, 'weakest', ?)").run(`m${i}`, ctx.charId, `兵${i}`, i);
    }
    const m2 = (await ctx.call('GET', '/api/mercenaries')).json;
    expect((await ctx.call('POST', '/api/mercenaries/hire', { candidateId: m2.candidates[0].id })).json.error.code).toBe('ROSTER_FULL');
  });

  it('訓練:花金幣升 1 級,不能超過自己的等級', async () => {
    const ctx = await setup();
    hero(ctx, 12);
    const m = await hire(ctx);
    const r = await ctx.call('POST', '/api/mercenaries/train', { mercId: m.id });
    expect(r.status).toBe(200);
    const after = r.json.mercenaries.roster[0];
    expect(after.level).toBe(m.level + 1);
    setChar(ctx, { level: after.level });
    expect((await ctx.call('POST', '/api/mercenaries/train', { mercId: m.id })).json.error.code).toBe('LEVEL_CAP');
  });

  it('設定攻擊優先順序', async () => {
    const ctx = await setup();
    hero(ctx);
    const m = await hire(ctx);
    const r = await ctx.call('POST', '/api/mercenaries/priority', { mercId: m.id, priority: 'strongest' });
    expect(r.json.roster[0].priority).toBe('strongest');
    expect((await ctx.call('POST', '/api/mercenaries/priority', { mercId: m.id, priority: 'nonsense' })).json.error.code).toBe('BAD_PRIORITY');
  });

  it('裝備:從背包給部將,能力提高,舊裝備換回原來的格子,資料不變', async () => {
    const ctx = await setup();
    hero(ctx);
    const m = await hire(ctx, 'dps');
    const w1 = giveItem(ctx, { minDamage: 30, maxDamage: 40, attrs: { str: 5 } }, 0, 3);
    const r1 = await ctx.call('POST', '/api/mercenaries/equip', { mercId: m.id, itemId: w1.id });
    expect(r1.status).toBe(200);
    const eq = r1.json.roster[0];
    expect(eq.equipped.weapon).toEqual(w1);
    expect(eq.stats.maxDamage).toBe(m.stats.maxDamage + 40);
    expect(eq.stats.attrs.str).toBe(m.stats.attrs.str + 5);
    // 背包裡已經沒有這件
    expect((await ctx.call('GET', '/api/inventory')).json.bag.find((b: any) => b.item.id === w1.id)).toBeUndefined();
    // 換另一把:舊的回到新的原本所在的格子
    const w2 = giveItem(ctx, { minDamage: 50, maxDamage: 60 }, 1, 7);
    const r2 = await ctx.call('POST', '/api/mercenaries/equip', { mercId: m.id, itemId: w2.id });
    expect(r2.json.roster[0].equipped.weapon.id).toBe(w2.id);
    const back = (await ctx.call('GET', '/api/inventory')).json.bag.find((b: any) => b.item.id === w1.id);
    expect(back).toMatchObject({ page: 1, cell: 7 });
    expect(back.item).toEqual(w1);
  });

  it('部將等級不夠不能穿,別人的裝備欄互不干擾', async () => {
    const ctx = await setup();
    hero(ctx);
    const m = await hire(ctx);
    const hi = giveItem(ctx, { levelReq: 50 });
    expect((await ctx.call('POST', '/api/mercenaries/equip', { mercId: m.id, itemId: hi.id })).json.error.code).toBe('LEVEL_TOO_LOW');
    const m2 = await hire(ctx);
    const a = giveItem(ctx, {}, 0, 1);
    await ctx.call('POST', '/api/mercenaries/equip', { mercId: m.id, itemId: a.id });
    const b = giveItem(ctx, {}, 0, 2);
    const r = await ctx.call('POST', '/api/mercenaries/equip', { mercId: m2.id, itemId: b.id });
    const roster = r.json.roster;
    expect(roster.find((x: any) => x.id === m.id).equipped.weapon.id).toBe(a.id);
    expect(roster.find((x: any) => x.id === m2.id).equipped.weapon.id).toBe(b.id);
  });

  it('卸下裝備回背包;背包滿了不能卸;身上有裝備不能解僱', async () => {
    const ctx = await setup();
    hero(ctx);
    const m = await hire(ctx);
    const w = giveItem(ctx, {});
    await ctx.call('POST', '/api/mercenaries/equip', { mercId: m.id, itemId: w.id });
    expect((await ctx.call('POST', '/api/mercenaries/dismiss', { mercId: m.id })).json.error.code).toBe('HAS_EQUIPMENT');
    fillBag(ctx);
    expect((await ctx.call('POST', '/api/mercenaries/unequip', { mercId: m.id, slot: 'weapon' })).json.error.code).toBe('BAG_FULL');
    ctx.built.db.prepare("DELETE FROM items WHERE id = 'j0'").run();
    expect((await ctx.call('POST', '/api/mercenaries/unequip', { mercId: m.id, slot: 'weapon' })).status).toBe(200);
    expect((await ctx.call('GET', '/api/inventory')).json.bag.find((b: any) => b.item.id === w.id).item).toEqual(w);
    const r = await ctx.call('POST', '/api/mercenaries/dismiss', { mercId: m.id });
    expect(r.json.mercenaries.roster).toHaveLength(0);
  });
});

describe('關隘', () => {
  const enter = (ctx: Ctx, dungeonId = 'cao_tomb', mercIds: string[] = [], priority = 'weakest') =>
    ctx.call('POST', '/api/dungeons/enter', { dungeonId, mercIds, priority });

  it('列出關隘、點數與五個關卡;未達等級鎖定', async () => {
    const ctx = await setup();
    const d = (await ctx.call('GET', '/api/dungeons')).json;
    expect(d.points).toEqual({ current: balance.points.action.max, max: balance.points.action.max, cost: balance.points.dungeonStageCost });
    expect(d.dungeons.map((x: any) => x.id)).toEqual(['cao_tomb', 'turban_altar', 'mang_tomb', 'hulao_pass', 'chibi_camp']);
    expect(d.dungeons[0].locked).toBe(true);
    expect(d.dungeons[0].stages).toHaveLength(5);
    expect(d.dungeons[0].stages[4].boss).toBe(true);
    expect((await enter(ctx)).json.error.code).toBe('LOCKED');
  });

  it('進入:帶部將、不能重複、不能超過 4 人、不能帶別人的部將', async () => {
    const ctx = await setup();
    hero(ctx);
    const ms = [await hire(ctx, 'tank'), await hire(ctx, 'dps'), await hire(ctx, 'healer'), await hire(ctx, 'support')];
    ctx.built.db.prepare("INSERT INTO mercenaries (id, character_id, name, role, level, exp, priority, recruited_at) VALUES ('extra', ?, '多餘', 'dps', 5, 0, 'weakest', 99)").run(ctx.charId);
    ms.push({ id: 'extra' } as never);
    expect((await enter(ctx, 'cao_tomb', ms.map((m) => m.id))).json.error.code).toBe('PARTY_FULL');
    expect((await enter(ctx, 'cao_tomb', [ms[0]!.id, ms[0]!.id])).json.error.code).toBe('DUPLICATE');
    expect((await enter(ctx, 'cao_tomb', ['ghost'])).status).toBe(404);
    const ok = await enter(ctx, 'cao_tomb', ms.slice(0, 4).map((m) => m.id));
    expect(ok.status).toBe(200);
    expect(ok.json.dungeons.run).toMatchObject({ dungeonId: 'cao_tomb', stage: 0, totalStages: 5 });
    expect(ok.json.dungeons.run.party).toHaveLength(4);
    expect((await enter(ctx)).json.error.code).toBe('RUN_ACTIVE');
  });

  it('打一關:消耗關隘點數、保存戰報、進到下一關', async () => {
    const ctx = await setup();
    hero(ctx);
    const tank = await hire(ctx, 'tank');
    await enter(ctx, 'cao_tomb', [tank.id]);
    const r = await ctx.call('POST', '/api/dungeons/fight');
    expect(r.status).toBe(200);
    expect(r.json.battle.party).toBe(true);
    expect(r.json.battle.allies).toHaveLength(2);
    expect(r.json.battle.enemies).toHaveLength(2);
    expect(r.json.battle.rounds.length).toBeGreaterThan(0);
    expect(r.json.battle.won).toBe(true);
    // 戰報清單列得出隊伍戰(沒有單一對手,用標題)
    const list = await ctx.call('GET', '/api/battles');
    expect(list.status).toBe(200);
    expect(list.json.battles[0]).toMatchObject({ id: r.json.battle.id, party: true, enemyName: expect.stringContaining('曹操疑塚') });
    expect(r.json.battle.rewards.gold).toBeGreaterThan(0);
    expect(r.json.dungeons.points.current).toBe(balance.points.action.max - balance.points.dungeonStageCost);
    expect(r.json.dungeons.run.stage).toBe(1);
    expect(r.json.character.points.action.current).toBe(balance.points.action.max - balance.points.dungeonStageCost);
    // 戰報可以回看,不會重發獎勵
    const again = await ctx.call('GET', `/api/battles/${r.json.battle.id}`);
    expect(again.json).toEqual(r.json.battle);
  });

  it('關隘點數用完不能再打,隨時間回復', async () => {
    const ctx = await setup();
    hero(ctx);
    await enter(ctx);
    setChar(ctx, { exp_points: 0, exp_points_updated_at: ctx.clock.t });
    const r = await ctx.call('POST', '/api/dungeons/fight');
    expect(r.json.error.code).toBe('NO_POINTS');
    ctx.clock.t += balance.points.action.regenMinutes * balance.points.dungeonStageCost * 60_000 + 1;
    heal(ctx);
    expect((await ctx.call('GET', '/api/dungeons')).json.points.current).toBe(balance.points.dungeonStageCost);
    expect((await ctx.call('POST', '/api/dungeons/fight')).status).toBe(200);
  });

  it('進度在重新整理與重啟後仍在(進行到第幾關、部將生命)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sgz3-'));
    dirs.push(dir);
    const path = join(dir, 'g.sqlite');
    const a = await setup(balance, path);
    hero(a);
    const tank = await hire(a, 'tank');
    await enter(a, 'cao_tomb', [tank.id]);
    await a.call('POST', '/api/dungeons/fight');
    const snap = (await a.call('GET', '/api/dungeons')).json;
    const token = a.token;
    await a.built.close();
    open.splice(open.indexOf(a.built), 1);
    const b = await setup(balance, path, a.clock.t, { token });
    const after = (await b.call('GET', '/api/dungeons')).json;
    expect(after.run).toEqual(snap.run);
    expect(after.run.stage).toBe(1);
    expect(after.points.current).toBe(snap.points.current);
  });

  it('放棄:關隘結束,不會被卡住', async () => {
    const ctx = await setup();
    hero(ctx);
    await enter(ctx);
    expect((await ctx.call('POST', '/api/dungeons/abandon')).json.dungeons.run).toBeNull();
    expect((await ctx.call('POST', '/api/dungeons/abandon')).json.error.code).toBe('NO_RUN');
    expect((await ctx.call('POST', '/api/dungeons/fight')).json.error.code).toBe('NO_RUN');
    expect((await enter(ctx)).status).toBe(200);
  });

  it('生命過低不能打,且不會扣點數', async () => {
    const ctx = await setup();
    hero(ctx);
    await enter(ctx);
    setChar(ctx, { hp: 1, hp_updated_at: ctx.clock.t });
    const r = await ctx.call('POST', '/api/dungeons/fight');
    expect(r.json.error.code).toBe('HP_TOO_LOW');
    expect((await ctx.call('GET', '/api/dungeons')).json.points.current).toBe(balance.points.action.max);
  });

  it('戰敗:關隘結束、記一次失敗、玩家生命至少 1,沒有關卡獎勵', async () => {
    const ctx = await setup();
    setChar(ctx, { level: 10, hp: maxHp(10, 10, balance), hp_updated_at: ctx.clock.t });
    await enter(ctx, 'cao_tomb', []);
    // 一個沒有訓練的 10 級玩家單挑,幾乎一定會輸;若碰巧贏了就一路打到輸為止
    let last: any = null;
    for (let i = 0; i < 5; i++) {
      setChar(ctx, { hp: maxHp(10, 10, balance), hp_updated_at: ctx.clock.t, exp_points: 30, exp_points_updated_at: ctx.clock.t });
      last = await ctx.call('POST', '/api/dungeons/fight');
      if (!last.json.battle.won) break;
    }
    expect(last.json.battle.won).toBe(false);
    expect(last.json.battle.rewards).toMatchObject({ exp: 0, gold: 0 });
    expect(last.json.character.hp).toBeGreaterThanOrEqual(1);
    expect(last.json.dungeons.run).toBeNull();
    const d = last.json.dungeons.dungeons[0];
    expect(d.attempts).toBe(1);
    expect(d.completions).toBe(0);
  });

  it('通關:五關打完拿到通關獎勵(材料、保證裝備、玉石),首次通關額外獎勵只有一次', async () => {
    const ctx = await setup();
    hero(ctx, 14);
    const tank = await hire(ctx, 'tank');
    const healer = await hire(ctx, 'healer');
    const gold0 = (await ctx.call('GET', '/api/character')).json.gold;
    const clear = async () => {
      heal(ctx);
      setChar(ctx, { exp_points: 30, exp_points_updated_at: ctx.clock.t });
      expect((await enter(ctx, 'cao_tomb', [tank.id, healer.id])).status).toBe(200);
      let last: any = null;
      for (let i = 0; i < 5; i++) {
        heal(ctx);
        last = await ctx.call('POST', '/api/dungeons/fight');
        expect(last.status).toBe(200);
        expect(last.json.battle.won).toBe(true);
      }
      return last.json;
    };
    const first = await clear();
    const rw = first.battle.rewards;
    expect(rw.completed).toBe(true);
    expect(rw.firstClear).toEqual(dungeons[0]!.firstClear);
    expect(rw.jade).toBe(dungeons[0]!.reward.jade + dungeons[0]!.firstClear.jade);
    expect(rw.materials).toEqual(dungeons[0]!.reward.materials);
    expect(rw.item).toBeTruthy();
    expect(['rare', 'epic', 'legendary']).toContain(rw.item.rarity);
    expect(first.dungeons.run).toBeNull();
    expect(first.dungeons.dungeons[0].completions).toBe(1);
    const ch = first.character;
    expect(ch.gold).toBeGreaterThan(gold0);
    expect(ch.materials.iron).toBeGreaterThanOrEqual(dungeons[0]!.reward.materials.iron!);
    expect((await ctx.call('GET', '/api/inventory')).json.bag.find((b: any) => b.item.id === rw.item.id)).toBeTruthy();
    const second = await clear();
    expect(second.battle.rewards.firstClear).toBeNull();
    expect(second.battle.rewards.jade).toBe(dungeons[0]!.reward.jade);
    expect(second.dungeons.dungeons[0].completions).toBe(2);
  });

  it('首領戰:最後一關是首領,戰報標明關卡與敵人', async () => {
    const ctx = await setup();
    hero(ctx, 14);
    const tank = await hire(ctx, 'tank');
    await enter(ctx, 'cao_tomb', [tank.id]);
    let boss: any = null;
    for (let i = 0; i < 5; i++) {
      heal(ctx);
      boss = await ctx.call('POST', '/api/dungeons/fight');
    }
    expect(boss.json.battle.title).toContain('塚主');
    expect(boss.json.battle.title).toContain('第 5 關');
    expect(boss.json.battle.enemies.map((e: any) => e.name)).toContain('塚主');
  });

  it('背包滿了不能打最後一關,而且不會扣點數', async () => {
    const ctx = await setup();
    hero(ctx, 14);
    await enter(ctx);
    for (let i = 0; i < 4; i++) {
      heal(ctx);
      await ctx.call('POST', '/api/dungeons/fight');
    }
    fillBag(ctx);
    heal(ctx);
    const pts = (await ctx.call('GET', '/api/dungeons')).json.points.current;
    expect((await ctx.call('POST', '/api/dungeons/fight')).json.error.code).toBe('BAG_FULL');
    expect((await ctx.call('GET', '/api/dungeons')).json.points.current).toBe(pts);
    expect((await ctx.call('GET', '/api/dungeons')).json.run.stage).toBe(4);
  });

  it('部將分得經驗、倒下的部將被救起、同一個冪等鍵只打一次', async () => {
    const ctx = await setup();
    hero(ctx, 14);
    const dps = await hire(ctx, 'dps');
    await enter(ctx, 'cao_tomb', [dps.id]);
    heal(ctx);
    const h = { 'idempotency-key': 'dungeon-fight-1' };
    const a = await ctx.call('POST', '/api/dungeons/fight', undefined, h);
    const b = await ctx.call('POST', '/api/dungeons/fight', undefined, h);
    expect(b.json.battle.id).toBe(a.json.battle.id);
    expect((await ctx.call('GET', '/api/dungeons')).json.points.current).toBe(balance.points.action.max - balance.points.dungeonStageCost);
    const roster = (await ctx.call('GET', '/api/mercenaries')).json.roster[0];
    expect(roster.exp).toBeGreaterThan(0);
    const run = (await ctx.call('GET', '/api/dungeons')).json.run;
    expect(run.party[0].hp).toBeGreaterThan(0);
  });

  it('關隘任務:通關後推進並可以領獎', async () => {
    const ctx = await setup();
    hero(ctx, 14);
    await ctx.call('POST', '/api/quests/q_cao_tomb/accept');
    await ctx.call('POST', '/api/quests/q_tomb_lord/accept');
    await enter(ctx);
    for (let i = 0; i < 5; i++) {
      heal(ctx);
      await ctx.call('POST', '/api/dungeons/fight');
    }
    const qs = (await ctx.call('GET', '/api/quests')).json.quests;
    expect(qs.find((q: any) => q.id === 'q_cao_tomb').state).toBe('ready');
    expect(qs.find((q: any) => q.id === 'q_tomb_lord').state).toBe('ready');
    expect((await ctx.call('POST', '/api/quests/q_cao_tomb/claim')).status).toBe(200);
  });

  it('旅行中不能進關隘', async () => {
    const ctx = await setup();
    hero(ctx);
    await ctx.call('POST', '/api/world/travel', { cityId: 'xiangyang' });
    expect((await enter(ctx)).json.error.code).toBe('TRAVELING');
  });
});

describe('鍛造', () => {
  it('拆解:裝備消失、得到材料,只能拆背包裡的', async () => {
    const ctx = await setup();
    const a = giveItem(ctx, { rarity: 'rare', itemLevel: 20 }, 0, 0);
    const b = giveItem(ctx, { slot: 'ring', rarity: 'uncommon', itemLevel: 12 }, 0, 1);
    const prev = await ctx.call('POST', '/api/forge/preview', { itemIds: [a.id, b.id] });
    const r = await ctx.call('POST', '/api/forge/dismantle', { itemIds: [a.id, b.id] });
    expect(r.status).toBe(200);
    expect(r.json.gained).toEqual(prev.json.gained);
    expect(r.json.gained.iron).toBeGreaterThan(0);
    expect(r.json.gained.jade).toBeGreaterThan(0);
    expect(r.json.gained.essence).toBeGreaterThanOrEqual(1);
    expect(r.json.character.materials).toEqual(r.json.gained);
    const inv = (await ctx.call('GET', '/api/inventory')).json;
    expect(inv.bag.find((x: any) => x.item.id === a.id)).toBeUndefined();
    // 穿在身上的不能拆
    const worn = (await ctx.call('GET', '/api/character')).json.equipped.weapon;
    expect((await ctx.call('POST', '/api/forge/dismantle', { itemIds: [worn.id] })).status).toBe(404);
    expect((await ctx.call('GET', '/api/inventory')).json.equipped.weapon.id).toBe(worn.id);
  });

  it('同一件裝備同時拆兩次,材料只會得到一次', async () => {
    const ctx = await setup();
    const a = giveItem(ctx, { rarity: 'epic', itemLevel: 20 });
    const [x, y] = await Promise.all([ctx.call('POST', '/api/forge/dismantle', { itemIds: [a.id] }), ctx.call('POST', '/api/forge/dismantle', { itemIds: [a.id] })]);
    expect([x.status, y.status].sort()).toEqual([200, 404]);
    const mats = (await ctx.call('GET', '/api/forge')).json.materials;
    const once = (x.status === 200 ? x : y).json.gained;
    expect(mats).toEqual(once);
  });

  it('同一個冪等鍵重複拆解只算一次', async () => {
    const ctx = await setup();
    const a = giveItem(ctx, { rarity: 'rare', itemLevel: 20 });
    const h = { 'idempotency-key': 'dis-1' };
    const r1 = await ctx.call('POST', '/api/forge/dismantle', { itemIds: [a.id] }, h);
    const r2 = await ctx.call('POST', '/api/forge/dismantle', { itemIds: [a.id] }, h);
    expect(r2.json.gained).toEqual(r1.json.gained);
    expect((await ctx.call('GET', '/api/forge')).json.materials).toEqual(r1.json.gained);
  });

  it('配方列表:有可用狀態與成本,等級不夠的鎖住', async () => {
    const ctx = await setup();
    const f = (await ctx.call('GET', '/api/forge')).json;
    expect(f.recipes).toHaveLength(30);
    expect(f.recipes.find((r: any) => r.id === 'normal_weapon')).toMatchObject({ locked: false, affordable: false });
    expect(f.recipes.find((r: any) => r.id === 'master_weapon').locked).toBe(true);
    expect(f.recipes.find((r: any) => r.id === 'uni_yitian').unique).toBe(true);
  });

  it('鍛造:扣材料與金幣,產生的裝備進背包且數值固定', async () => {
    const ctx = await setup();
    setChar(ctx, { level: 10, gold: 100000 });
    ctx.built.db.prepare("INSERT INTO materials (character_id, kind, count) VALUES (?, 'iron', 100), (?, 'leather', 100)").run(ctx.charId, ctx.charId);
    const f = (await ctx.call('GET', '/api/forge')).json;
    const cost = f.recipes.find((r: any) => r.id === 'normal_chest').cost;
    const r = await ctx.call('POST', '/api/forge/craft', { recipeId: 'normal_chest' });
    expect(r.status).toBe(200);
    expect(r.json.item.slot).toBe('chest');
    expect(r.json.item.itemLevel).toBe(10);
    expect(r.json.character.gold).toBe(100000 - cost.gold);
    expect(r.json.character.materials.iron).toBe(100 - cost.iron);
    expect(r.json.character.materials.leather).toBe(100 - cost.leather);
    const bag = (await ctx.call('GET', '/api/inventory')).json.bag.find((b: any) => b.item.id === r.json.item.id);
    expect(bag.item).toEqual(r.json.item);
  });

  it('材料不夠:整筆回滾,金幣也不會被扣', async () => {
    const ctx = await setup();
    setChar(ctx, { level: 10, gold: 100000 });
    ctx.built.db.prepare("INSERT INTO materials (character_id, kind, count) VALUES (?, 'iron', 1)").run(ctx.charId);
    const r = await ctx.call('POST', '/api/forge/craft', { recipeId: 'normal_chest' });
    expect(r.json.error.code).toBe('NOT_ENOUGH_MATERIALS');
    const ch = (await ctx.call('GET', '/api/character')).json;
    expect(ch.gold).toBe(100000);
    expect(ch.materials.iron).toBe(1);
  });

  it('金幣不夠不能鍛造,背包滿不能鍛造,等級不夠不能鍛造', async () => {
    const ctx = await setup();
    setChar(ctx, { level: 10, gold: 1 });
    ctx.built.db.prepare("INSERT INTO materials (character_id, kind, count) VALUES (?, 'iron', 500), (?, 'leather', 500), (?, 'essence', 500)").run(ctx.charId, ctx.charId, ctx.charId);
    expect((await ctx.call('POST', '/api/forge/craft', { recipeId: 'normal_weapon' })).json.error.code).toBe('NOT_ENOUGH_GOLD');
    setChar(ctx, { gold: 100000 });
    expect((await ctx.call('POST', '/api/forge/craft', { recipeId: 'master_weapon' })).json.error.code).toBe('LEVEL_TOO_LOW');
    fillBag(ctx);
    expect((await ctx.call('POST', '/api/forge/craft', { recipeId: 'normal_weapon' })).json.error.code).toBe('BAG_FULL');
    expect((await ctx.call('GET', '/api/character')).json.materials.iron).toBe(500);
  });

  it('神兵譜:鍛造出指定的神器,品質一定是神器', async () => {
    const ctx = await setup();
    setChar(ctx, { level: 30, gold: 1_000_000 });
    ctx.built.db.prepare("INSERT INTO materials (character_id, kind, count) VALUES (?, 'iron', 9999), (?, 'essence', 9999)").run(ctx.charId, ctx.charId);
    const r = await ctx.call('POST', '/api/forge/craft', { recipeId: 'uni_yitian' });
    expect(r.status).toBe(200);
    expect(r.json.item.name).toContain('倚天劍');
    expect(r.json.item.templateId).toBe('uni_yitian');
    expect(r.json.item.rarity).toBe('legendary');
    expect(r.json.item.itemLevel).toBeGreaterThanOrEqual(25);
  });

  it('鍛造與掉落共用產生器:同樣是 Item 結構、稀有度符合階層', async () => {
    const ctx = await setup();
    setChar(ctx, { level: 20, gold: 10_000_000 });
    ctx.built.db.prepare("INSERT INTO materials (character_id, kind, count) VALUES (?, 'iron', 99999), (?, 'leather', 99999), (?, 'essence', 99999)").run(ctx.charId, ctx.charId, ctx.charId);
    const seen = new Set<string>();
    for (let i = 0; i < 12; i++) {
      const r = await ctx.call('POST', '/api/forge/craft', { recipeId: 'fine_weapon' });
      expect(r.status).toBe(200);
      seen.add(r.json.item.rarity);
      expect(r.json.item.rarity).not.toBe('common');
      expect(r.json.item.minDamage).toBeGreaterThan(0);
    }
    expect(seen.size).toBeGreaterThanOrEqual(1);
  });

  describe('精煉', () => {
    const always: BalanceConfig = { ...balance, crafting: { ...balance.crafting, refine: { ...balance.crafting.refine, dropPerLevel: 0, minChance: 1 } } };
    const never: BalanceConfig = { ...balance, crafting: { ...balance.crafting, refine: { ...balance.crafting.refine, dropPerLevel: 0.2, minChance: 0 } } };

    it('成功:數值提高、扣材料與金幣、物品原地更新', async () => {
      const ctx = await setup(always);
      const w = giveItem(ctx, { minDamage: 20, maxDamage: 30, armor: 4 });
      setChar(ctx, { gold: 100000 });
      ctx.built.db.prepare("INSERT INTO materials (character_id, kind, count) VALUES (?, 'iron', 50)").run(ctx.charId);
      const pv = (await ctx.call('GET', `/api/forge/refine/${w.id}`)).json;
      expect(pv.refine).toBe(0);
      expect(pv.chance).toBe(1);
      const r = await ctx.call('POST', '/api/forge/refine', { itemId: w.id });
      expect(r.json.success).toBe(true);
      expect(r.json.item.refine).toBe(1);
      expect(r.json.item.minDamage).toBeGreaterThan(20);
      expect(r.json.item.maxDamage).toBeGreaterThan(30);
      expect(r.json.item.armor).toBeGreaterThan(4);
      expect(r.json.character.materials.iron).toBe(50 - pv.cost.iron);
      expect(r.json.character.gold).toBe(100000 - pv.cost.gold);
      expect((await ctx.call('GET', '/api/inventory')).json.bag.find((b: any) => b.item.id === w.id).item).toEqual(r.json.item);
      expect(pv.next.minDamage).toBe(r.json.item.minDamage);
    });

    it('穿在身上的裝備也能精煉,角色能力立刻變化', async () => {
      const ctx = await setup(always);
      setChar(ctx, { gold: 100000 });
      ctx.built.db.prepare("INSERT INTO materials (character_id, kind, count) VALUES (?, 'iron', 50)").run(ctx.charId);
      const worn = (await ctx.call('GET', '/api/character')).json.equipped.weapon;
      const before = (await ctx.call('GET', '/api/character')).json.combat.maxDamage;
      await ctx.call('POST', '/api/forge/refine', { itemId: worn.id });
      expect((await ctx.call('GET', '/api/character')).json.combat.maxDamage).toBeGreaterThan(before);
    });

    it('失敗:材料與金幣照扣,裝備不變也不會降級', async () => {
      const ctx = await setup(never);
      const w = giveItem(ctx, { minDamage: 20, maxDamage: 30, refine: 5 });
      setChar(ctx, { gold: 100000 });
      ctx.built.db.prepare("INSERT INTO materials (character_id, kind, count) VALUES (?, 'iron', 50)").run(ctx.charId);
      const pv = (await ctx.call('GET', `/api/forge/refine/${w.id}`)).json;
      expect(pv.chance).toBe(0);
      const r = await ctx.call('POST', '/api/forge/refine', { itemId: w.id });
      expect(r.json.success).toBe(false);
      expect(r.json.item.refine).toBe(5);
      expect(r.json.item.minDamage).toBe(20);
      expect(r.json.character.materials.iron).toBe(50 - pv.cost.iron);
      expect(r.json.character.gold).toBe(100000 - pv.cost.gold);
    });

    it('上限、材料不足、金幣不足', async () => {
      const ctx = await setup(always);
      const maxed = giveItem(ctx, { refine: balance.crafting.refine.max });
      setChar(ctx, { gold: 100000 });
      expect((await ctx.call('POST', '/api/forge/refine', { itemId: maxed.id })).json.error.code).toBe('MAX_REFINE');
      const w = giveItem(ctx, {}, 0, 5);
      expect((await ctx.call('POST', '/api/forge/refine', { itemId: w.id })).json.error.code).toBe('NOT_ENOUGH_MATERIALS');
      ctx.built.db.prepare("INSERT INTO materials (character_id, kind, count) VALUES (?, 'iron', 50)").run(ctx.charId);
      setChar(ctx, { gold: 0 });
      expect((await ctx.call('POST', '/api/forge/refine', { itemId: w.id })).json.error.code).toBe('NOT_ENOUGH_GOLD');
      expect((await ctx.call('GET', '/api/character')).json.materials.iron).toBe(50);
      expect((await ctx.call('POST', '/api/forge/refine', { itemId: 'nope' })).status).toBe(404);
    });
  });
});

describe('材料掉落', () => {
  it('出征勝利有機會掉材料,記進戰報與材料庫', async () => {
    const cfg: BalanceConfig = { ...balance, materials: { ...balance.materials, dropChance: 1 } };
    const ctx = await setup(cfg);
    hero(ctx, 6);
    let r: any = null;
    for (let i = 0; i < 6; i++) {
      setChar(ctx, { hp: 99999, hp_updated_at: ctx.clock.t, exp_points: 20, exp_points_updated_at: ctx.clock.t });
      r = await ctx.call('POST', '/api/expedition/fight', { enemyId: 'rat' });
      if (r.json.battle?.won) break;
    }
    expect(r.json.battle.won).toBe(true);
    const got = r.json.battle.rewards.materials;
    expect(got).toBeTruthy();
    const total = Object.values(got).reduce((a: number, b: any) => a + b, 0);
    expect(total).toBeGreaterThan(0);
    const mats = r.json.character.materials;
    expect(Object.values(mats).reduce((a: number, b: any) => a + b, 0)).toBe(total);
  });
});

describe('遷移', () => {
  it('舊的裝備與背包資料在遷移後仍然完整', async () => {
    const ctx = await setup();
    const inv = (await ctx.call('GET', '/api/inventory')).json;
    expect(inv.equipped.weapon.name).toBe('環首刀');
    const versions = ctx.built.db.prepare('SELECT version FROM schema_migrations ORDER BY version').all() as Array<{ version: number }>;
    expect(versions.map((v) => v.version)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28]);
  });
});
