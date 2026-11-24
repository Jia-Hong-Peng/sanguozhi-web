import { afterEach, describe, expect, it } from 'vitest';
import { buildEnemyUnit, type BalanceConfig, type PartyUnit } from '@sgz/core';
import { balance, traitById, traitOfFigure } from '@sgz/data';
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

async function world(): Promise<World> {
  const cfg = balance;
  const clock = { t: 1_700_000_000_000 };
  let seed = 5500;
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
    return p;
  };
  return { built, cfg, clock, join };
}

const goto = (w: World, year: number, month: number) => {
  const epoch = Number((w.built.db.prepare("SELECT value FROM meta WHERE key = 'world_epoch'").get() as any).value);
  const day = (w.cfg.calendar.realHoursPerGameDay * H) / w.cfg.gameSpeed;
  w.clock.t = epoch + ((year - w.cfg.calendar.startYear) * 360 + (month - 1) * 30) * day + day / 2;
};
const set = (w: World, p: Player, cols: Record<string, number>) => {
  for (const [k, v] of Object.entries(cols)) w.built.db.prepare(`UPDATE characters SET ${k} = ? WHERE id = ?`).run(v, p.id);
};
const setBond = (w: World, p: Player, fig: string, points: number) =>
  w.built.db.prepare('INSERT INTO bonds (character_id, figure_id, points, day_key, day_gain, met_at) VALUES (?, ?, ?, -1, 0, 0) ON CONFLICT(character_id, figure_id) DO UPDATE SET points = excluded.points').run(p.id, fig, points);
const learn = (p: Player, fig: string) => p.call('POST', '/api/traits/learn', { figureId: fig });
const equip = (p: Player, slot: number, traitId: string | null) => p.call('POST', '/api/traits/equip', { slot, traitId });
const figRow = async (p: Player, fig: string) => (await p.call('GET', '/api/bonds')).json.figures.find((f: any) => f.id === fig);
const unitOf = (w: World, p: Player): PartyUnit => w.built.classes.playerUnit(p.id, buildEnemyUnit({ name: 'x', role: 'dps', hp: 1, dmg: 1, armor: 1 }, 20, w.cfg));

// 盧植(良才,運籌:等級 30)185 年在鄴、192 年退場;皇甫嵩(英才,堅壁:通關關隘 10 次);曹操(奇才,獨門)
const PLAN = traitOfFigure('luzhi')!;
const WALL = traitOfFigure('huangfusong')!;
const T = balance.traits;
const [S1, S2] = T.slotLevels as [number, number];
const TIER = balance.bonds.tiers[T.learnTier - 1]!;

