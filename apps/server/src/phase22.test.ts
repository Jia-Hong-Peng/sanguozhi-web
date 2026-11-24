import { afterEach, describe, expect, it } from 'vitest';
import { buildEnemyUnit, type BalanceConfig, type Mercenary, type PartyUnit } from '@sgz/core';
import { balance, traitOfFigure } from '@sgz/data';
import { buildApp, type BuiltApp } from './app';

interface Player {
  token: string;
  id: string;
  name: string;
  call: (method: 'GET' | 'POST', url: string, body?: unknown) => Promise<{ status: number; json: any }>;
}
interface World {
  built: BuiltApp;
  cfg: BalanceConfig;
  clock: { t: number };
  join: (name: string) => Promise<Player>;
}

const open: BuiltApp[] = [];
afterEach(async () => {
  while (open.length) await open.pop()!.close().catch(() => {});
});

const H = 3_600_000;

async function world(over: Partial<BalanceConfig> = {}): Promise<World> {
  const cfg = { ...balance, ...over } as BalanceConfig;
  const clock = { t: 1_700_000_000_000 };
  let seed = 6600;
  const built = await buildApp({ dbPath: ':memory:', config: cfg, clock: () => clock.t, seedSource: () => ++seed, npc: false });
  open.push(built);
  let n = 0;
  const join = async (name: string): Promise<Player> => {
    n++;
    const p = { token: '', id: '', name } as Player;
    p.call = async (method, url, body) => {
      const res = await built.app.inject({ method, url, payload: body as never, headers: p.token ? { authorization: `Bearer ${p.token}` } : {} });
      return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : null };
    };
    const reg = await p.call('POST', '/api/auth/register', { username: `user${n}`, password: 'secret123' });
    p.token = reg.json.token;
    p.id = (await p.call('POST', '/api/character', { name, gender: 'male', avatar: n % 12 })).json.id;
    built.db.prepare('UPDATE characters SET level = 30 WHERE id = ?').run(p.id);
    return p;
  };
  return { built, cfg, clock, join };
}

const goto = (w: World, year: number, month: number) => {
  const epoch = Number((w.built.db.prepare("SELECT value FROM meta WHERE key = 'world_epoch'").get() as any).value);
  const day = (w.cfg.calendar.realHoursPerGameDay * H) / w.cfg.gameSpeed;
  w.clock.t = epoch + ((year - w.cfg.calendar.startYear) * 360 + (month - 1) * 30) * day + day / 2;
};
const setBond = (w: World, p: Player, fig: string, points: number) =>
  w.built.db.prepare('INSERT INTO bonds (character_id, figure_id, points, day_key, day_gain, met_at) VALUES (?, ?, ?, -1, 0, 0) ON CONFLICT(character_id, figure_id) DO UPDATE SET points = excluded.points').run(p.id, fig, points);
const gameHours = (w: World, h: number) => (h * H) / w.cfg.gameSpeed;
const view = async (p: Player) => (await p.call('GET', '/api/prospects')).json;
const train = (p: Player, id: string, role: string, mentorId: string | null) => p.call('POST', `/api/prospects/${id}/train`, { role, mentorId });
const finish = (p: Player, id: string) => p.call('POST', `/api/prospects/${id}/finish`);
const mercs = (w: World, p: Player) => w.built.db.prepare('SELECT * FROM mercenaries WHERE character_id = ? ORDER BY recruited_at, id').all(p.id) as any[];
const P = balance.prospects;
const TIER2 = balance.bonds.tiers[1]!;
const TIER3 = balance.bonds.tiers[2]!;

