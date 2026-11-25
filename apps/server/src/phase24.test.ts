import { afterEach, describe, expect, it } from 'vitest';
import { councilTarget, goldPerFight, type BalanceConfig } from '@sgz/core';
import { ambitionById, ambitions, balance, councilMissionById, councilMissions } from '@sgz/data';
import { buildApp, type BuiltApp } from './app';
import type { GameEvent } from './events';

interface Player {
  token: string;
  id: string;
  call: (method: 'GET' | 'POST', url: string, body?: unknown) => Promise<{ status: number; json: any }>;
}

const open: BuiltApp[] = [];
afterEach(async () => {
  while (open.length) await open.pop()!.close().catch(() => {});
});

async function world() {
  const cfg = balance as BalanceConfig;
  const clock = { t: 1_700_000_000_000 };
  let seed = 8800;
  const built = await buildApp({ dbPath: ':memory:', config: cfg, clock: () => clock.t, seedSource: () => ++seed, npc: false });
  open.push(built);
  let n = 0;
  const join = async (name: string, level = 30): Promise<Player> => {
    n++;
    const p = { token: '', id: '' } as Player;
    p.call = async (method, url, body) => {
      const res = await built.app.inject({ method, url, payload: body as never, headers: p.token ? { authorization: `Bearer ${p.token}` } : {} });
      return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : null };
    };
    p.token = (await p.call('POST', '/api/auth/register', { username: `am${n}`, password: 'secret123' })).json.token;
    p.id = (await p.call('POST', '/api/character', { name, gender: 'male', avatar: n % 12 })).json.id;
    built.db.prepare('UPDATE characters SET level = ? WHERE id = ?').run(level, p.id);
    return p;
  };
  return { built, cfg, clock, join };
}

const A = balance.ambition;
const C = balance.council;
const dayMs = (86_400_000 / balance.gameSpeed);
const view = async (p: Player) => (await p.call('GET', '/api/ambition')).json;

describe('志向的資料', () => {
  it('四條路各五階,條件越來越高,本行的差事種類都存在', () => {
    expect(ambitions).toHaveLength(4);
    const kinds = new Set(councilMissions.map((m) => m.kind));
    for (const a of ambitions) {
      expect(a.stages).toHaveLength(5);
      expect(A.stage.jade.length).toBeGreaterThanOrEqual(a.stages.length);
      for (const k of a.kinds) expect(kinds.has(k)).toBe(true);
      const last = new Map<string, number>();
      for (const s of a.stages) {
        expect(s.needs.length).toBeGreaterThan(0);
        for (const n of s.needs) {
          expect(n.target).toBeGreaterThan(last.get(n.metric) ?? 0);
          last.set(n.metric, n.target);
        }
      }
    }
    expect(new Set(ambitions.flatMap((a) => a.stages.map((s) => s.title))).size).toBe(20);
  });
});