describe('拜師', () => {
  it('交情要到相熟、還要做到特技的條件,才能拜師;學會後永久保留並自動裝上', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goto(w, 185, 1);
    expect(PLAN.need).toEqual({ stat: 'level', count: 30 });
    set(w, a, { level: 20 });

    setBond(w, a, 'luzhi', TIER - 1);
    let r = await learn(a, 'luzhi');
    expect(r.status).toBe(400);
    expect(r.json.error.message).toContain('相熟');

    setBond(w, a, 'luzhi', TIER);
    r = await learn(a, 'luzhi');
    expect(r.status).toBe(400);
    expect(r.json.error.message).toContain('等級 30');
    let row = await figRow(a, 'luzhi');
    expect(row.trait).toMatchObject({ id: PLAN.id, teachable: true, learned: false, canLearn: false, need: { have: 20, count: 30 } });

    set(w, a, { level: 30 });
    expect((await figRow(a, 'luzhi')).trait.canLearn).toBe(true);
    r = await learn(a, 'luzhi');
    expect(r.status).toBe(200);
    expect(r.json.teacher).toBe('盧植');
    expect(r.json.traits.learned).toEqual([expect.objectContaining({ id: PLAN.id, slot: 1, from: '盧植' })]);
    expect(r.json.traits.slots[0]).toMatchObject({ slot: 1, open: true, traitId: PLAN.id });
    row = r.json.bonds.figures.find((f: any) => f.id === 'luzhi');
    expect(row.trait).toMatchObject({ learned: true, canLearn: false });

    expect((await learn(a, 'luzhi')).status).toBe(400);
    expect((w.built.db.prepare('SELECT COUNT(*) AS n FROM character_traits WHERE character_id = ?').get(a.id) as any).n).toBe(1);
  });

  it('戰績條件:通關關隘的次數', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goto(w, 185, 1);
    set(w, a, { level: 20, fame: w.cfg.bonds.fameGate.A });
    setBond(w, a, 'huangfusong', TIER);
    expect(WALL.need).toEqual({ stat: 'dungeons', count: 10 });
    expect((await learn(a, 'huangfusong')).json.error.message).toContain('通關關隘 10 次');
    w.built.db.prepare("INSERT INTO dungeon_progress (character_id, dungeon_id, completions) VALUES (?, 'cao_tomb', 10)").run(a.id);
    expect((await learn(a, 'huangfusong')).status).toBe(200);
  });

  it('獨門招牌學不到;退場的人不能拜師;沒登場的人查不到', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goto(w, 197, 1);
    set(w, a, { level: 60, fame: 99999, wins: 9999 });
    setBond(w, a, 'caocao', 100);
    const r = await learn(a, 'caocao');
    expect(r.status).toBe(400);
    expect(r.json.error.message).toContain('獨門');
    expect((await figRow(a, 'caocao')).trait).toMatchObject({ teachable: false, canLearn: false });

    setBond(w, a, 'luzhi', 100); // 盧植 192 年已退場
    const gone = await learn(a, 'luzhi');
    expect(gone.status).toBe(400);
    expect(gone.json.error.message).toContain('退場');
    expect((await learn(a, 'nobody')).status).toBe(404);
  });

  it('第一位拜某人為師的人會記進年表,第二位不會', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const b = await w.join('乙君');
    goto(w, 185, 1);
    for (const p of [a, b]) {
      set(w, p, { level: 30 });
      setBond(w, p, 'luzhi', TIER);
      expect((await learn(p, 'luzhi')).status).toBe(200);
    }
    const rows = w.built.db.prepare("SELECT text FROM chronicle WHERE kind = 'mentor'").all() as Array<{ text: string }>;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.text).toContain('甲君');
    expect(rows[0]!.text).toContain(PLAN.name);
  });
});