describe('發現可造之材', () => {
  it('打贏首領、通關關隘、參戰獲勝時依機率發現;機率 0 不會、機率 1 一定會;最多保留 2 名', async () => {
    const never = await world({ prospects: { ...P, find: { boss: 0, dungeon: 0, war: 0, encounter: 0 } } });
    const a = await never.join('甲君');
    never.built.game.run(a.id, undefined, () => {
      never.built.game.events.emit({ type: 'DungeonCompleted', characterId: a.id, dungeonId: 'cao_tomb' });
      return {};
    });
    expect((await view(a)).prospects).toHaveLength(0);

    const w = await world({ prospects: { ...P, find: { boss: 1, dungeon: 1, war: 1, encounter: 1 } } });
    const b = await w.join('乙君');
    const emit = (e: any) => w.built.game.run(b.id, undefined, () => (w.built.game.events.emit(e), {}));
    emit({ type: 'MonsterDefeated', characterId: b.id, enemyId: 'x', boss: false });
    expect((await view(b)).prospects).toHaveLength(0);
    emit({ type: 'MonsterDefeated', characterId: b.id, enemyId: 'x', boss: true });
    emit({ type: 'BattleWon', characterId: b.id, source: 'expedition' });
    expect((await view(b)).prospects).toHaveLength(1);
    emit({ type: 'BattleWon', characterId: b.id, source: 'war' });
    emit({ type: 'DungeonCompleted', characterId: b.id, dungeonId: 'cao_tomb' });
    const v = await view(b);
    expect(v.prospects).toHaveLength(P.maxHeld);
    expect(v.prospects.map((x: any) => x.status)).toEqual(['found', 'found']);
    expect(v.prospects.map((x: any) => x.foundText).sort()).toEqual(['參戰獲勝後', '擊敗首領後']);
  });

  it('還不能帶部將的等級不會發現', async () => {
    const w = await world({ prospects: { ...P, find: { boss: 1, dungeon: 1, war: 1, encounter: 1 } } });
    const a = await w.join('甲君');
    w.built.db.prepare('UPDATE characters SET level = ? WHERE id = ?').run(w.cfg.mercenary.minLevel - 1, a.id);
    w.built.game.run(a.id, undefined, () => (w.built.game.events.emit({ type: 'DungeonCompleted', characterId: a.id, dungeonId: 'cao_tomb' }), {}));
    expect((await view(a)).prospects).toHaveLength(0);
  });
});

