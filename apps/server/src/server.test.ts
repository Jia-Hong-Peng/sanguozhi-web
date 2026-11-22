import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { balance } from '@sgz/data';
import { maxHp, type BalanceConfig } from '@sgz/core';
import { buildApp, type BuiltApp } from './app';

const DROP_ALWAYS: BalanceConfig = { ...balance, loot: { ...balance.loot, dropChance: 100 } };

interface Ctx {
  built: BuiltApp;
  clock: { t: number };
  call: (method: 'GET' | 'POST', url: string, body?: unknown, headers?: Record<string, string>) => Promise<{ status: number; json: any }>;
  token: string;
}

const open: BuiltApp[] = [];
const dirs: string[] = [];

async function setup(config: BalanceConfig = balance, dbPath = ':memory:', clockT = 1_700_000_000_000): Promise<Ctx> {
  const clock = { t: clockT };
  let seed = 1000;
  const built = await buildApp({ dbPath, config, clock: () => clock.t, seedSource: () => ++seed });
  open.push(built);
  const ctx = { built, clock, token: '' } as Ctx;
  ctx.call = async (method, url, body, headers = {}) => {
    const res = await built.app.inject({
      method,
      url,
      payload: body as never,
      headers: { ...(ctx.token ? { authorization: `Bearer ${ctx.token}` } : {}), ...headers },
    });
    return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : null };
  };
  return ctx;
}

async function signUp(ctx: Ctx, username = 'tester', name = '趙雲') {
  const r = await ctx.call('POST', '/api/auth/register', { username, password: 'secret123' });
  expect(r.status).toBe(200);
  ctx.token = r.json.token;
  const c = await ctx.call('POST', '/api/character', { name, gender: 'male', avatar: 0 });
  expect(c.status).toBe(200);
  return c.json;
}