describe('特技槽', () => {
  const give = (w: World, p: Player, traitId: string, slot: number | null = null) =>
    w.built.db.prepare("INSERT INTO character_traits (character_id, trait_id, source_figure, learned_at, slot) VALUES (?, ?, 'luzhi', 0, ?)").run(p.id, traitId, slot);

  it('戰報列出每個人帶的特技名稱:裝著的才列,沒裝的單位沒有這個欄位;關隘戰報讀得到', async () => {
    const w = await world();
    const a = await w.join('甲君');
    set(w, a, { level: S2 });
    expect(unitOf(w, a).traitNames).toBeUndefined();
    give(w, a, 'tr_charge', 1);
    give(w, a, 'tr_wall', 2);
    give(w, a, 'tr_keen', null);
    expect(unitOf(w, a).traitNames).toEqual(['陷陣', '堅壁']);
    w.built.db.prepare('UPDATE characters SET hp = 99999, hp_updated_at = ? WHERE id = ?').run(w.clock.t, a.id);
    expect((await a.call('POST', '/api/dungeons/enter', { dungeonId: 'cao_tomb', tier: 0 })).status).toBe(200);
    const f = await a.call('POST', '/api/dungeons/fight');
    expect(f.status).toBe(200);
    expect(f.json.battle.allies[0].traits).toEqual(['陷陣', '堅壁']);
    for (const e of f.json.battle.enemies) expect(e.traits).toBeUndefined();
    const again = (await a.call('GET', `/api/battles/${f.json.battle.id}`)).json;
    expect(again.allies[0].traits).toEqual(['陷陣', '堅壁']);
  });

  it('槽位依等級開放;沒開放時學會的特技不會自動裝上,也不生效', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goto(w, 185, 1);
    set(w, a, { level: S1 - 1, fame: 500 });
    setBond(w, a, 'chengyu', TIER); // 程昱 養銳:名望 300
    const fig = traitOfFigure('chengyu')!;
    goto(w, 195, 1);
    const r = await learn(a, 'chengyu');
    expect(r.status).toBe(200);
    expect(r.json.traits.learned[0].slot).toBeNull();
    expect(r.json.traits.slots.map((s: any) => s.open)).toEqual([false, false]);
    expect((await equip(a, 1, fig.id)).status).toBe(400);
    expect(unitOf(w, a).fx).toBeUndefined();

    set(w, a, { level: S1 });
    const e = await equip(a, 1, fig.id);
    expect(e.status).toBe(200);
    expect(e.json.bonds.traits.slots[0].traitId).toBe(fig.id);
    expect(unitOf(w, a).fx).toEqual(fig.fx);
    expect((await equip(a, 2, fig.id)).status).toBe(400);
  });

  it('換槽、清空、沒學過的不能裝;兩個槽的效果會合併', async () => {
    const w = await world();
    const a = await w.join('甲君');
    set(w, a, { level: S2 });
    give(w, a, 'tr_keen');
    give(w, a, 'tr_wall');
    expect((await equip(a, 1, 'tr_plan')).status).toBe(400);
    expect((await equip(a, 3, 'tr_keen')).status).toBe(400);
    expect((await equip(a, 1, 'tr_keen')).status).toBe(200);
    expect((await equip(a, 2, 'tr_wall')).status).toBe(200);
    expect(unitOf(w, a).fx).toEqual({ dmg: traitById.get('tr_keen')!.fx.dmg, taken: traitById.get('tr_wall')!.fx.taken });

    // 把已經在 1 號槽的特技改裝到 2 號槽:原本 2 號槽的被換下,1 號槽空出來
    const moved = await equip(a, 2, 'tr_keen');
    expect(moved.json.bonds.traits.slots.map((s: any) => s.traitId)).toEqual([null, 'tr_keen']);
    const cleared = await equip(a, 2, null);
    expect(cleared.json.bonds.traits.slots.map((s: any) => s.traitId)).toEqual([null, null]);
    expect(unitOf(w, a).fx).toBeUndefined();
  });

  it('等級掉回門檻以下(理論上不會)或槽位沒開時,裝著的也不算', async () => {
    const w = await world();
    const a = await w.join('甲君');
    set(w, a, { level: S1 });
    give(w, a, 'tr_keen', 1);
    give(w, a, 'tr_wall', 2);
    expect(unitOf(w, a).fx).toEqual({ dmg: traitById.get('tr_keen')!.fx.dmg });
  });

  it('單挑(出征)不看特技:同樣的種子,有沒有裝特技結果相同', async () => {
    const run = async (withTrait: boolean) => {
      const w = await world();
      const a = await w.join('甲君');
      set(w, a, { level: S1 });
      if (withTrait) give(w, a, 'tr_keen', 1);
      const enemyId = 'rat';
      const r = await a.call('POST', '/api/expedition/fight', { enemyId });
      expect(r.status).toBe(200);
      return r;
    };
    const [x, y] = [await run(false), await run(true)];
    expect(x.json.battle.rounds).toEqual(y.json.battle.rounds);
    expect(x.json.battle.won).toBe(y.json.battle.won);
  });
});

describe('顯示與遷移', () => {
  it('名將錄列出我的特技槽與所有可傳授的特技;史書的人物詳情也有招牌特技', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goto(w, 185, 1);
    const v = (await a.call('GET', '/api/bonds')).json;
    expect(v.traits.slots).toHaveLength(T.slotLevels.length);
    expect(v.traits.catalog.length).toBeGreaterThanOrEqual(10);
    for (const c of v.traits.catalog) {
      expect(c.teachers.length).toBeGreaterThan(0);
      expect(c.effect.length).toBeGreaterThan(0);
      expect(c.need).toBeTruthy();
    }
    const fig = (await a.call('GET', '/api/history/figures/luzhi')).json;
    expect(fig.trait).toMatchObject({ id: PLAN.id, name: PLAN.name, canLearn: false });
    const unborn = (await a.call('GET', '/api/history/figures/zhonghui')).json;
    expect(unborn.trait).toBeNull();
  });

  it('遷移 19:character_traits,每個槽只能裝一個', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const v = w.built.db.prepare('SELECT version FROM schema_migrations ORDER BY version').all() as Array<{ version: number }>;
    expect(v.at(-1)!.version).toBe(21);
    const ins = w.built.db.prepare("INSERT INTO character_traits (character_id, trait_id, source_figure, learned_at, slot) VALUES (?, ?, 'luzhi', 0, ?)");
    ins.run(a.id, 'tr_keen', 1);
    expect(() => ins.run(a.id, 'tr_wall', 1)).toThrow();
    expect(() => ins.run(a.id, 'tr_keen', 2)).toThrow();
    ins.run(a.id, 'tr_wall', null);
    ins.run(a.id, 'tr_plan', null);
  });
});