describe('培養與出師', () => {
  it('自己帶:選職位、等 24 遊戲小時、出師成為部將;沒有名師也沒有特技', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const id = w.built.prospects.grant(a.id)!;
    expect((await train(a, id, 'wizard', null)).status).toBe(400);
    const t = await train(a, id, 'tank', null);
    expect(t.status).toBe(200);
    expect(t.json.prospects.prospects[0]).toMatchObject({ status: 'training', roleName: '盾兵', mentorName: null, ready: false });
    expect((await finish(a, id)).json.error.code).toBe('NOT_READY');
    w.clock.t += gameHours(w, P.trainHours) + 1000;
    expect((await view(a)).prospects[0].ready).toBe(true);
    const f = await finish(a, id);
    expect(f.status).toBe(200);
    expect(f.json.result).toMatchObject({ roleName: '盾兵', level: 30 - P.levelGap, mentorName: null, trait: null });
    expect(['C', 'B', 'A', 'S']).toContain(f.json.result.grade);
    const ms = mercs(w, a);
    expect(ms).toHaveLength(1);
    expect(ms[0]).toMatchObject({ role: 'tank', mentor: null, trait_id: null, grade: f.json.result.grade });
    expect(f.json.prospects.prospects).toHaveLength(0);
    expect(f.json.mercenaries.roster).toHaveLength(1);
    expect((await finish(a, id)).status).toBe(404);
  });

  it('同時只能培養 1 名;可以放棄', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const x = w.built.prospects.grant(a.id)!;
    const y = w.built.prospects.grant(a.id)!;
    expect(w.built.prospects.grant(a.id)).toBeNull();
    expect((await train(a, x, 'dps', null)).status).toBe(200);
    expect((await train(a, y, 'dps', null)).json.error.code).toBe('BUSY');
    expect((await train(a, x, 'dps', null)).json.error.code).toBe('ALREADY');
    expect((await a.call('POST', `/api/prospects/${x}/dismiss`)).status).toBe(200);
    expect((await train(a, y, 'dps', null)).status).toBe(200);
    expect((await a.call('POST', `/api/prospects/${x}/dismiss`)).status).toBe(404);
  });

  it('名師:交情要到相熟、他還在場;同一位名師同時只帶 1 名,帶完有冷卻', async () => {
    const w = await world({ prospects: { ...P, maxTraining: 2 } });
    const a = await w.join('甲君');
    goto(w, 185, 1);
    const x = w.built.prospects.grant(a.id)!;
    const y = w.built.prospects.grant(a.id)!;
    setBond(w, a, 'luzhi', TIER2 - 1);
    expect((await train(a, x, 'support', 'luzhi')).json.error.code).toBe('BOND_LOW');
    expect((await view(a)).mentors).toHaveLength(0);
    setBond(w, a, 'luzhi', TIER2);
    const v = await view(a);
    expect(v.mentors).toHaveLength(1);
    expect(v.mentors[0]).toMatchObject({ id: 'luzhi', kind: 'low', close: false, busyUntil: 0 });
    expect(v.mentors[0].trait.chance).toBe(P.inherit.teachable);
    expect((await train(a, x, 'support', 'nobody')).status).toBe(404);
    expect((await train(a, x, 'support', 'luzhi')).status).toBe(200);
    expect((await train(a, y, 'support', 'luzhi')).json.error.code).toBe('MENTOR_BUSY');

    w.clock.t += gameHours(w, P.trainHours) + 1000;
    const f = await finish(a, x);
    expect(f.json.result.mentorName).toBe('盧植');
    expect(mercs(w, a)[0].mentor).toBe('luzhi');
    // 冷卻中
    expect((await train(a, y, 'support', 'luzhi')).json.error.code).toBe('MENTOR_BUSY');
    expect((await view(a)).mentors[0].busyUntil).toBeGreaterThan(w.clock.t);
    w.clock.t += gameHours(w, P.mentorCooldownDays * 24) + 1000;
    expect((await train(a, y, 'support', 'luzhi')).status).toBe(200);
    expect((w.built.db.prepare("SELECT COUNT(*) AS n FROM chronicle WHERE kind = 'pupil'").get() as any).n).toBe(1);
  });

  it('退場的人不能當名師', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goto(w, 197, 1);
    setBond(w, a, 'luzhi', 100);
    const x = w.built.prospects.grant(a.id)!;
    expect((await train(a, x, 'support', 'luzhi')).json.error.code).toBe('GONE');
  });

  it('師承:機率是 1 時一定學到名師的招牌特技,是 0 時學不到;獨門的也能繼承', async () => {
    const run = async (chance: number, fig: string, year: number) => {
      const w = await world({ prospects: { ...P, inherit: { teachable: chance, signature: chance, closeMult: 1 } } });
      const a = await w.join('甲君');
      goto(w, year, 1);
      w.built.db.prepare('UPDATE characters SET fame = 99999 WHERE id = ?').run(a.id);
      setBond(w, a, fig, TIER3);
      const x = w.built.prospects.grant(a.id)!;
      expect((await train(a, x, 'dps', fig)).status).toBe(200);
      w.clock.t += gameHours(w, P.trainHours) + 1000;
      const f = await finish(a, x);
      return { f, row: mercs(w, a)[0], w, a };
    };
    const yes = await run(1, 'luzhi', 185);
    expect(yes.row.trait_id).toBe(traitOfFigure('luzhi')!.id);
    expect(yes.f.json.result.trait.name).toBe(traitOfFigure('luzhi')!.name);
    expect(yes.f.json.mercenaries.roster[0]).toMatchObject({ mentorName: '盧植', trait: { name: traitOfFigure('luzhi')!.name } });
    const no = await run(0, 'luzhi', 185);
    expect(no.row.trait_id).toBeNull();
    const sig = await run(1, 'caocao', 197);
    expect(sig.row.trait_id).toBe('ts_caocao');
    expect(traitOfFigure('caocao')!.teachable).toBe(false);
  });

  it('部將已滿時不能出師,門生會留著', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const x = w.built.prospects.grant(a.id)!;
    await train(a, x, 'dps', null);
    w.clock.t += gameHours(w, P.trainHours) + 1000;
    const ins = w.built.db.prepare("INSERT INTO mercenaries (id, character_id, name, role, level, exp, priority, recruited_at, grade) VALUES (?, ?, 'x', 'dps', 1, 0, 'weakest', 0, 'B')");
    for (let i = 0; i < w.cfg.mercenary.maxRoster; i++) ins.run(`m${i}`, a.id);
    expect((await finish(a, x)).json.error.code).toBe('ROSTER_FULL');
    expect((await view(a)).prospects).toHaveLength(1);
  });
});