describe('志向:立志、立名、改志', () => {
  it('一開始沒有志向,提示會提醒;立志之後看得到下一階的條件與進度', async () => {
    const w = await world();
    const a = await w.join('甲君', 2);
    const v = await view(a);
    expect(v.current).toBeNull();
    expect(v.canSwitch).toBe(true);
    expect(v.paths).toHaveLength(4);
    expect((await a.call('GET', '/api/hints')).json.hints[0]).toMatchObject({ id: 'ambition', link: '#/ambition' });
    expect((await a.call('POST', '/api/ambition/claim')).json.error.code).toBe('NO_AMBITION');
    expect((await a.call('POST', '/api/ambition/choose', { path: 'nope' })).status).toBe(404);
    const c = await a.call('POST', '/api/ambition/choose', { path: 'valor' });
    expect(c.status).toBe(200);
    expect(c.json.ambition.current).toMatchObject({ id: 'valor', title: null, claimed: 0, total: 5, canClaim: false, councilBonus: 0 });
    expect(c.json.ambition.current.next.needs).toEqual([
      { metric: 'level', text: '等級', target: 3, have: 2, ok: false },
      { metric: 'wins', text: '勝場', target: 20, have: 0, ok: false },
    ]);
    expect((await a.call('POST', '/api/ambition/claim')).json.error.code).toBe('NOT_READY');
    expect((await a.call('GET', '/api/hints')).json.hints.some((h: any) => h.id === 'ambition')).toBe(false);
  });

  it('條件照現有狀態算:達成就能立名,拿到稱號與獎勵,只能領一次;一次只立一階', async () => {
    const w = await world();
    const a = await w.join('甲君', 12);
    w.built.db.prepare('UPDATE characters SET wins = 200, arena_rank = 10 WHERE id = ?').run(a.id);
    await a.call('POST', '/api/ambition/choose', { path: 'valor' });
    const before = w.built.db.prepare('SELECT gold, jade, fame FROM characters WHERE id = ?').get(a.id) as any;
    expect((await a.call('GET', '/api/hints')).json.hints[0].text).toContain('勇卒');
    expect((await a.call('GET', '/api/character')).json.title).toBeNull();
    const r = await a.call('POST', '/api/ambition/claim');
    expect(r.status).toBe(200);
    // 稱號放在角色資料裡,標頭與各頁都看得到
    expect(r.json.character.title).toBe('勇卒');
    expect((await a.call('GET', '/api/character')).json.title).toBe('勇卒');
    expect(r.json.claimed).toMatchObject({ title: '勇卒', stage: 1, reward: { jade: A.stage.jade[0], fame: A.stage.fame[0], gold: Math.round(goldPerFight(12, w.cfg) * A.stage.goldFights[0]!) } });
    const after = w.built.db.prepare('SELECT gold, jade, fame FROM characters WHERE id = ?').get(a.id) as any;
    expect(after.jade).toBe(before.jade + A.stage.jade[0]!);
    expect(after.gold).toBe(before.gold + r.json.claimed.reward.gold);
    expect(r.json.ambition.current).toMatchObject({ title: '勇卒', claimed: 1, canClaim: true, councilBonus: Math.round(A.councilBonusPerStage * 100) });
    const r2 = await a.call('POST', '/api/ambition/claim');
    expect(r2.json.claimed.title).toBe('驍將');
    expect((await a.call('POST', '/api/ambition/claim')).json.error.code).toBe('NOT_READY');
    expect((w.built.db.prepare('SELECT COUNT(*) AS n FROM ambition_stages WHERE character_id = ?').get(a.id) as any).n).toBe(2);
    expect((await view(a)).current.next.title).toBe('猛將');
  });

  it('改志有冷卻;換路之後原本立過的名還在,換回來不用重來', async () => {
    const w = await world();
    const a = await w.join('甲君', 12);
    w.built.db.prepare('UPDATE characters SET wins = 40 WHERE id = ?').run(a.id);
    await a.call('POST', '/api/ambition/choose', { path: 'valor' });
    await a.call('POST', '/api/ambition/claim');
    expect((await a.call('POST', '/api/ambition/choose', { path: 'valor' })).json.error.code).toBe('SAME');
    expect((await a.call('POST', '/api/ambition/choose', { path: 'command' })).json.error.code).toBe('COOLDOWN');
    const v = await view(a);
    expect(v.canSwitch).toBe(false);
    expect(v.switchAt).toBe(w.clock.t + A.switchDays * dayMs);
    w.clock.t += A.switchDays * dayMs;
    const c = await a.call('POST', '/api/ambition/choose', { path: 'command' });
    expect(c.json.ambition.current).toMatchObject({ id: 'command', claimed: 0, title: null });
    expect(c.json.ambition.paths.find((p: any) => p.id === 'valor')).toMatchObject({ claimed: 1, title: '勇卒' });
    w.clock.t += A.switchDays * dayMs;
    expect((await a.call('POST', '/api/ambition/choose', { path: 'valor' })).json.ambition.current).toMatchObject({ claimed: 1, title: '勇卒' });
  });

  it('評定的甲等、軍令狀、器重、歷練都算進志向的條件', async () => {
    const w = await world();
    const a = await w.join('甲君');
    await a.call('POST', '/api/hall/join');
    w.built.db.prepare('UPDATE faction_members SET contribution = 700 WHERE character_id = ?').run(a.id);
    await a.call('GET', '/api/council');
    w.built.db.prepare('UPDATE council_state SET favor = 25 WHERE character_id = ?').run(a.id);
    const ins = w.built.db.prepare("INSERT INTO council_terms (character_id, period_key, mission_id, pledge, target, progress, status, taken_at, settled_at, result, seen) VALUES (?, ?, 'win', ?, 10, 10, 'done', 0, 0, ?, 1)");
    for (let i = 1; i <= 4; i++) ins.run(a.id, -i, i === 1 ? 'vow' : 'normal', JSON.stringify({ grade: 'a' }));
    ins.run(a.id, -9, 'vow', JSON.stringify({ grade: 'c', vowFailed: true }));
    w.built.db.prepare('UPDATE characters SET g_cha = 2, g_int = 1, g_str = 4 WHERE id = ?').run(a.id);
    await a.call('POST', '/api/ambition/choose', { path: 'statecraft' });
    const v = await view(a);
    const sc = v.paths.find((p: any) => p.id === 'statecraft');
    expect(sc.stages[0].met).toBe(true);
    expect(sc.stages[1].met).toBe(true);
    expect(sc.stages[2].needs.map((n: any) => [n.metric, n.have, n.ok])).toEqual([['rank', 2, false], ['council_a', 4, false], ['growth_gov', 3, true]]);
    const cmd = v.paths.find((p: any) => p.id === 'command');
    expect(cmd.stages[2].needs.find((n: any) => n.metric === 'vows')).toMatchObject({ have: 1, ok: true });
    expect(v.paths.find((p: any) => p.id === 'valor').stages[2].needs.find((n: any) => n.metric === 'growth_war')).toMatchObject({ have: 3, ok: true });
  });
});

