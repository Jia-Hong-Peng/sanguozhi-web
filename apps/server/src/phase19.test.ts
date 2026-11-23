import { afterEach, describe, expect, it } from 'vitest';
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
}

const open: BuiltApp[] = [];
afterEach(async () => {
  while (open.length) await open.pop()!.close().catch(() => {});
});

const H = 3_600_000;
const DAY = balance.calendar.realHoursPerGameDay * H;

async function world(): Promise<World> {
  const clock = { t: 1_700_000_000_000 };
  let seed = 9900;
  const built = await buildApp({ dbPath: ':memory:', config: balance, clock: () => clock.t, seedSource: () => ++seed, npc: false });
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
  return { built, clock, join };
}

const goto = (w: World, year: number, month: number) => {
  const epoch = Number((w.built.db.prepare("SELECT value FROM meta WHERE key = 'world_epoch'").get() as any).value);
  w.clock.t = epoch + (((year - balance.calendar.startYear) * 360 + (month - 1) * 30) * DAY + DAY / 2) / balance.gameSpeed;
};
const enlist = (w: World, p: Player, faction: string) =>
  w.built.db.prepare('INSERT OR REPLACE INTO faction_members (character_id, faction_id, joined_at, contribution, salary_at) VALUES (?, ?, 0, 0, 0)').run(p.id, faction);
const contributionOf = (w: World, p: Player) => (w.built.db.prepare('SELECT contribution FROM faction_members WHERE character_id = ?').get(p.id) as any).contribution as number;
const emit = (w: World, p: Player, e: Record<string, unknown>) => w.built.game.events.emit({ characterId: p.id, ...e } as never);

async function finishTurbanQuest(w: World, p: Player) {
  w.built.db.prepare("UPDATE characters SET city_id = 'xuchang' WHERE id = ?").run(p.id);
  await p.call('POST', '/api/story/sq_turban_clear/accept', {});
  for (let i = 0; i < 12; i++) emit(w, p, { type: 'MonsterDefeated', enemyId: 'turban', boss: false });
  return p.call('POST', '/api/story/sq_turban_clear/claim', { choice: 'assault' });
}

describe('歷史與劇情接上戰功與勢力', () => {
  it('時代的主角勢力在期間內戰功加成;其他勢力與時代結束後沒有', async () => {
    const w = await world();
    const a = await w.join('甲君');
    enlist(w, a, 'court');
    goto(w, 184, 3); // 黃巾之亂:京畿朝廷、荊襄府
    expect(w.built.game.eraMeritMult(a.id)).toBe(balance.merit.eraFactionMult);
    expect(w.built.game.addMerit(a.id, 10)).toBe(Math.round(10 * balance.merit.eraFactionMult));
    enlist(w, a, 'yi');
    expect(w.built.game.eraMeritMult(a.id)).toBe(1);
    expect(w.built.game.addMerit(a.id, 10)).toBe(10);
    enlist(w, a, 'court');
    goto(w, 186, 1); // 時代已結束
    expect(w.built.game.eraMeritMult(a.id)).toBe(1);
    // 沒仕官:不累積
    const b = await w.join('乙君');
    expect(w.built.game.addMerit(b.id, 10)).toBe(0);
  });

  it('戰鬥勝利的戰功也套用時代加成', async () => {
    const w = await world();
    const a = await w.join('甲君');
    enlist(w, a, 'jing');
    goto(w, 184, 3);
    emit(w, a, { type: 'BattleWon', source: 'arena' });
    expect(contributionOf(w, a)).toBe(Math.round(balance.merit.arenaWin * balance.merit.eraFactionMult));
  });

  it('劇情任務領獎同時替勢力累積戰功;時代主角勢力有加成;沒仕官不影響領獎', async () => {
    const w = await world();
    const a = await w.join('甲君');
    enlist(w, a, 'court');
    goto(w, 184, 3);
    const r = await finishTurbanQuest(w, a);
    expect(r.status).toBe(200);
    expect(r.json.contribution).toBe(Math.round(balance.merit.storyQuest * balance.merit.eraFactionMult));
    expect(contributionOf(w, a)).toBe(r.json.contribution);

    const c = await w.join('丙君');
    const r2 = await finishTurbanQuest(w, c);
    expect(r2.status).toBe(200);
    expect(r2.json.contribution).toBe(0);
  });

  it('史書的時代資料列出主角勢力', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goto(w, 184, 3);
    const h = (await a.call('GET', '/api/history')).json;
    const era = h.eras.find((e: any) => e.name === '黃巾之亂');
    expect(era.factions.map((f: any) => f.id)).toEqual(['court', 'jing']);
    expect(era.factions[0].name).toBe('京畿朝廷');
  });
});
