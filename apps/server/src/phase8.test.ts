import { afterEach, describe, expect, it } from 'vitest';
import { MAX_TACTICS, respecCost, skillPointsAt, type BalanceConfig } from '@sgz/core';
import { balance, classById, mercSkillOrder, skillTree } from '@sgz/data';
import { buildApp, type BuiltApp } from './app';

interface Player {
  token: string;
  id: string;
  call: (method: 'GET' | 'POST', url: string, body?: unknown, headers?: Record<string, string>) => Promise<{ status: number; json: any }>;
}
interface World {
  built: BuiltApp;
  clock: { t: number };
  p: Player;
  set: (cols: Record<string, number | string | null>) => void;
}

const open: BuiltApp[] = [];
afterEach(async () => {
  while (open.length) await open.pop()!.close().catch(() => {});
});

async function world(config: BalanceConfig = balance): Promise<World> {
  const clock = { t: 1_700_000_000_000 };
  let seed = 8000;
  const built = await buildApp({ dbPath: ':memory:', config, clock: () => clock.t, seedSource: () => ++seed });
  open.push(built);
  const p = { token: '', id: '' } as Player;
  p.call = async (method, url, body, headers = {}) => {
    const res = await built.app.inject({ method, url, payload: body as never, headers: { ...(p.token ? { authorization: `Bearer ${p.token}` } : {}), ...headers } });
    return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : null };
  };
  const reg = await p.call('POST', '/api/auth/register', { username: 'skiller', password: 'secret123' });
  p.token = reg.json.token;
  p.id = (await p.call('POST', '/api/character', { name: '趙雲', gender: 'male', avatar: 0 })).json.id;
  const set = (cols: Record<string, number | string | null>) => {
    const sets = Object.keys(cols).map((k) => `${k} = ?`).join(', ');
    built.db.prepare(`UPDATE characters SET ${sets} WHERE id = ?`).run(...(Object.values(cols) as never[]), p.id);
  };
  set({ level: 12, gold: 1_000_000 });
  return { built, clock, p, set };
}

const skills = async (w: World) => (await w.p.call('GET', '/api/skills')).json;
const choose = (w: World, classId: string) => w.p.call('POST', '/api/skills/class', { classId });
const learn = (w: World, skillId: string) => w.p.call('POST', '/api/skills/learn', { skillId });
const tactics = (w: World, kind: string, ownerId: string, rules: unknown) => w.p.call('POST', '/api/skills/tactics', { kind, ownerId, rules });

describe('職業', () => {
  it('一開始沒有職業;列出所有職業與是否能選', async () => {
    const w = await world();
    const v = await skills(w);
    expect(v.class).toBeNull();
    expect(v.classes.length).toBeGreaterThanOrEqual(15);
    expect(v.classes.find((c: any) => c.id === 'wu').canChoose).toBe(true);
    expect(v.classes.find((c: any) => c.id === 'wu_hu').canChoose).toBe(false);
    expect(v.classes.find((c: any) => c.id === 'wu_hu').block).toContain('需要等級');
    expect(v.maxSp).toBe(0);
    expect(v.points.total).toBe(skillPointsAt(12, balance));
  });

  it('選本職要 8 級;選了就不能再選另一個本職', async () => {
    const w = await world();
    w.set({ level: 7 });
    expect((await choose(w, 'wu')).json.error.code).toBe('LEVEL_TOO_LOW');
    w.set({ level: 8 });
    const r = await choose(w, 'wu');
    expect(r.status).toBe(200);
    expect(r.json.skills.class).toMatchObject({ id: 'wu', name: '武人' });
    expect(r.json.skills.maxSp).toBeGreaterThan(0);
    expect((await choose(w, 'fang')).json.error.code).toBe('HAS_CLASS');
    expect((await choose(w, 'nonsense')).status).toBe(404);
  });

  it('轉職:要先有對應的本職、等級夠;轉職後路線與氣力改變', async () => {
    const w = await world();
    expect((await choose(w, 'wu_hu')).json.error.code).toBe('LEVEL_TOO_LOW');
    w.set({ level: 20 });
    expect((await choose(w, 'wu_hu')).json.error.code).toBe('WRONG_PARENT');
    await choose(w, 'fang');
    expect((await choose(w, 'wu_hu')).json.error.code).toBe('WRONG_PARENT');
    const w2 = await world();
    w2.set({ level: 20 });
    await choose(w2, 'wu');
    const sp0 = (await skills(w2)).maxSp;
    const r = await choose(w2, 'wu_hu');
    expect(r.status).toBe(200);
    expect(r.json.skills.class.id).toBe('wu_hu');
    expect(r.json.skills.class.role).toBe('tank');
    expect(r.json.skills.maxSp).toBeGreaterThan(sp0);
    w2.set({ level: 25 });
    expect((await choose(w2, 'wu_xian')).json.error.code).toBe('WRONG_PARENT');
  });
});