describe('師門與連鎖', () => {
  const base = (w: World): PartyUnit => buildEnemyUnit({ name: 'x', role: 'dps', hp: 1, dmg: 1, armor: 1 }, 20, w.cfg);
  const merc = (over: Partial<Mercenary>): Mercenary => ({ id: 'm', name: '門生', role: 'dps', level: 20, exp: 0, priority: 'weakest', grade: 'B', ...over });

  it('玩家向誰拜過師就屬於誰的師門;門生屬於名師的師門;知交時連鎖機率較高', async () => {
    const w = await world();
    const a = await w.join('甲君');
    expect(w.built.classes.playerUnit(a.id, base(w)).schools).toBeUndefined();
    w.built.db.prepare("INSERT INTO character_traits (character_id, trait_id, source_figure, learned_at, slot) VALUES (?, 'tr_plan', 'luzhi', 0, NULL)").run(a.id);
    setBond(w, a, 'luzhi', TIER2);
    expect(w.built.classes.playerUnit(a.id, base(w)).schools).toEqual([{ id: 'luzhi', chance: w.cfg.chain.chance }]);
    setBond(w, a, 'luzhi', TIER3);
    expect(w.built.classes.playerUnit(a.id, base(w)).schools).toEqual([{ id: 'luzhi', chance: w.cfg.chain.closeChance }]);
    expect(w.built.classes.mercUnit(merc({ mentor: 'luzhi' }), base(w), a.id).schools).toEqual([{ id: 'luzhi', chance: w.cfg.chain.closeChance }]);
    expect(w.built.classes.mercUnit(merc({}), base(w), a.id).schools).toBeUndefined();
  });

  it('門生繼承的特技會套在戰鬥單位上;NPC 替身(沒有主人)不套', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const m = merc({ mentor: 'xuhuang', traitId: 'tr_keen' });
    expect(w.built.classes.mercUnit(m, base(w), a.id).fx).toEqual({ dmg: 0.05 });
    const npc = w.built.classes.mercUnit(m, base(w));
    expect(npc.fx).toBeUndefined();
    expect(npc.schools).toBeUndefined();
  });

  it('名將錄顯示每位名師名下有幾名門生', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goto(w, 185, 1);
    setBond(w, a, 'luzhi', TIER2);
    w.built.db.prepare("INSERT INTO mercenaries (id, character_id, name, role, level, exp, priority, recruited_at, grade, mentor) VALUES ('m1', ?, '門生', 'dps', 1, 0, 'weakest', 0, 'B', 'luzhi')").run(a.id);
    const row = (await a.call('GET', '/api/bonds')).json.figures.find((f: any) => f.id === 'luzhi');
    expect(row.pupils).toBe(1);
  });

  it('遷移 20:部將多了名師與特技欄位;酒館招來的部將兩欄都是空的', async () => {
    const w = await world();
    const v = w.built.db.prepare('SELECT version FROM schema_migrations ORDER BY version').all() as Array<{ version: number }>;
    expect(v.at(-1)!.version).toBe(23);
    for (const t of ['prospects', 'mentor_cooldowns']) expect(w.built.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(t)).toBeTruthy();
    const a = await w.join('甲君');
    w.built.db.prepare('UPDATE characters SET gold = 9999999 WHERE id = ?').run(a.id);
    const list = (await a.call('GET', '/api/mercenaries')).json;
    const h = await a.call('POST', '/api/mercenaries/hire', { candidateId: list.candidates[0].id });
    expect(h.status).toBe(200);
    expect(mercs(w, a)[0]).toMatchObject({ mentor: null, trait_id: null });
    expect(h.json.mercenaries.roster[0]).toMatchObject({ mentorName: null, trait: null });
  });
});

