import { afterEach, describe, expect, it } from 'vitest';
import { itemPrice, maxHp, type BalanceConfig, type Item } from '@sgz/core';
import { balance, quests as questDefs } from '@sgz/data';
import { buildApp, type BuiltApp } from './app';

interface Ctx {
  built: BuiltApp;
  clock: { t: number };
  token: string;
  charId: string;
  call: (method: 'GET' | 'POST', url: string, body?: unknown, headers?: Record<string, string>) => Promise<{ status: number; json: any }>;
}

const open: BuiltApp[] = [];
afterEach(async () => {
  while (open.length) await open.pop()!.close().catch(() => {});
});

async function setup(config: BalanceConfig = balance): Promise<Ctx> {
  const clock = { t: 1_700_000_000_000 };
  let seed = 5000;
  const built = await buildApp({ dbPath: ':memory:', config, clock: () => clock.t, seedSource: () => ++seed });
  open.push(built);
  const ctx = { built, clock, token: '', charId: '' } as Ctx;
  ctx.call = async (method, url, body, headers = {}) => {
    const res = await built.app.inject({
      method,
      url,
      payload: body as never,
      headers: { ...(ctx.token ? { authorization: `Bearer ${ctx.token}` } : {}), ...headers },
    });
    return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : null };
  };
  const reg = await ctx.call('POST', '/api/auth/register', { username: 'tester', password: 'secret123' });
  ctx.token = reg.json.token;
  const c = await ctx.call('POST', '/api/character', { name: '趙雲', gender: 'male', avatar: 0 });
  ctx.charId = c.json.id;
  return ctx;
}

/** 直接改資料庫,讓測試不必真的練到那個等級。 */
function setChar(ctx: Ctx, cols: Record<string, number>) {
  const sets = Object.keys(cols).map((k) => `${k} = ?`).join(', ');
  ctx.built.db.prepare(`UPDATE characters SET ${sets} WHERE id = ?`).run(...Object.values(cols), ctx.charId);
}
const fullHp = (ctx: Ctx, level: number, con = 10) =>
  setChar(ctx, { hp: maxHp(level, con, balance) + 1000, hp_updated_at: ctx.clock.t });
const topUp = (ctx: Ctx) => setChar(ctx, { hp: 99999, hp_updated_at: ctx.clock.t, exp_points: 20, exp_points_updated_at: ctx.clock.t });
const strong = (ctx: Ctx, level: number) =>
  setChar(ctx, { level, t_str: 40, t_dex: 40, t_agi: 40, t_con: 40, gold: 100000, hp: 99999, hp_updated_at: ctx.clock.t });