describe('技能樹', () => {
  it('要先有職業;前置技能、技能點、路線都會檢查', async () => {
    const w = await world();
    expect((await learn(w, 'w1')).json.error.code).toBe('NO_CLASS');
    await choose(w, 'wu');
    expect((await learn(w, 'w6')).json.error.code).toBe('NEED_PREREQ');
    expect((await learn(w, 'f1')).json.error.code).toBe('WRONG_CLASS');
    expect((await learn(w, 'nonsense')).status).toBe(404);
    const r = await learn(w, 'w1');
    expect(r.status).toBe(200);
    expect(r.json.skills.points.spent).toBe(skillTree.w1!.cost);
    expect(r.json.skills.skills.find((s: any) => s.id === 'w1')).toMatchObject({ learned: true, canLearn: false });
    expect((await learn(w, 'w1')).json.error.code).toBe('ALREADY');
  });

  it('技能點用完就不能再學;升級會多點數', async () => {
    const w = await world();
    w.set({ level: 5 });
    await choose(w, 'wu').catch(() => {});
    w.set({ level: 8 });
    await choose(w, 'wu');
    // 8 級有 4 點
    expect((await learn(w, 'w1')).status).toBe(200);
    expect((await learn(w, 'w2')).status).toBe(200);
    expect((await learn(w, 'w3')).status).toBe(200);
    expect((await learn(w, 'w4')).status).toBe(200);
    expect((await learn(w, 'w5')).json.error.code).toBe('NO_POINTS');
    w.set({ level: 9 });
    expect((await learn(w, 'w5')).status).toBe(200);
  });

  it('洗點:花金幣、忘掉所有技能、清掉自訂戰術;沒學過就不用洗', async () => {
    const w = await world();
    await choose(w, 'wu');
    expect((await w.p.call('POST', '/api/skills/respec')).json.error.code).toBe('NOTHING');
    await learn(w, 'w1');
    await tactics(w, 'char', '', [{ cond: 'always', value: 0, skill: 'w1' }]);
    const g0 = (await w.p.call('GET', '/api/character')).json.gold;
    const r = await w.p.call('POST', '/api/skills/respec');
    expect(r.status).toBe(200);
    expect(r.json.character.gold).toBe(g0 - respecCost(12, balance));
    expect(r.json.skills.points.spent).toBe(0);
    expect(r.json.skills.tactics.custom).toBe(false);
    w.set({ gold: 5 });
    await learn(w, 'w1');
    expect((await w.p.call('POST', '/api/skills/respec')).json.error.code).toBe('NOT_ENOUGH_GOLD');
  });

  it('轉職後別條路線的技能暫時失效;同一個冪等鍵只學一次', async () => {
    const w = await world();
    w.set({ level: 30 });
    await choose(w, 'wu');
    for (const id of ['w1', 'w4', 'w5']) await learn(w, id);
    await choose(w, 'wu_hu');
    await learn(w, 't1');
    const v = await skills(w);
    expect(v.skills.find((s: any) => s.id === 't1').active).toBe(true);
    const h = { 'idempotency-key': 'learn-1' };
    const a = await w.p.call('POST', '/api/skills/learn', { skillId: 't3' }, h);
    const b = await w.p.call('POST', '/api/skills/learn', { skillId: 't3' }, h);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    const learned = w.built.db.prepare("SELECT COUNT(*) AS n FROM learned_skills WHERE skill_id = 't3'").get() as { n: number };
    expect(learned.n).toBe(1);
  });
});