describe('助陣', () => {
  const A = balance.assist;
  const ready = (w: World, p: Player, level = 20) => w.built.db.prepare('UPDATE characters SET level = ?, exp = 0, hp = 99999, hp_updated_at = ? WHERE id = ?').run(level, w.clock.t, p.id);
  const enter = (p: Player, body: Record<string, unknown>) => p.call('POST', '/api/dungeons/enter', { dungeonId: 'cao_tomb', tier: 0, ...body });
  const dungeons = async (p: Player) => (await p.call('GET', '/api/dungeons')).json;

  it('要是知交才請得動;名單列出特技與職位;不認識的人、交情不夠都會被擋', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goto(w, 185, 1);
    ready(w, a);
    setBond(w, a, 'luzhi', TIER2);
    expect((await dungeons(a)).assists).toEqual([]);
    expect((await enter(a, { assistFigureId: 'luzhi' })).json.error.code).toBe('BOND_TOO_LOW');
    expect((await enter(a, { assistFigureId: 'nobody' })).status).toBe(404);
    setBond(w, a, 'luzhi', TIER3);
    const v = await dungeons(a);
    expect(v.assists).toHaveLength(1);
    expect(v.assists[0]).toMatchObject({ id: 'luzhi', name: '盧植', busyUntil: 0, trait: { name: traitOfFigure('luzhi')!.name } });
    expect(v.assistRules).toEqual({ tierName: '知交', cooldownDays: A.cooldownDays });
  });

  it('助陣的名將佔一個部將的位置、等級和我相同、帶著他的特技上場;闖完要隔幾天才能再請', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goto(w, 185, 1);
    ready(w, a, 22);
    setBond(w, a, 'luzhi', TIER3);
    const e = await enter(a, { assistFigureId: 'luzhi' });
    expect(e.status).toBe(200);
    const run = e.json.dungeons.run;
    expect(run.party).toHaveLength(1);
    expect(run.party[0]).toMatchObject({ mercId: 'fig:luzhi', name: '盧植', level: 22, assist: true });
    expect(run.party[0].hp).toBe(run.party[0].maxHp);
    expect(e.json.dungeons.assists[0].busyUntil).toBeGreaterThan(w.clock.t);

    const f = await a.call('POST', '/api/dungeons/fight');
    expect(f.status).toBe(200);
    expect(f.json.battle.allies).toHaveLength(2);
    expect(f.json.battle.allies[1]).toMatchObject({ name: '盧植', level: 22, traits: [traitOfFigure('luzhi')!.name] });
    // 沒有真的部將,所以部將名冊不變、也沒有人領到經驗
    expect(mercs(w, a)).toHaveLength(0);

    await a.call('POST', '/api/dungeons/abandon');
    ready(w, a, 22);
    expect((await enter(a, { assistFigureId: 'luzhi' })).json.error.code).toBe('ASSIST_BUSY');
    expect((await enter(a, {})).status).toBe(200);
    await a.call('POST', '/api/dungeons/abandon');
    w.clock.t += gameHours(w, A.cooldownDays * 24) + 1000;
    ready(w, a, 22);
    expect((await enter(a, { assistFigureId: 'luzhi' })).status).toBe(200);
  });

  it('部將已經帶滿時不能再請人助陣;請人失敗不會留下冷卻', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goto(w, 185, 1);
    ready(w, a);
    setBond(w, a, 'luzhi', TIER3);
    const ins = w.built.db.prepare("INSERT INTO mercenaries (id, character_id, name, role, level, exp, priority, recruited_at, grade) VALUES (?, ?, ?, 'dps', 10, 0, 'weakest', 0, 'B')");
    const ids = Array.from({ length: w.cfg.mercenary.maxParty }, (_, i) => `m${i}`);
    for (const id of ids) ins.run(id, a.id, `部將${id}`);
    expect((await enter(a, { mercIds: ids, assistFigureId: 'luzhi' })).json.error.code).toBe('PARTY_FULL');
    expect((await dungeons(a)).assists[0].busyUntil).toBe(0);
    const ok = await enter(a, { mercIds: ids.slice(1), assistFigureId: 'luzhi' });
    expect(ok.status).toBe(200);
    expect(ok.json.dungeons.run.party.map((p: any) => p.assist)).toEqual([false, false, false, true]);
    const f = await a.call('POST', '/api/dungeons/fight');
    expect(f.status).toBe(200);
    expect(f.json.battle.allies).toHaveLength(w.cfg.mercenary.maxParty + 1);
  });

  it('遷移 21:助陣的冷卻表', async () => {
    const w = await world();
    expect((w.built.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'assist_cooldowns'").get() as any)?.name).toBe('assist_cooldowns');
  });
});

describe('三國人生的成就', () => {
  const ach = async (p: Player) => new Map<string, any>((await p.call('GET', '/api/achievements')).json.achievements.map((x: any) => [x.id, x]));

  it('拜師、門生、知交、助陣、通關不同關隘各有成就;進度從現有資料算', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const before = await ach(a);
    for (const id of ['trait_1', 'pupil_1', 'close_1', 'assist_1', 'dungeon_all']) expect(before.get(id), id).toMatchObject({ progress: 0, done: false });

    w.built.db.prepare("INSERT INTO character_traits (character_id, trait_id, source_figure, learned_at, slot) VALUES (?, 'tr_plan', 'luzhi', 0, NULL)").run(a.id);
    w.built.db.prepare("INSERT INTO mercenaries (id, character_id, name, role, level, exp, priority, recruited_at, grade, mentor) VALUES ('p1', ?, '門生', 'dps', 5, 0, 'weakest', 0, 'B', 'luzhi')").run(a.id);
    w.built.db.prepare("INSERT INTO mercenaries (id, character_id, name, role, level, exp, priority, recruited_at, grade) VALUES ('p2', ?, '酒館來的', 'dps', 5, 0, 'weakest', 0, 'B')").run(a.id);
    setBond(w, a, 'luzhi', TIER3);
    setBond(w, a, 'caocao', TIER2);
    w.built.db.prepare("INSERT INTO assist_cooldowns (character_id, figure_id, until) VALUES (?, 'luzhi', 0)").run(a.id);
    const ins = w.built.db.prepare('INSERT INTO dungeon_progress (character_id, dungeon_id, completions, attempts, best_stage) VALUES (?, ?, ?, 1, 5)');
    ins.run(a.id, 'cao_tomb', 3);
    ins.run(a.id, 'hulao_pass', 1);
    ins.run(a.id, 'chibi_camp', 0);

    const after = await ach(a);
    expect(after.get('trait_1')).toMatchObject({ progress: 1, done: true });
    expect(after.get('trait_4')).toMatchObject({ progress: 1, done: false });
    expect(after.get('pupil_1')).toMatchObject({ progress: 1, done: true }); // 酒館來的不算
    expect(after.get('close_1')).toMatchObject({ progress: 1, done: true }); // 只有知交算
    expect(after.get('close_5')).toMatchObject({ progress: 1, done: false });
    expect(after.get('assist_1')).toMatchObject({ progress: 1, done: true });
    expect(after.get('dungeon_all')).toMatchObject({ progress: 2, done: false }); // 通關次數是 0 的不算
    const claim = await a.call('POST', '/api/achievements/claim', { id: 'trait_1' });
    expect(claim.status).toBe(200);
  });
});