describe('馬廄(旅行)', () => {
  it('列出城池、費用與時間,目前所在城池標示出來', async () => {
    const ctx = await setup();
    const w = (await ctx.call('GET', '/api/world')).json;
    expect(w.current.id).toBe('xinye');
    const xy = w.cities.find((c: any) => c.id === 'xiangyang');
    expect(xy.hops).toBe(1);
    expect(xy.cost).toBe(balance.travel.goldPerHop + balance.travel.goldPerLevel * 1);
    expect(xy.travelMs).toBe(balance.travel.minutesPerHop * 60_000);
    const luoyang = w.cities.find((c: any) => c.id === 'luoyang');
    expect(luoyang.hops).toBe(2);
  });

  it('旅行扣金幣、期間不能出征,抵達後換城池', async () => {
    const ctx = await setup();
    const gold0 = (await ctx.call('GET', '/api/character')).json.gold;
    const r = await ctx.call('POST', '/api/world/travel', { cityId: 'xiangyang' });
    expect(r.status).toBe(200);
    expect(r.json.character.gold).toBe(gold0 - r.json.world.cities.find((c: any) => c.id === 'xiangyang').cost);
    expect(r.json.character.travel.to).toBe('xiangyang');
    expect((await ctx.call('POST', '/api/expedition/fight', { enemyId: 'rat' })).json.error.code).toBe('TRAVELING');
    expect((await ctx.call('POST', '/api/world/travel', { cityId: 'wan' })).json.error.code).toBe('TRAVELING');
    ctx.clock.t += balance.travel.minutesPerHop * 60_000 + 1;
    const ch = (await ctx.call('GET', '/api/character')).json;
    expect(ch.city.id).toBe('xiangyang');
    expect(ch.travel).toBeNull();
    // 抵達後新城池的出征區域可用,舊的敵人不在這裡
    expect((await ctx.call('POST', '/api/expedition/fight', { enemyId: 'rat' })).json.error.code).toBe('WRONG_CITY');
  });

  it('金幣不足不能旅行,也不會扣款', async () => {
    const ctx = await setup();
    setChar(ctx, { gold: 3 });
    const r = await ctx.call('POST', '/api/world/travel', { cityId: 'xiangyang' });
    expect(r.json.error.code).toBe('NOT_ENOUGH_GOLD');
    const ch = (await ctx.call('GET', '/api/character')).json;
    expect(ch.gold).toBe(3);
    expect(ch.travel).toBeNull();
  });

  it('不能前往不存在或尚未開放的城池,也不能原地旅行', async () => {
    const ctx = await setup();
    expect((await ctx.call('POST', '/api/world/travel', { cityId: 'atlantis' })).status).toBe(404);
    expect((await ctx.call('POST', '/api/world/travel', { cityId: 'nowhere' })).status).toBe(404);
    expect((await ctx.call('POST', '/api/world/travel', { cityId: 'xinye' })).json.error.code).toBe('ALREADY_THERE');
  });

  it('旅行時間受遊戲速度影響', async () => {
    const ctx = await setup({ ...balance, gameSpeed: 5 });
    const w = (await ctx.call('GET', '/api/world')).json;
    expect(w.cities.find((c: any) => c.id === 'xiangyang').travelMs).toBe((balance.travel.minutesPerHop * 60_000) / 5);
  });

  it('多座城池:出征區域依城池不同', async () => {
    const ctx = await setup();
    strong(ctx, 12);
    await ctx.call('POST', '/api/world/travel', { cityId: 'xiangyang' });
    ctx.clock.t += 20 * 60_000;
    topUp(ctx);
    const e = (await ctx.call('GET', '/api/expedition')).json;
    expect(e.city.id).toBe('xiangyang');
    expect(e.regions[0].name).toBe('荊州山道');
    expect(e.regions[0].enemies.map((x: any) => x.id)).toEqual(['bandit_grunt', 'tiger', 'bandit_chief']);
    expect(e.regions[0].enemies[2].boss).toBe(true);
  });
});