describe('戰術', () => {
  it('沒有自訂就用預設;預設只包含學過的技能', async () => {
    const w = await world();
    await choose(w, 'wu');
    for (const id of ['w1', 'w5']) await learn(w, id);
    const t = (await skills(w)).tactics;
    expect(t.custom).toBe(false);
    expect(t.rules.length).toBeGreaterThan(0);
    for (const r of t.rules) expect(['w1', 'w5']).toContain(r.skill);
  });

  it('自訂戰術:存起來、重新讀取還在、可以還原;格式與技能會被檢查', async () => {
    const w = await world();
    await choose(w, 'wu');
    for (const id of ['w1', 'w5']) await learn(w, id);
    const rules = [{ cond: 'self_hp_le', value: 30, skill: 'w5' }, { cond: 'always', value: 0, skill: 'w1' }];
    expect((await tactics(w, 'char', '', rules)).status).toBe(200);
    expect((await skills(w)).tactics).toEqual({ rules, custom: true });
    expect((await tactics(w, 'char', '', [{ cond: 'always', value: 0, skill: 'w2' }])).json.error.code).toBe('BAD_SKILL');
    expect((await tactics(w, 'char', '', [{ cond: 'nope', value: 0, skill: 'w1' }])).json.error.code).toBe('BAD_RULES');
    expect((await tactics(w, 'char', '', Array.from({ length: MAX_TACTICS + 1 }, () => rules[1]))).json.error.code).toBe('BAD_RULES');
    expect((await tactics(w, 'char', '', 'x')).json.error.code).toBe('BAD_RULES');
    expect((await tactics(w, 'foo', '', [])).json.error.code).toBe('BAD_KIND');
    // 空的戰術也是合法的(代表只普通攻擊)
    expect((await tactics(w, 'char', '', [])).status).toBe(200);
    expect((await skills(w)).tactics).toEqual({ rules: [], custom: true });
    expect((await w.p.call('POST', '/api/skills/tactics/reset', { kind: 'char' })).status).toBe(200);
    expect((await skills(w)).tactics.custom).toBe(false);
  });

  it('數值會被限制在合理範圍內', async () => {
    const w = await world();
    await choose(w, 'wu');
    await learn(w, 'w1');
    await learn(w, 'w5');
    await tactics(w, 'char', '', [{ cond: 'self_hp_le', value: 9999, skill: 'w5' }]);
    expect((await skills(w)).tactics.rules[0].value).toBe(100);
  });

  it('部將依等級自動學會技能,可以設定戰術,不能用還沒學會的技能', async () => {
    const w = await world();
    w.built.db.prepare("INSERT INTO mercenaries (id, character_id, name, role, level, exp, priority, recruited_at, grade) VALUES ('m1', ?, '老兵', 'tank', 12, 0, 'random', 1, 'B')").run(w.p.id);
    const v = await skills(w);
    const m = v.mercs.find((x: any) => x.id === 'm1');
    expect(m.skills).toEqual(mercSkillOrder.tank.slice(0, Math.floor(12 / balance.skills.mercUnlockEvery)));
    expect(m.custom).toBe(false);
    expect(m.nextUnlock).toBe(mercSkillOrder.tank[m.skills.length]);
    expect((await tactics(w, 'merc', 'm1', [{ cond: 'always', value: 0, skill: mercSkillOrder.tank[5] }])).json.error.code).toBe('BAD_SKILL');
    expect((await tactics(w, 'merc', 'ghost', [])).status).toBe(404);
    const ok = await tactics(w, 'merc', 'm1', [{ cond: 'self_hp_le', value: 50, skill: 't1' }, { cond: 'always', value: 0, skill: 'w1' }]);
    expect(ok.status).toBe(200);
    expect(ok.json.skills.mercs.find((x: any) => x.id === 'm1').custom).toBe(true);
    // 升級後學到新的技能
    w.built.db.prepare("UPDATE mercenaries SET level = 30 WHERE id = 'm1'").run();
    expect((await skills(w)).mercs[0].skills.length).toBe(Math.floor(30 / balance.skills.mercUnlockEvery));
    expect((await w.p.call('POST', '/api/skills/tactics/reset', { kind: 'merc', ownerId: 'm1' })).status).toBe(200);
    expect((await skills(w)).mercs[0].custom).toBe(false);
  });

  it('不能動別人的部將', async () => {
    const w = await world();
    w.built.db.prepare("INSERT INTO accounts (id, username, salt, pass_hash, created_at) VALUES ('a2', 'other', 's', 'h', 1)").run();
    w.built.db
      .prepare("INSERT INTO characters (id, account_id, name, gender, avatar, level, exp, gold, jade, fame, hp, hp_updated_at, exp_points, exp_points_updated_at, city_id, created_at) VALUES ('c2', 'a2', '別人', 'male', 1, 10, 0, 0, 0, 0, 100, 0, 20, 0, 'xinye', 1)")
      .run();
    w.built.db.prepare("INSERT INTO mercenaries (id, character_id, name, role, level, exp, priority, recruited_at, grade) VALUES ('m9', 'c2', '別人的兵', 'tank', 12, 0, 'random', 1, 'B')").run();
    expect((await tactics(w, 'merc', 'm9', [])).status).toBe(404);
  });
});