describe('下一步建議', () => {
  const hints = async (p: Player) => ((await p.call('GET', '/api/hints')).json.hints as Array<{ id: string; text: string; link: string }>);
  const ids = async (p: Player) => (await hints(p)).map((h) => h.id);

  it('新角色:提醒簽到;每一條都有文字與連結;最多六條', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const hs = await hints(a);
    expect(hs.map((h) => h.id)).toContain('daily');
    for (const h of hs) {
      expect(h.text.length).toBeGreaterThan(0);
      expect(h.link).toMatch(/^#\//);
    }
    expect(hs.length).toBeLessThanOrEqual(6);
    await a.call('POST', '/api/daily/claim');
    expect(await ids(a)).not.toContain('daily');
  });

  it('可以選職業、可以拜師、有空的特技槽、名將可助陣、門生可出師時各有一條;做完就消失', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goto(w, 185, 1);
    await a.call('POST', '/api/daily/claim');
    w.built.db.prepare('UPDATE characters SET level = 30, exp = 0, hp = 99999, hp_updated_at = ?, exp_points = 0, exp_points_updated_at = ? WHERE id = ?').run(w.clock.t, w.clock.t, a.id);
    expect(await ids(a)).toContain('class');
    await a.call('POST', '/api/skills/class', { classId: 'wu' });
    const afterClass = await ids(a);
    expect(afterClass).not.toContain('class');
    expect(afterClass).toContain('skill_points');

    // 盧植教「運籌」,條件是 30 級;交情到相熟就能拜師
    setBond(w, a, 'luzhi', TIER2);
    expect(await ids(a)).toContain('learn');
    expect((await a.call('POST', '/api/traits/learn', { figureId: 'luzhi' })).status).toBe(200);
    expect(await ids(a)).not.toContain('learn');

    // 知交可以助陣;進了關隘(請了他)就不再提醒
    setBond(w, a, 'luzhi', TIER3);
    const withAssist = await hints(a);
    expect(withAssist.find((h) => h.id === 'assist')?.text).toContain('盧植');
    expect((await a.call('POST', '/api/dungeons/enter', { dungeonId: 'cao_tomb', tier: 0, assistFigureId: 'luzhi' })).status).toBe(200);
    expect(await ids(a)).not.toContain('assist');
    await a.call('POST', '/api/dungeons/abandon');

    // 門生學成
    const pid = w.built.prospects.grant(a.id)!;
    expect(await ids(a)).toContain('prospect_found');
    await train(a, pid, 'dps', null);
    expect(await ids(a)).not.toContain('prospect_found');
    w.clock.t += gameHours(w, P.trainHours) + 1000;
    expect(await ids(a)).toContain('prospect_ready');
    await finish(a, pid);
    expect(await ids(a)).not.toContain('prospect_ready');
  });

  it('學過但沒裝上的特技加上空槽:提醒去裝', async () => {
    const w = await world();
    const a = await w.join('甲君');
    w.built.db.prepare('UPDATE characters SET level = 20 WHERE id = ?').run(a.id);
    expect(await ids(a)).not.toContain('trait_slot');
    w.built.db.prepare("INSERT INTO character_traits (character_id, trait_id, source_figure, learned_at, slot) VALUES (?, 'tr_plan', 'luzhi', 0, NULL)").run(a.id);
    expect(await ids(a)).toContain('trait_slot');
    expect((await a.call('POST', '/api/traits/equip', { slot: 1, traitId: 'tr_plan' })).status).toBe(200);
    expect(await ids(a)).not.toContain('trait_slot');
  });
});