describe('志向與評定', () => {
  it('差事的賞賜依權重不同;立過名之後,本行的差事賞賜更多,不是本行的不變', async () => {
    const w = await world();
    const a = await w.join('甲君', 12);
    w.built.db.prepare('UPDATE characters SET wins = 40 WHERE id = ?').run(a.id);
    const key = Math.floor(w.built.game.dayKey() / C.periodDays);
    const run = async (missionId: string) => {
      const def = councilMissionById.get(missionId)!;
      const target = councilTarget(def.amount, 'normal', w.cfg);
      w.built.db.prepare('DELETE FROM council_terms WHERE character_id = ?').run(a.id);
      w.built.db.prepare("INSERT INTO council_terms (character_id, period_key, mission_id, pledge, target, progress, status, taken_at) VALUES (?, ?, ?, 'normal', ?, ?, 'active', 0)").run(a.id, key, missionId, target, target);
      return (await a.call('POST', '/api/council/report')).json.council.term.result as { fame: number };
    };
    const fame = (weight: number, bonus = 1) => Math.round(C.reward.fame * weight * bonus * C.reward.wandererFameMult);
    expect((await run('arena')).fame).toBe(fame(1));
    expect((await run('spar')).fame).toBe(fame(0.7));
    expect((await run('dungeon')).fame).toBe(fame(1.4));
    await a.call('POST', '/api/ambition/choose', { path: 'valor' });
    expect((await run('arena')).fame).toBe(fame(1));
    await a.call('POST', '/api/ambition/claim');
    expect(ambitionById.get('valor')!.kinds).toContain('arena');
    expect((await run('arena')).fame).toBe(fame(1, 1 + A.councilBonusPerStage));
    expect((await run('dungeon')).fame).toBe(fame(1.4));
  });

  it('目標總表:志向、評定、現在可以做的事三層', async () => {
    const w = await world();
    const a = await w.join('甲君', 12);
    const g0 = (await a.call('GET', '/api/goals')).json;
    expect(g0.ambition).toBeNull();
    expect(g0.council.term).toBeNull();
    expect(g0.council.proposals).toBeGreaterThanOrEqual(2);
    expect(g0.hints.some((h: any) => h.id === 'ambition' || h.id === 'council')).toBe(false);
    await a.call('POST', '/api/ambition/choose', { path: 'renown' });
    const cv = (await a.call('GET', '/api/council')).json;
    await a.call('POST', '/api/council/take', { missionId: cv.proposals[0].id, pledge: 'normal' });
    w.built.game.run(a.id, undefined, () => {
      w.built.game.events.emit({ type: 'ArenaWon', characterId: a.id } as GameEvent);
      return {};
    });
    const g = (await a.call('GET', '/api/goals')).json;
    expect(g.ambition).toMatchObject({ id: 'renown', claimed: 0 });
    expect(g.ambition.next.needs.find((n: any) => n.metric === 'cities')).toMatchObject({ have: 1, target: 2 });
    expect(g.council.term).toMatchObject({ status: 'active', title: cv.proposals[0].title });
    expect(g.council.endsAt).toBeGreaterThan(w.clock.t);
  });
});