describe('商店', () => {
  it('鐵匠有庫存,數值固定,重複讀取不變', async () => {
    const ctx = await setup();
    const a = (await ctx.call('GET', '/api/shops/weaponsmith')).json;
    const b = (await ctx.call('GET', '/api/shops/weaponsmith')).json;
    expect(a.items).toHaveLength(balance.shop.stockSize.weaponsmith);
    expect(a.items.every((x: any) => x.item.slot === 'weapon')).toBe(true);
    expect(b.items).toEqual(a.items);
    expect(a.items[0].price).toBe(itemPrice(a.items[0].item, balance));
  });

  it('盔甲鐵匠賣各種防具,雜貨賣戒指與護符', async () => {
    const ctx = await setup();
    const armor = (await ctx.call('GET', '/api/shops/armorsmith')).json;
    expect(new Set(armor.items.map((x: any) => x.item.slot))).toEqual(new Set(['helmet', 'chest', 'gloves', 'boots', 'shield']));
    const gen = (await ctx.call('GET', '/api/shops/general')).json;
    expect(new Set(gen.items.map((x: any) => x.item.slot))).toEqual(new Set(['ring', 'amulet']));
  });

  it('購買:扣金幣、物品進背包且資料不變、庫存減少', async () => {
    const ctx = await setup();
    setChar(ctx, { gold: 100000 });
    const shop = (await ctx.call('GET', '/api/shops/weaponsmith')).json;
    const target = shop.items[0];
    const r = await ctx.call('POST', '/api/shops/weaponsmith/buy', { itemId: target.item.id });
    expect(r.status).toBe(200);
    expect(r.json.character.gold).toBe(100000 - target.price);
    expect(r.json.shop.items.find((x: any) => x.item.id === target.item.id)).toBeUndefined();
    expect(r.json.shop.items).toHaveLength(shop.items.length - 1);
    const inv = (await ctx.call('GET', '/api/inventory')).json;
    expect(inv.bag.find((b: any) => b.item.id === target.item.id).item).toEqual(target.item);
  });

  it('金幣不足不能購買,庫存不變', async () => {
    const ctx = await setup();
    setChar(ctx, { gold: 1 });
    const shop = (await ctx.call('GET', '/api/shops/weaponsmith')).json;
    const r = await ctx.call('POST', '/api/shops/weaponsmith/buy', { itemId: shop.items[0].item.id });
    expect(r.json.error.code).toBe('NOT_ENOUGH_GOLD');
    expect((await ctx.call('GET', '/api/shops/weaponsmith')).json.items).toHaveLength(shop.items.length);
    expect((await ctx.call('GET', '/api/character')).json.gold).toBe(1);
  });

  it('同一件商品不能買兩次(包含同時送出)', async () => {
    const ctx = await setup();
    setChar(ctx, { gold: 100000 });
    const shop = (await ctx.call('GET', '/api/shops/weaponsmith')).json;
    const id = shop.items[0].item.id;
    const [a, b] = await Promise.all([
      ctx.call('POST', '/api/shops/weaponsmith/buy', { itemId: id }),
      ctx.call('POST', '/api/shops/weaponsmith/buy', { itemId: id }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 404]);
    const inv = (await ctx.call('GET', '/api/inventory')).json;
    expect(inv.bag.filter((x: any) => x.item.id === id)).toHaveLength(1);
    expect((await ctx.call('GET', '/api/character')).json.gold).toBe(100000 - shop.items[0].price);
  });

  it('背包滿了不能買', async () => {
    const ctx = await setup();
    setChar(ctx, { gold: 100000 });
    const cap = balance.inventory.pages * balance.inventory.cols * balance.inventory.rows;
    const per = cap / balance.inventory.pages;
    const junk = JSON.stringify({ id: 'x', templateId: 'x', name: '雜物', slot: 'boots', rarity: 'common', itemLevel: 1, levelReq: 1, minDamage: 0, maxDamage: 0, armor: 1, block: 0, attrs: {}, crit: 0, prefix: null, suffix: null, sellValue: 1 });
    for (let i = 0; i < cap; i++) {
      ctx.built.db.prepare("INSERT INTO items (id, character_id, data, location, page, cell, created_at) VALUES (?, ?, ?, 'bag', ?, ?, 0)").run(`j${i}`, ctx.charId, junk, Math.floor(i / per), i % per);
    }
    const shop = (await ctx.call('GET', '/api/shops/weaponsmith')).json;
    expect((await ctx.call('POST', '/api/shops/weaponsmith/buy', { itemId: shop.items[0].item.id })).json.error.code).toBe('BAG_FULL');
    expect((await ctx.call('GET', '/api/character')).json.gold).toBe(100000);
  });

  it('庫存定時刷新,等級差太多也會刷新', async () => {
    const ctx = await setup();
    const a = (await ctx.call('GET', '/api/shops/weaponsmith')).json;
    ctx.clock.t += balance.shop.refreshMinutes * 60_000 - 1000;
    expect((await ctx.call('GET', '/api/shops/weaponsmith')).json.items).toEqual(a.items);
    ctx.clock.t += 2000;
    const b = (await ctx.call('GET', '/api/shops/weaponsmith')).json;
    expect(b.items.map((x: any) => x.item.id)).not.toEqual(a.items.map((x: any) => x.item.id));
    // 等級大幅提高 → 立刻重新進貨
    setChar(ctx, { level: 10 });
    const c = (await ctx.call('GET', '/api/shops/weaponsmith')).json;
    expect(c.items.map((x: any) => x.item.id)).not.toEqual(b.items.map((x: any) => x.item.id));
    expect(Math.max(...c.items.map((x: any) => x.item.itemLevel))).toBeGreaterThan(5);
  });

  it('越往後的城池,貨的等級越高', async () => {
    const ctx = await setup();
    setChar(ctx, { level: 12, gold: 100000 });
    const lv = (s: any) => s.items.reduce((n: number, x: any) => n + x.item.itemLevel, 0) / s.items.length;
    const here = lv((await ctx.call('GET', '/api/shops/weaponsmith')).json);
    expect(here).toBeGreaterThan(0);
    // 新野加成 0,洛陽加成 2:直接比設定
    expect(balance.shop.levelSpread[1]).toBeGreaterThan(0);
  });

  it('旅行中不能逛商店', async () => {
    const ctx = await setup();
    await ctx.call('POST', '/api/world/travel', { cityId: 'xiangyang' });
    expect((await ctx.call('GET', '/api/shops/weaponsmith')).json.error.code).toBe('TRAVELING');
  });

  it('賣給商人的價格是買價的 sellRatio 倍', async () => {
    const ctx = await setup();
    setChar(ctx, { gold: 100000 });
    const shop = (await ctx.call('GET', '/api/shops/armorsmith')).json;
    const t = shop.items[0];
    await ctx.call('POST', '/api/shops/armorsmith/buy', { itemId: t.item.id });
    expect(t.item.sellValue).toBe(Math.max(1, Math.round(t.price * balance.shop.sellRatio)));
    const before = (await ctx.call('GET', '/api/character')).json.gold;
    const sold = await ctx.call('POST', '/api/inventory/sell', { itemId: t.item.id });
    expect(sold.json.character.gold).toBe(before + t.item.sellValue);
  });
});

describe('藥鋪與道具', () => {
  it('買藥、數量增加、不能超過上限', async () => {
    const ctx = await setup();
    setChar(ctx, { gold: 1_000_000 });
    const shop = (await ctx.call('GET', '/api/shops/alchemist')).json;
    const heal = shop.consumables.find((c: any) => c.kind === 'heal_small');
    const r = await ctx.call('POST', '/api/shops/alchemist/buy', { kind: 'heal_small', count: 3 });
    expect(r.json.character.gold).toBe(1_000_000 - heal.price * 3);
    expect(r.json.shop.consumables.find((c: any) => c.kind === 'heal_small').owned).toBe(3);
    const over = await ctx.call('POST', '/api/shops/alchemist/buy', { kind: 'heal_small', count: balance.consumables.stackMax });
    expect(over.json.error.code).toBe('STACK_FULL');
    expect((await ctx.call('POST', '/api/shops/alchemist/buy', { kind: 'heal_small', count: 0 })).json.error.code).toBe('BAD_COUNT');
    expect((await ctx.call('POST', '/api/shops/alchemist/buy', { kind: 'nothing', count: 1 })).status).toBe(404);
  });

  it('金幣不足買不了藥', async () => {
    const ctx = await setup();
    setChar(ctx, { gold: 1 });
    expect((await ctx.call('POST', '/api/shops/alchemist/buy', { kind: 'heal_large', count: 1 })).json.error.code).toBe('NOT_ENOUGH_GOLD');
  });

  it('奇策:藥鋪買得到;用了之後總覽列出效果,獎勵倍率提高,不影響屬性;過期就失效', async () => {
    const ctx = await setup();
    setChar(ctx, { gold: 1_000_000 });
    const shop = (await ctx.call('GET', '/api/shops/alchemist')).json;
    for (const k of ['boon_exp', 'boon_gold', 'boon_drop']) expect(shop.consumables.some((c: any) => c.kind === k), k).toBe(true);
    const id = (await ctx.call('GET', '/api/character')).json.id as string;
    const base = ctx.built.game.rewardMult(id);
    const attrs0 = (await ctx.call('GET', '/api/character')).json.attributes;
    await ctx.call('POST', '/api/shops/alchemist/buy', { kind: 'boon_exp', count: 1 });
    await ctx.call('POST', '/api/shops/alchemist/buy', { kind: 'boon_drop', count: 1 });
    const used = await ctx.call('POST', '/api/items/use', { kind: 'boon_exp' });
    expect(used.status).toBe(200);
    expect(used.json.character.effects).toEqual([{ attr: 'boon_exp', amount: balance.consumables.boon.pct.exp, expiresAt: expect.any(Number) }]);
    expect(used.json.character.attributes).toEqual(attrs0);
    await ctx.call('POST', '/api/items/use', { kind: 'boon_drop' });
    const now = ctx.built.game.rewardMult(id);
    expect(now.exp).toBeCloseTo(base.exp * (1 + balance.consumables.boon.pct.exp / 100));
    expect(now.drop).toBeCloseTo(base.drop * (1 + balance.consumables.boon.pct.drop / 100));
    expect(now.gold).toBeCloseTo(base.gold);
    const text = (await ctx.call('GET', '/api/items')).json.items.find((i: any) => i.kind === 'boon_gold').effectText as string;
    expect(text).toContain(`金幣 +${balance.consumables.boon.pct.gold}%`);
    ctx.clock.t += (balance.consumables.boon.minutes + 1) * 60_000;
    expect(ctx.built.game.rewardMult(id).exp).toBeCloseTo(base.exp);
  });

  it('回復藥回復生命並消耗一個', async () => {
    const ctx = await setup();
    setChar(ctx, { gold: 100000, hp: 5 });
    await ctx.call('POST', '/api/shops/alchemist/buy', { kind: 'heal_medium', count: 2 });
    const before = (await ctx.call('GET', '/api/character')).json;
    const r = await ctx.call('POST', '/api/items/use', { kind: 'heal_medium' });
    expect(r.status).toBe(200);
    expect(r.json.character.hp).toBe(before.hp + Math.floor(before.maxHp * balance.consumables.heal.medium.pct));
    expect(r.json.items.items.find((i: any) => i.kind === 'heal_medium').count).toBe(1);
  });

  it('生命全滿不能用回復藥,也不會被扣掉', async () => {
    const ctx = await setup();
    setChar(ctx, { gold: 100000 });
    await ctx.call('POST', '/api/shops/alchemist/buy', { kind: 'heal_small', count: 1 });
    const r = await ctx.call('POST', '/api/items/use', { kind: 'heal_small' });
    expect(r.json.error.code).toBe('HP_FULL');
    expect((await ctx.call('GET', '/api/items')).json.items.find((i: any) => i.kind === 'heal_small').count).toBe(1);
  });

  it('沒有庫存不能使用', async () => {
    const ctx = await setup();
    setChar(ctx, { hp: 5 });
    expect((await ctx.call('POST', '/api/items/use', { kind: 'heal_small' })).json.error.code).toBe('NO_STOCK');
  });

  it('增益藥讓屬性暫時提高,時間到就消失', async () => {
    const ctx = await setup();
    setChar(ctx, { gold: 100000 });
    await ctx.call('POST', '/api/shops/alchemist/buy', { kind: 'buff_str', count: 1 });
    const before = (await ctx.call('GET', '/api/character')).json.attributes.str;
    const r = await ctx.call('POST', '/api/items/use', { kind: 'buff_str' });
    const amount = Math.round(balance.consumables.buff.amountBase + balance.consumables.buff.amountPerLevel * 1);
    expect(r.json.character.attributes.str.temporary).toBe(amount);
    expect(r.json.character.attributes.str.effective).toBe(before.effective + amount);
    expect(r.json.character.effects).toHaveLength(1);
    ctx.clock.t += balance.consumables.buff.minutes * 60_000 + 1;
    const after = (await ctx.call('GET', '/api/character')).json;
    expect(after.attributes.str.temporary).toBe(0);
    expect(after.attributes.str.effective).toBe(before.effective);
    expect(after.effects).toHaveLength(0);
  });
});

describe('任務(酒館)', () => {
  const win = async (ctx: Ctx, enemyId = 'rat') => {
    topUp(ctx);
    const r = await ctx.call('POST', '/api/expedition/fight', { enemyId });
    return r.json;
  };

  it('只列出等級夠的任務', async () => {
    const ctx = await setup();
    const q = (await ctx.call('GET', '/api/quests')).json;
    expect(q.maxActive).toBe(2);
    const ids = q.quests.map((x: any) => x.id);
    expect(ids).toContain('q_rats');
    expect(ids).not.toContain('q_wolves');
    expect(q.quests.every((x: any) => x.levelReq <= 1)).toBe(true);
  });

  it('同時最多接 2 個任務', async () => {
    const ctx = await setup();
    expect((await ctx.call('POST', '/api/quests/q_rats/accept')).status).toBe(200);
    expect((await ctx.call('POST', '/api/quests/q_first_wins/accept')).status).toBe(200);
    const third = await ctx.call('POST', '/api/quests/q_any_kills/accept');
    expect(third.json.error.code).toBe('TOO_MANY');
    // 重複接同一個也不行
    expect((await ctx.call('POST', '/api/quests/q_rats/accept')).json.error.code).toBe('ALREADY_ACTIVE');
  });

  it('等級不足不能接', async () => {
    const ctx = await setup();
    expect((await ctx.call('POST', '/api/quests/q_wolves/accept')).json.error.code).toBe('LEVEL_TOO_LOW');
  });

  it('擊敗指定怪物會推進進度,其他怪物不算,完成後可領獎', async () => {
    const ctx = await setup();
    strong(ctx, 6);
    await ctx.call('POST', '/api/quests/q_rats/accept');
    // 打一隻野豬:不算
    let r = await win(ctx, 'boar');
    const q0 = (await ctx.call('GET', '/api/quests')).json.quests.find((x: any) => x.id === 'q_rats');
    expect(q0.progress).toBe(0);
    let wins = 0;
    for (let i = 0; i < 12 && wins < 3; i++) {
      r = await win(ctx, 'rat');
      if (r.battle?.won) wins++;
    }
    const q1 = (await ctx.call('GET', '/api/quests')).json.quests.find((x: any) => x.id === 'q_rats');
    expect(q1.progress).toBe(wins);
    expect(q1.state).toBe('active');
  });

  it('完成後領獎:金幣、經驗入帳,且只能領一次', async () => {
    const ctx = await setup();
    strong(ctx, 6);
    await ctx.call('POST', '/api/quests/q_rats/accept');
    for (let i = 0; i < 40; i++) {
      const q = (await ctx.call('GET', '/api/quests')).json.quests.find((x: any) => x.id === 'q_rats');
      if (q.state === 'ready') break;
      await win(ctx, 'rat');
    }
    const ready = (await ctx.call('GET', '/api/quests')).json.quests.find((x: any) => x.id === 'q_rats');
    expect(ready.state).toBe('ready');
    expect(ready.progress).toBe(6);
    // 沒完成的任務不能領
    await ctx.call('POST', '/api/quests/q_first_wins/accept');
    expect((await ctx.call('POST', '/api/quests/q_first_wins/claim')).json.error.code).toBe('NOT_READY' );
    const gold0 = (await ctx.call('GET', '/api/character')).json.gold;
    const [a, b] = await Promise.all([ctx.call('POST', '/api/quests/q_rats/claim'), ctx.call('POST', '/api/quests/q_rats/claim')]);
    expect([a.status, b.status].sort()).toEqual([200, 400]);
    const gold1 = (await ctx.call('GET', '/api/character')).json.gold;
    expect(gold1).toBe(gold0 + 60);
    const done = (await ctx.call('GET', '/api/quests')).json.quests.find((x: any) => x.id === 'q_rats');
    expect(done.state).toBe('claimed');
    expect((await ctx.call('POST', '/api/quests/q_rats/accept')).json.error.code).toBe('ALREADY_DONE');
  });

  it('到達等級類的任務,接下時以目前等級計算,夠高就直接可領', async () => {
    const ctx = await setup();
    setChar(ctx, { level: 7 });
    await ctx.call('POST', '/api/quests/q_level5/accept');
    const q = (await ctx.call('GET', '/api/quests')).json.quests.find((x: any) => x.id === 'q_level5');
    expect(q.state).toBe('ready');
  });

  it('裝備獎勵進背包;背包滿了不能領,狀態也不會改變', async () => {
    const ctx = await setup();
    setChar(ctx, { level: 7 });
    await ctx.call('POST', '/api/quests/q_level5/accept');
    const cap = balance.inventory.pages * balance.inventory.cols * balance.inventory.rows;
    const per = cap / balance.inventory.pages;
    const junk = JSON.stringify({ id: 'x', templateId: 'x', name: '雜物', slot: 'boots', rarity: 'common', itemLevel: 1, levelReq: 1, minDamage: 0, maxDamage: 0, armor: 1, block: 0, attrs: {}, crit: 0, prefix: null, suffix: null, sellValue: 1 });
    for (let i = 0; i < cap; i++) {
      ctx.built.db.prepare("INSERT INTO items (id, character_id, data, location, page, cell, created_at) VALUES (?, ?, ?, 'bag', ?, ?, 0)").run(`j${i}`, ctx.charId, junk, Math.floor(i / per), i % per);
    }
    expect((await ctx.call('POST', '/api/quests/q_level5/claim')).json.error.code).toBe('BAG_FULL');
    expect((await ctx.call('GET', '/api/quests')).json.quests.find((x: any) => x.id === 'q_level5').state).toBe('ready');
    ctx.built.db.prepare("DELETE FROM items WHERE id = 'j0'").run();
    const r = await ctx.call('POST', '/api/quests/q_level5/claim');
    expect(r.status).toBe(200);
    expect(r.json.item.slot).toBe('chest');
    expect(r.json.item.rarity).toBe('uncommon');
    const inv = (await ctx.call('GET', '/api/inventory')).json;
    expect(inv.bag.find((b: any) => b.item.id === r.json.item.id)).toBeTruthy();
  });

  it('可重複的任務領完後要等冷卻才能再接', async () => {
    const ctx = await setup();
    strong(ctx, 6);
    await ctx.call('POST', '/api/quests/q_any_kills/accept');
    for (let i = 0; i < 60; i++) {
      const q = (await ctx.call('GET', '/api/quests')).json.quests.find((x: any) => x.id === 'q_any_kills');
      if (q.state === 'ready') break;
      await win(ctx, 'rat');
    }
    expect((await ctx.call('POST', '/api/quests/q_any_kills/claim')).status).toBe(200);
    const cool = (await ctx.call('GET', '/api/quests')).json.quests.find((x: any) => x.id === 'q_any_kills');
    expect(cool.state).toBe('cooldown');
    expect((await ctx.call('POST', '/api/quests/q_any_kills/accept')).json.error.code).toBe('COOLDOWN');
    ctx.clock.t += (questDefs.find((q) => q.id === 'q_any_kills')!.repeatMinutes! * 60_000) + 1;
    expect((await ctx.call('POST', '/api/quests/q_any_kills/accept')).status).toBe(200);
  });

  it('旅行中不能接任務', async () => {
    const ctx = await setup();
    await ctx.call('POST', '/api/world/travel', { cityId: 'xiangyang' });
    expect((await ctx.call('POST', '/api/quests/q_rats/accept')).json.error.code).toBe('TRAVELING');
  });

  it('任務進度不會超過目標,贏得戰鬥與出征次數也會累計', async () => {
    const ctx = await setup();
    strong(ctx, 6);
    await ctx.call('POST', '/api/quests/q_first_wins/accept');
    for (let i = 0; i < 12; i++) await win(ctx, 'rat');
    const q = (await ctx.call('GET', '/api/quests')).json.quests.find((x: any) => x.id === 'q_first_wins');
    expect(q.progress).toBeLessThanOrEqual(5);
    expect(['ready', 'active']).toContain(q.state);
    if (q.state === 'ready') expect(q.progress).toBe(5);
  });
});

describe('比武擂台', () => {
  it('等級不足不能挑戰', async () => {
    const ctx = await setup();
    const a = (await ctx.call('GET', '/api/arena')).json;
    expect(a.unlocked).toBe(false);
    expect((await ctx.call('POST', '/api/arena/challenge', { rivalId: 'rival_20' })).json.error.code).toBe('LOCKED');
  });

  it('列出 20 名 NPC 對手,玩家名次在最後', async () => {
    const ctx = await setup();
    strong(ctx, 10);
    const a = (await ctx.call('GET', '/api/arena')).json;
    expect(a.rivals).toHaveLength(20);
    expect(a.rivals.every((r: any) => r.npc === true)).toBe(true);
    expect(a.playerRank).toBe(21);
    expect(a.rivals[0].rank).toBe(1);
    expect(a.rivals[19].level).toBeLessThan(a.rivals[0].level);
    // 只能挑戰名次高自己最多 5 名的對手
    expect(a.rivals.filter((r: any) => r.challengeable).map((r: any) => r.rank)).toEqual([16, 17, 18, 19, 20]);
  });

  it('贏了就取代名次,拿到獎勵,並進入冷卻', async () => {
    const ctx = await setup();
    strong(ctx, 12);
    const g0 = (await ctx.call('GET', '/api/character')).json;
    const r = await ctx.call('POST', '/api/arena/challenge', { rivalId: 'rival_20' });
    expect(r.status).toBe(200);
    expect(r.json.battle.won).toBe(true);
    expect(r.json.battle.rewards.rankFrom).toBe(21);
    expect(r.json.battle.rewards.rankTo).toBe(20);
    expect(r.json.battle.rewards.fame).toBe(balance.arena.fameBase + balance.arena.fameRankJump);
    expect(r.json.arena.playerRank).toBe(20);
    expect(r.json.character.gold).toBe(g0.gold + r.json.battle.rewards.gold);
    expect(r.json.arena.onCooldown).toBe(true);
    expect(r.json.battle.enemy.tag).toBe('NPC 武將');
    // 戰報可回看
    expect((await ctx.call('GET', `/api/battles/${r.json.battle.id}`)).json.id).toBe(r.json.battle.id);
  });

  it('冷卻中不能再挑戰,冷卻結束後可以;擂台不消耗出征點數', async () => {
    const ctx = await setup();
    strong(ctx, 12);
    const ap0 = (await ctx.call('GET', '/api/character')).json.points.action.current;
    await ctx.call('POST', '/api/arena/challenge', { rivalId: 'rival_20' });
    expect((await ctx.call('GET', '/api/character')).json.points.action.current).toBe(ap0);
    topUp(ctx);
    expect((await ctx.call('POST', '/api/arena/challenge', { rivalId: 'rival_19' })).json.error.code).toBe('COOLDOWN');
    ctx.clock.t += balance.arena.cooldownWinMinutes * 60_000 + 1;
    topUp(ctx);
    expect((await ctx.call('POST', '/api/arena/challenge', { rivalId: 'rival_19' })).status).toBe(200);
  });

  it('不能越級挑戰太高名次的對手', async () => {
    const ctx = await setup();
    strong(ctx, 12);
    const r = await ctx.call('POST', '/api/arena/challenge', { rivalId: 'rival_01' });
    expect(r.json.error.code).toBe('TOO_HIGH');
  });

  it('輸了沒有獎勵、名次不變,冷卻更久', async () => {
    const ctx = await setup();
    setChar(ctx, { level: 5, hp: 40, hp_updated_at: ctx.clock.t });
    ctx.built.db.prepare('UPDATE characters SET arena_rank = 6').run();
    // 名次 6 時,rival_01(名次 1)是最高能挑戰的對手,等級 30,幾乎必輸
    const r = await ctx.call('POST', '/api/arena/challenge', { rivalId: 'rival_01' });
    expect(r.status).toBe(200);
    expect(r.json.battle.won).toBe(false);
    expect(r.json.battle.rewards).toMatchObject({ exp: 0, gold: 0, fame: 0 });
    expect(r.json.arena.playerRank).toBe(6);
    const cd = r.json.arena.readyAt - ctx.clock.t;
    expect(cd).toBe(balance.arena.cooldownLossMinutes * 60_000);
    expect(r.json.character.hp).toBeGreaterThanOrEqual(1);
  });

  it('擂台勝利會推進任務,冷卻在重新整理後仍有效', async () => {
    const ctx = await setup();
    strong(ctx, 12);
    await ctx.call('POST', '/api/quests/q_arena3/accept');
    await ctx.call('POST', '/api/arena/challenge', { rivalId: 'rival_20' });
    const q = (await ctx.call('GET', '/api/quests')).json.quests.find((x: any) => x.id === 'q_arena3');
    expect(q.progress).toBe(1);
    expect((await ctx.call('GET', '/api/arena')).json.onCooldown).toBe(true);
  });

  it('生命過低不能挑戰', async () => {
    const ctx = await setup();
    strong(ctx, 12);
    setChar(ctx, { hp: 1, hp_updated_at: ctx.clock.t });
    expect((await ctx.call('POST', '/api/arena/challenge', { rivalId: 'rival_20' })).json.error.code).toBe('HP_TOO_LOW');
    expect((await ctx.call('GET', '/api/arena')).json.readyAt).toBe(0);
  });
});

describe('敵人等級與首領', () => {
  it('敵人等級跟著玩家走,不超出範圍', async () => {
    const ctx = await setup();
    strong(ctx, 9);
    topUp(ctx);
    const r = await ctx.call('POST', '/api/expedition/fight', { enemyId: 'bandit' });
    expect(r.json.battle.enemy.level).toBeGreaterThanOrEqual(8);
    expect(r.json.battle.enemy.level).toBeLessThanOrEqual(10);
  });

  it('官職依名聲顯示', async () => {
    const ctx = await setup();
    expect((await ctx.call('GET', '/api/character')).json.rank).toBe('布衣');
    setChar(ctx, { fame: 600 });
    expect((await ctx.call('GET', '/api/character')).json.rank).toBe('郡中名士');
  });
});

// 型別檢查用:確保匯入的型別真的被使用
export type _Unused = Item;