afterEach(async () => {
  while (open.length) await open.pop()!.close().catch(() => {});
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe('帳號與建角', () => {
  it('未登入不能存取角色資料', async () => {
    const ctx = await setup();
    expect((await ctx.call('GET', '/api/character')).status).toBe(401);
  });

  it('註冊、登入、建立武將,取得初始狀態', async () => {
    const ctx = await setup();
    const ch = await signUp(ctx);
    expect(ch.level).toBe(1);
    expect(ch.gold).toBe(balance.start.gold);
    expect(ch.points.expedition.current).toBe(balance.points.expedition.max);
    expect(ch.equipped.weapon.name).toBe('環首刀');
    expect(ch.date).toMatchObject({ year: 170, month: 1, day: 1, season: '夏' });
    const login = await ctx.call('POST', '/api/auth/login', { username: 'tester', password: 'secret123' });
    expect(login.status).toBe(200);
    expect((await ctx.call('POST', '/api/auth/login', { username: 'tester', password: 'wrong!!' })).status).toBe(401);
  });

  it('肖像編號只接受 0–11', async () => {
    const ctx = await setup();
    await ctx.call('POST', '/api/auth/register', { username: 'avatar1', password: 'secret123' }).then((r) => (ctx.token = r.json.token));
    expect((await ctx.call('POST', '/api/character', { name: '甲乙', gender: 'male', avatar: 12 })).json.error.code).toBe('BAD_AVATAR');
    expect((await ctx.call('POST', '/api/character', { name: '甲乙', gender: 'male', avatar: -1 })).json.error.code).toBe('BAD_AVATAR');
    expect((await ctx.call('POST', '/api/character', { name: '甲乙', gender: 'female', avatar: 11 })).status).toBe(200);
  });

  it('同一帳號不能建立兩個武將,名稱不能重複', async () => {
    const ctx = await setup();
    await signUp(ctx);
    expect((await ctx.call('POST', '/api/character', { name: '關羽', gender: 'male', avatar: 1 })).status).toBe(409);
    const other = await ctx.call('POST', '/api/auth/register', { username: 'second', password: 'secret123' });
    ctx.token = other.json.token;
    const dup = await ctx.call('POST', '/api/character', { name: '趙雲', gender: 'male', avatar: 1 });
    expect(dup.json.error.code).toBe('NAME_TAKEN');
  });
});

describe('屬性訓練', () => {
  it('訓練扣除正確的金幣並增加屬性', async () => {
    const ctx = await setup();
    await signUp(ctx);
    const r = await ctx.call('POST', '/api/character/train', { attr: 'str' });
    expect(r.status).toBe(200);
    expect(r.json.gold).toBe(balance.start.gold - 20);
    expect(r.json.attributes.str.trained).toBe(1);
    expect(r.json.attributes.str.effective).toBe(11);
    expect(r.json.attributes.str.nextCost).toBeGreaterThan(20);
  });

  it('金幣不足不能訓練,且不會扣款', async () => {
    const ctx = await setup();
    await signUp(ctx);
    ctx.built.db.prepare('UPDATE characters SET gold = 5').run();
    const r = await ctx.call('POST', '/api/character/train', { attr: 'dex' });
    expect(r.status).toBe(400);
    expect(r.json.error.code).toBe('NOT_ENOUGH_GOLD');
    const ch = await ctx.call('GET', '/api/character');
    expect(ch.json.gold).toBe(5);
    expect(ch.json.attributes.dex.trained).toBe(0);
  });

  it('同一個冪等鍵重複送出只會訓練一次', async () => {
    const ctx = await setup();
    await signUp(ctx);
    const h = { 'idempotency-key': 'train-1' };
    await ctx.call('POST', '/api/character/train', { attr: 'agi' }, h);
    await ctx.call('POST', '/api/character/train', { attr: 'agi' }, h);
    const ch = await ctx.call('GET', '/api/character');
    expect(ch.json.attributes.agi.trained).toBe(1);
    expect(ch.json.gold).toBe(balance.start.gold - 20);
  });

  it('未知的屬性被拒絕', async () => {
    const ctx = await setup();
    await signUp(ctx);
    expect((await ctx.call('POST', '/api/character/train', { attr: 'luck' })).status).toBe(400);
  });

  it('達到訓練上限後被拒絕', async () => {
    const ctx = await setup();
    await signUp(ctx);
    ctx.built.db.prepare('UPDATE characters SET gold = 1000000, t_str = ?').run(balance.attributes.trainCapBase + balance.attributes.trainCapPerLevel);
    const r = await ctx.call('POST', '/api/character/train', { attr: 'str' });
    expect(r.json.error.code).toBe('TRAIN_CAP');
  });
});

describe('出征與戰報', () => {
  it('完整的一場戰鬥:扣點數、保存戰報、獎勵只發一次', async () => {
    const ctx = await setup(DROP_ALWAYS);
    await signUp(ctx);
    const before = (await ctx.call('GET', '/api/character')).json;
    const r = await ctx.call('POST', '/api/expedition/fight', { enemyId: 'rat' });
    expect(r.status).toBe(200);
    const { battle, character } = r.json;
    expect(character.points.expedition.current).toBe(before.points.expedition.current - 1);
    expect(battle.rounds.length).toBeGreaterThan(0);
    expect(battle.player.name).toBe('趙雲');
    if (battle.won) {
      expect(battle.rewards.exp).toBeGreaterThan(0);
      expect(character.gold).toBe(before.gold + battle.rewards.gold);
      expect(battle.rewards.item).not.toBeNull();
    } else {
      expect(battle.rewards.gold).toBe(0);
      expect(character.gold).toBe(before.gold);
    }
    // 戰報可回看
    const list = await ctx.call('GET', '/api/battles');
    expect(list.json.battles).toHaveLength(1);
    const again = await ctx.call('GET', `/api/battles/${battle.id}`);
    expect(again.json).toEqual(battle);
    // 重看戰報不會再發獎勵
    expect((await ctx.call('GET', '/api/character')).json.gold).toBe(character.gold);
  });

  it('冪等鍵重複送出不會重複戰鬥或重複發獎勵', async () => {
    const ctx = await setup(DROP_ALWAYS);
    await signUp(ctx);
    const h = { 'idempotency-key': 'fight-1' };
    const a = await ctx.call('POST', '/api/expedition/fight', { enemyId: 'rat' }, h);
    const b = await ctx.call('POST', '/api/expedition/fight', { enemyId: 'rat' }, h);
    expect(b.json.battle.id).toBe(a.json.battle.id);
    expect((await ctx.call('GET', '/api/battles')).json.battles).toHaveLength(1);
    expect((await ctx.call('GET', '/api/character')).json.points.expedition.current).toBe(balance.points.expedition.max - 1);
  });

  it('出征點數用完後不能再出征,點數不會變成負數', async () => {
    const ctx = await setup();
    await signUp(ctx);
    ctx.built.db.prepare('UPDATE characters SET exp_points = 1').run();
    ctx.built.db.prepare('UPDATE items SET created_at = created_at').run();
    expect((await ctx.call('POST', '/api/expedition/fight', { enemyId: 'rat' })).status).toBe(200);
    const r = await ctx.call('POST', '/api/expedition/fight', { enemyId: 'rat' });
    expect(r.json.error.code).toBe('NO_POINTS');
    const row = ctx.built.db.prepare('SELECT exp_points FROM characters').get() as { exp_points: number };
    expect(row.exp_points).toBe(0);
  });

  it('出征點數隨時間回復,且有上限', async () => {
    const ctx = await setup();
    await signUp(ctx);
    ctx.built.db.prepare('UPDATE characters SET exp_points = 0, exp_points_updated_at = ?').run(ctx.clock.t);
    ctx.clock.t += 35 * 60_000;
    expect((await ctx.call('GET', '/api/character')).json.points.expedition.current).toBe(3);
    ctx.clock.t += 10_000 * 60_000;
    expect((await ctx.call('GET', '/api/character')).json.points.expedition.current).toBe(balance.points.expedition.max);
  });

  it('等級不足不能挑戰高階敵人', async () => {
    const ctx = await setup();
    await signUp(ctx);
    const r = await ctx.call('POST', '/api/expedition/fight', { enemyId: 'bandit' });
    expect(r.json.error.code).toBe('LOCKED');
    expect((await ctx.call('GET', '/api/character')).json.points.expedition.current).toBe(balance.points.expedition.max);
  });

  it('未知敵人回傳 404', async () => {
    const ctx = await setup();
    await signUp(ctx);
    expect((await ctx.call('POST', '/api/expedition/fight', { enemyId: 'dragon' })).status).toBe(404);
  });

  it('出征區域列出敵人、鎖定狀態與勝算估計', async () => {
    const ctx = await setup();
    await signUp(ctx);
    const r = await ctx.call('GET', '/api/expedition');
    const region = r.json.regions[0];
    expect(region.name).toBe('新野郊外');
    expect(region.enemies.map((e: any) => e.id)).toEqual(['rat', 'boar', 'wolf', 'bandit']);
    expect(region.enemies[0].locked).toBe(false);
    expect(region.enemies[1].locked).toBe(true);
    expect(region.enemies[0].estimatedWinRate).toBeGreaterThan(0.5);
  });

  it('生命過低不能出征,且不會扣點數', async () => {
    const ctx = await setup();
    await signUp(ctx);
    ctx.built.db.prepare('UPDATE characters SET hp = 1').run();
    const r = await ctx.call('POST', '/api/expedition/fight', { enemyId: 'rat' });
    expect(r.json.error.code).toBe('HP_TOO_LOW');
    expect((await ctx.call('GET', '/api/character')).json.points.expedition.current).toBe(balance.points.expedition.max);
    expect((await ctx.call('GET', '/api/battles')).json.battles).toHaveLength(0);
  });

  it('戰敗不會死亡,生命最低保留 1,且沒有獎勵', async () => {
    const ctx = await setup();
    await signUp(ctx);
    // 7 級的角色沒有任何訓練與裝備,在剛好夠出征的生命下挑戰山賊,幾乎一定會輸
    const minHp = Math.ceil(maxHp(7, balance.attributes.start, balance) * balance.hp.minFightPct);
    ctx.built.db.prepare('UPDATE characters SET level = 7, hp = ?').run(minHp);
    const r = await ctx.call('POST', '/api/expedition/fight', { enemyId: 'bandit' });
    expect(r.status).toBe(200);
    expect(r.json.battle.won).toBe(false);
    expect(r.json.battle.rewards).toMatchObject({ exp: 0, gold: 0, item: null });
    expect(r.json.character.hp).toBeGreaterThanOrEqual(1);
    expect(r.json.character.gold).toBe(balance.start.gold);
    expect(r.json.character.losses).toBe(1);
  });

  it('升級會提高等級並保留多餘經驗', async () => {
    const ctx = await setup();
    await signUp(ctx);
    ctx.built.db.prepare('UPDATE characters SET exp = 9').run(); // 1 級需要 10
    let leveled = false;
    for (let i = 0; i < 6 && !leveled; i++) {
      const r = await ctx.call('POST', '/api/expedition/fight', { enemyId: 'rat' });
      if (r.json.battle.won) {
        leveled = true;
        expect(r.json.character.level).toBe(2);
        expect(r.json.battle.rewards.levelsGained).toBe(1);
      }
    }
    expect(leveled).toBe(true);
  });
});

describe('背包與裝備', () => {
  async function withDrop() {
    const ctx = await setup(DROP_ALWAYS);
    await signUp(ctx);
    let item: any = null;
    for (let i = 0; i < 20 && !item; i++) {
      const r = await ctx.call('POST', '/api/expedition/fight', { enemyId: 'rat' });
      item = r.json.battle.rewards.item;
    }
    expect(item).not.toBeNull();
    return { ctx, item };
  }

  it('掉落的物品進入背包,數值固定,重複讀取不會改變', async () => {
    const { ctx, item } = await withDrop();
    const a = await ctx.call('GET', '/api/inventory');
    const b = await ctx.call('GET', '/api/inventory');
    expect(a.json).toEqual(b.json);
    const inBag = a.json.bag.find((x: any) => x.item.id === item.id);
    expect(inBag.item).toEqual(item);
  });

  it('穿上與卸下會保留物品資料,舊裝備換回背包', async () => {
    const { ctx } = await withDrop();
    const inv = (await ctx.call('GET', '/api/inventory')).json;
    const weapon = inv.bag.find((x: any) => x.item.slot === 'weapon') ?? null;
    const target = weapon ?? inv.bag[0];
    const cell = { page: target.page, cell: target.cell };
    const prevEquipped = inv.equipped[target.item.slot];
    const r = await ctx.call('POST', '/api/inventory/equip', { itemId: target.item.id });
    expect(r.status).toBe(200);
    expect(r.json.equipped[target.item.slot]).toEqual(target.item);
    if (prevEquipped) {
      const back = r.json.bag.find((x: any) => x.item.id === prevEquipped.id);
      expect(back).toMatchObject(cell);
      expect(back.item).toEqual(prevEquipped);
    }
    const un = await ctx.call('POST', '/api/inventory/unequip', { slot: target.item.slot });
    expect(un.status).toBe(200);
    expect(un.json.equipped[target.item.slot]).toBeUndefined();
    expect(un.json.bag.find((x: any) => x.item.id === target.item.id).item).toEqual(target.item);
  });

  it('等級不足不能穿戴', async () => {
    const ctx = await setup();
    await signUp(ctx);
    const item = { id: 'hi', templateId: 'x', name: '高階劍', slot: 'weapon', rarity: 'common', itemLevel: 10, levelReq: 10, minDamage: 50, maxDamage: 60, armor: 0, block: 0, attrs: {}, crit: 0, prefix: null, suffix: null, sellValue: 5 };
    const id = (ctx.built.db.prepare('SELECT id FROM characters').get() as { id: string }).id;
    ctx.built.db.prepare("INSERT INTO items (id, character_id, data, location, page, cell, created_at) VALUES ('hi', ?, ?, 'bag', 0, 0, 0)").run(id, JSON.stringify(item));
    const r = await ctx.call('POST', '/api/inventory/equip', { itemId: 'hi' });
    expect(r.json.error.code).toBe('LEVEL_TOO_LOW');
  });

  it('裝備加成會改變有效屬性', async () => {
    const ctx = await setup();
    await signUp(ctx);
    const item = { id: 'ring1', templateId: 'x', name: '力量戒', slot: 'ring', rarity: 'common', itemLevel: 1, levelReq: 1, minDamage: 0, maxDamage: 0, armor: 0, block: 0, attrs: { str: 7 }, crit: 0, prefix: null, suffix: null, sellValue: 1 };
    const id = (ctx.built.db.prepare('SELECT id FROM characters').get() as { id: string }).id;
    ctx.built.db.prepare("INSERT INTO items (id, character_id, data, location, page, cell, created_at) VALUES ('ring1', ?, ?, 'bag', 0, 0, 0)").run(id, JSON.stringify(item));
    const before = (await ctx.call('GET', '/api/character')).json.attributes.str;
    await ctx.call('POST', '/api/inventory/equip', { itemId: 'ring1' });
    const after = (await ctx.call('GET', '/api/character')).json.attributes.str;
    expect(after.equipment).toBe(before.equipment + 7);
    expect(after.effective).toBe(before.effective + 7);
  });

  it('出售物品只能得到一次金幣', async () => {
    const { ctx, item } = await withDrop();
    const gold0 = (await ctx.call('GET', '/api/character')).json.gold;
    const [a, b] = await Promise.all([
      ctx.call('POST', '/api/inventory/sell', { itemId: item.id }),
      ctx.call('POST', '/api/inventory/sell', { itemId: item.id }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 404]);
    const gold1 = (await ctx.call('GET', '/api/character')).json.gold;
    expect(gold1).toBe(gold0 + item.sellValue);
  });

  it('不能出售穿在身上的裝備', async () => {
    const ctx = await setup();
    const ch = await signUp(ctx);
    const r = await ctx.call('POST', '/api/inventory/sell', { itemId: ch.equipped.weapon.id });
    expect(r.json.error.code).toBe('NOT_IN_BAG');
  });

  it('背包滿了不能出征或卸下裝備', async () => {
    const ctx = await setup();
    await signUp(ctx);
    const id = (ctx.built.db.prepare('SELECT id FROM characters').get() as { id: string }).id;
    const cap = balance.inventory.pages * balance.inventory.cols * balance.inventory.rows;
    const mk = (n: number) => JSON.stringify({ id: `f${n}`, templateId: 'x', name: '雜物', slot: 'boots', rarity: 'common', itemLevel: 1, levelReq: 1, minDamage: 0, maxDamage: 0, armor: 1, block: 0, attrs: {}, crit: 0, prefix: null, suffix: null, sellValue: 1 });
    for (let i = 0; i < cap; i++) {
      ctx.built.db
        .prepare("INSERT INTO items (id, character_id, data, location, page, cell, created_at) VALUES (?, ?, ?, 'bag', ?, ?, 0)")
        .run(`f${i}`, id, mk(i), Math.floor(i / (cap / balance.inventory.pages)), i % (cap / balance.inventory.pages));
    }
    expect((await ctx.call('POST', '/api/expedition/fight', { enemyId: 'rat' })).json.error.code).toBe('BAG_FULL');
    expect((await ctx.call('POST', '/api/inventory/unequip', { slot: 'weapon' })).json.error.code).toBe('BAG_FULL');
    // 點數沒有被扣
    expect((await ctx.call('GET', '/api/character')).json.points.expedition.current).toBe(balance.points.expedition.max);
  });

  it('可以在背包內移動與交換物品', async () => {
    const { ctx, item } = await withDrop();
    const inv = (await ctx.call('GET', '/api/inventory')).json;
    const from = inv.bag.find((x: any) => x.item.id === item.id);
    const r = await ctx.call('POST', '/api/inventory/move', { itemId: item.id, page: 1, cell: 5 });
    expect(r.json.bag.find((x: any) => x.item.id === item.id)).toMatchObject({ page: 1, cell: 5 });
    expect(from).toBeTruthy();
    expect((await ctx.call('POST', '/api/inventory/move', { itemId: item.id, page: 9, cell: 0 })).status).toBe(400);
  });
});

describe('持久化', () => {
  it('重啟伺服器後角色、裝備與戰報仍在', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sgz-'));
    dirs.push(dir);
    const dbPath = join(dir, 'game.sqlite');

    const first = await setup(DROP_ALWAYS, dbPath);
    await signUp(first);
    await first.call('POST', '/api/character/train', { attr: 'con' });
    const fight = await first.call('POST', '/api/expedition/fight', { enemyId: 'rat' });
    const snapshot = (await first.call('GET', '/api/character')).json;
    const inv = (await first.call('GET', '/api/inventory')).json;
    await first.built.close();
    open.splice(open.indexOf(first.built), 1);

    const second = await setup(DROP_ALWAYS, dbPath, first.clock.t);
    const login = await second.call('POST', '/api/auth/login', { username: 'tester', password: 'secret123' });
    second.token = login.json.token;
    const again = (await second.call('GET', '/api/character')).json;
    expect(again.name).toBe(snapshot.name);
    expect(again.gold).toBe(snapshot.gold);
    expect(again.level).toBe(snapshot.level);
    expect(again.attributes.con.trained).toBe(1);
    expect(again.points.expedition.current).toBe(snapshot.points.expedition.current);
    expect((await second.call('GET', '/api/inventory')).json).toEqual(inv);
    const battle = await second.call('GET', `/api/battles/${fight.json.battle.id}`);
    expect(battle.json).toEqual(fight.json.battle);
  });
});

describe('可重現', () => {
  it('相同的種子序列得到相同的戰鬥', async () => {
    const run = async () => {
      const ctx = await setup(DROP_ALWAYS);
      await signUp(ctx);
      const r = await ctx.call('POST', '/api/expedition/fight', { enemyId: 'rat' });
      const { id: _id, createdAt: _c, ...rest } = r.json.battle;
      return rest;
    };
    const a = await run();
    const b = await run();
    expect(a.rounds).toEqual(b.rounds);
    expect(a.won).toBe(b.won);
    expect(a.seed).toBe(b.seed);
  });
});