describe('每週試煉', () => {
  const T = balance.trial;
  const strong = (w: World, p: Player) => w.built.db.prepare('UPDATE characters SET level = 40, exp = 0, hp = 999999, hp_updated_at = ?, exp_points = 30, exp_points_updated_at = ? WHERE id = ?').run(w.clock.t, w.clock.t, p.id);
  const view = async (p: Player) => (await p.call('GET', '/api/dungeons')).json;
  // 把關隘的敵人調得很弱,保證打得過(這裡要測的是試煉的獎勵,不是難度)
  const easy = { dungeon: { ...balance.dungeon, hpMult: 0.005, dmgMult: 0.01 } };
  const clear = async (w: World, p: Player, body: Record<string, unknown>) => {
    strong(w, p);
    expect((await p.call('POST', '/api/dungeons/enter', { dungeonId: 'cao_tomb', tier: 0, ...body })).status).toBe(200);
    let last: any = null;
    for (let i = 0; i < 5; i++) {
      strong(w, p);
      last = await p.call('POST', '/api/dungeons/fight');
      expect(last.status).toBe(200);
      expect(last.json.battle.won).toBe(true);
    }
    return last.json.battle.rewards;
  };

  it('關隘頁列出這一週的試煉與各關隘的獎勵;一週後換一種', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const v = await view(a);
    expect(v.trial).toMatchObject({ id: expect.any(String), name: expect.any(String), cleared: false, clearedDungeon: null });
    expect(v.trial.endsAt).toBeGreaterThan(w.clock.t);
    expect(v.dungeons[0].trialReward).toEqual({ jade: T.jadeBase, fame: T.fameBase, gold: expect.any(Number) });
    expect(v.dungeons[4].trialReward.jade).toBe(T.jadeBase + T.jadePerDungeon * 4);
    w.clock.t = v.trial.endsAt + 1000;
    const next = await view(a);
    expect(next.trial.id).not.toBe(v.trial.id);
    expect(next.trial.endsAt - v.trial.endsAt).toBe(gameHours(w, T.weekDays * 24));
  });

  it('接受試煉:敵人變強;這一週第一次通關有額外獎勵,第二次沒有,下一週又有;不接受就沒有', async () => {
    const w = await world(easy);
    const a = await w.join('甲君');
    strong(w, a);
    // 敵人的生命或傷害照試煉的倍率變了
    const plain = await a.call('POST', '/api/dungeons/enter', { dungeonId: 'cao_tomb', tier: 0 });
    expect(plain.json.dungeons.run.trial).toBeNull();
    const f0 = await a.call('POST', '/api/dungeons/fight');
    const hp0 = f0.json.battle.enemies[0].maxHp as number;
    await a.call('POST', '/api/dungeons/abandon');
    strong(w, a);
    const withTrial = await a.call('POST', '/api/dungeons/enter', { dungeonId: 'cao_tomb', tier: 0, trial: true });
    const tv = withTrial.json.dungeons.trial;
    expect(withTrial.json.dungeons.run.trial).toBe(tv.name);
    const f1 = await a.call('POST', '/api/dungeons/fight');
    expect(f1.json.battle.enemies[0].maxHp).toBe(Math.round(hp0 * tv.hp));
    await a.call('POST', '/api/dungeons/abandon');

    const none = await clear(w, a, {});
    expect(none.trial).toBeUndefined();
    const first = await clear(w, a, { trial: true });
    expect(first.trial).toMatchObject({ name: tv.name, jade: T.jadeBase, fame: T.fameBase });
    expect((await view(a)).trial).toMatchObject({ cleared: true, clearedDungeon: '曹操疑塚' });
    const second = await clear(w, a, { trial: true });
    expect(second.trial).toBeUndefined();
    w.clock.t = (await view(a)).trial.endsAt + 1000;
    const nextWeek = await clear(w, a, { trial: true });
    expect(nextWeek.trial).toMatchObject({ jade: T.jadeBase });
  });

  it('遷移 22:試煉的紀錄表,同一人同一週只有一筆', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const ins = w.built.db.prepare("INSERT INTO trial_clears (character_id, week_key, trial_id, dungeon_id, cleared_at) VALUES (?, 1, 'iron_wall', 'cao_tomb', 0)");
    ins.run(a.id);
    expect(() => ins.run(a.id)).toThrow();
  });
});