describe('戰鬥整合', () => {
  const hero = (w: World) => {
    w.set({ level: 14, t_str: 200, t_dex: 200, t_agi: 200, t_con: 200, hp: 99999, hp_updated_at: w.clock.t, dungeon_points: 6, dungeon_points_updated_at: w.clock.t });
    w.built.db.prepare("UPDATE items SET data = json_set(data, '$.minDamage', 400, '$.maxDamage', 500, '$.armor', 400) WHERE character_id = ? AND location = 'equip' AND slot = 'weapon'").run(w.p.id);
  };

  it('有職業與技能的玩家在關隘裡會用技能,戰報有技能名稱', async () => {
    const w = await world();
    hero(w);
    await choose(w, 'wu');
    await learn(w, 'w1');
    await w.p.call('POST', '/api/dungeons/enter', { dungeonId: 'cao_tomb', mercIds: [], priority: 'weakest' });
    const r = await w.p.call('POST', '/api/dungeons/fight');
    expect(r.status).toBe(200);
    const text = (r.json.battle.rounds as Array<{ lines: string[] }>).flatMap((x) => x.lines).join('\n');
    expect(text).toContain('痛擊');
  });

  it('沒有職業的玩家不會用技能(維持原本的行為)', async () => {
    const w = await world();
    hero(w);
    await w.p.call('POST', '/api/dungeons/enter', { dungeonId: 'cao_tomb', mercIds: [], priority: 'weakest' });
    const r = await w.p.call('POST', '/api/dungeons/fight');
    const text = (r.json.battle.rounds as Array<{ lines: string[] }>).flatMap((x) => x.lines).join('\n');
    expect(text).not.toContain('使出');
  });

  it('部將在關隘裡也會用技能', async () => {
    const w = await world();
    hero(w);
    w.built.db.prepare("INSERT INTO mercenaries (id, character_id, name, role, level, exp, priority, recruited_at, grade) VALUES ('m1', ?, '老兵', 'dps', 15, 0, 'weakest', 1, 'B')").run(w.p.id);
    await w.p.call('POST', '/api/dungeons/enter', { dungeonId: 'cao_tomb', mercIds: ['m1'], priority: 'weakest' });
    const r = await w.p.call('POST', '/api/dungeons/fight');
    expect(r.status).toBe(200);
    const text = (r.json.battle.rounds as Array<{ lines: string[] }>).flatMap((x) => x.lines).join('\n');
    expect(text).toContain('使出');
  });

  it('戰報可以回看,內容不變', async () => {
    const w = await world();
    hero(w);
    await choose(w, 'wu');
    await learn(w, 'w1');
    await w.p.call('POST', '/api/dungeons/enter', { dungeonId: 'cao_tomb', mercIds: [], priority: 'weakest' });
    const r = await w.p.call('POST', '/api/dungeons/fight');
    const again = await w.p.call('GET', `/api/battles/${r.json.battle.id}`);
    expect(again.json).toEqual(r.json.battle);
  });
});

describe('資料庫', () => {
  it('職業欄位預設為空;migration 到第 9 版', async () => {
    const w = await world();
    expect(classById.get('wu')).toBeTruthy();
    const v = w.built.db.prepare('SELECT version FROM schema_migrations ORDER BY version').all() as Array<{ version: number }>;
    expect(v.at(-1)!.version).toBe(15);
    expect((w.built.db.prepare('SELECT class_id FROM characters WHERE id = ?').get(w.p.id) as { class_id: string | null }).class_id).toBeNull();
  });
});