describe('玉石商人的新商品', () => {
  const shop = async (p: Player) => (await p.call('GET', '/api/jade')).json;
  const buy = (p: Player, id: string) => p.call('POST', '/api/jade/buy', { skuId: id });
  const rich = (w: World, p: Player) => w.built.db.prepare('UPDATE characters SET jade = 500, level = 22, exp = 0, hp = 99999, hp_updated_at = ? WHERE id = ?').run(w.clock.t, p.id);

  it('奇策包與精華箱:扣玉石、東西入帳,可以重複買', async () => {
    const w = await world();
    const a = await w.join('甲君');
    rich(w, a);
    const before = await shop(a);
    for (const id of ['essence_crate', 'boon_exp_pack', 'boon_gold_pack', 'boon_drop_pack', 'invitation']) expect(before.skus.some((s: any) => s.id === id), id).toBe(true);
    const r1 = await buy(a, 'boon_exp_pack');
    expect(r1.status).toBe(200);
    expect(r1.json.shop.jade).toBe(500 - 5);
    await buy(a, 'boon_exp_pack');
    const items = (await a.call('GET', '/api/items')).json.items;
    expect(items.find((i: any) => i.kind === 'boon_exp').count).toBe(6);
    const r2 = await buy(a, 'essence_crate');
    expect(r2.json.character.materials.essence).toBe(25);
  });

  it('催請帖:沒有人在休息時買不了;助陣之後買了立刻可以再請,而且不影響助陣的成就進度', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goto(w, 185, 1);
    rich(w, a);
    setBond(w, a, 'luzhi', TIER3);
    expect((await shop(a)).skus.find((s: any) => s.id === 'invitation').soldOut).toBe(true);
    expect((await buy(a, 'invitation')).json.error.code).toBe('SOLD_OUT');
    expect((await shop(a)).jade).toBe(500);

    expect((await a.call('POST', '/api/dungeons/enter', { dungeonId: 'cao_tomb', tier: 0, assistFigureId: 'luzhi' })).status).toBe(200);
    await a.call('POST', '/api/dungeons/abandon');
    rich(w, a);
    expect((await a.call('POST', '/api/dungeons/enter', { dungeonId: 'cao_tomb', tier: 0, assistFigureId: 'luzhi' })).json.error.code).toBe('ASSIST_BUSY');
    expect((await shop(a)).skus.find((s: any) => s.id === 'invitation').soldOut).toBe(false);
    const r = await buy(a, 'invitation');
    expect(r.status).toBe(200);
    expect(r.json.shop.jade).toBe(490);
    expect((await a.call('GET', '/api/dungeons')).json.assists[0].busyUntil).toBe(0);
    expect((await a.call('POST', '/api/dungeons/enter', { dungeonId: 'cao_tomb', tier: 0, assistFigureId: 'luzhi' })).status).toBe(200);
    const ach = (await a.call('GET', '/api/achievements')).json.achievements.find((x: any) => x.id === 'assist_1');
    expect(ach).toMatchObject({ progress: 1, done: true });
  });
});

describe('每日首勝與第一道內政指令的玉石', () => {
  const jadeOf = async (p: Player) => (await p.call('GET', '/api/character')).json.jade as number;
  const firsts = async (p: Player) => (await p.call('GET', '/api/daily')).json.firsts;
  const D = balance.daily;

  it('每個遊戲日第一場勝利給玉石,同一天第二場不給,隔天又給;輸了不算', async () => {
    const w = await world();
    const a = await w.join('甲君');
    expect(await firsts(a)).toEqual({ win: { done: false, jade: D.firstWinJade }, gov: { done: false, jade: D.firstGovJade } });
    const emit = () => w.built.game.run(a.id, undefined, () => (w.built.game.events.emit({ type: 'BattleWon', characterId: a.id, source: 'expedition' }), {}));
    const j0 = await jadeOf(a);
    emit();
    expect(await jadeOf(a)).toBe(j0 + D.firstWinJade);
    expect((await firsts(a)).win.done).toBe(true);
    emit();
    emit();
    expect(await jadeOf(a)).toBe(j0 + D.firstWinJade);
    w.clock.t += gameHours(w, 24) + 1000;
    expect((await firsts(a)).win.done).toBe(false);
    emit();
    expect(await jadeOf(a)).toBe(j0 + D.firstWinJade * 2);
  });

  it('第一道內政指令另外算一次;提示裡會提醒還沒領的', async () => {
    const w = await world();
    const a = await w.join('甲君');
    await a.call('POST', '/api/daily/claim');
    const hintIds = async () => ((await a.call('GET', '/api/hints')).json.hints as Array<{ id: string }>).map((h) => h.id);
    expect(await hintIds()).toContain('first_win');
    expect(await hintIds()).not.toContain('first_gov'); // 還沒仕官
    const j0 = await jadeOf(a);
    w.built.game.run(a.id, undefined, () => (w.built.game.events.emit({ type: 'GovCommand', characterId: a.id }), {}));
    w.built.game.run(a.id, undefined, () => (w.built.game.events.emit({ type: 'GovCommand', characterId: a.id }), {}));
    expect(await jadeOf(a)).toBe(j0 + D.firstGovJade);
    w.built.game.run(a.id, undefined, () => (w.built.game.events.emit({ type: 'BattleWon', characterId: a.id, source: 'arena' }), {}));
    expect(await jadeOf(a)).toBe(j0 + D.firstGovJade + D.firstWinJade);
    expect(await hintIds()).not.toContain('first_win');
  });
});
