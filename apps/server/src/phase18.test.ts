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
  join: (name: string) => Promise<Player>;
}

const open: BuiltApp[] = [];
afterEach(async () => {
  while (open.length) await open.pop()!.close().catch(() => {});
});

async function world(): Promise<World> {
  const clock = { t: 1_700_000_000_000 };
  let seed = 9800;
  const built = await buildApp({ dbPath: ':memory:', config: balance, clock: () => clock.t, seedSource: () => ++seed, npc: true });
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
  return { built, join };
}

const enlist = (w: World, p: Player, faction: string) =>
  w.built.db.prepare('INSERT OR REPLACE INTO faction_members (character_id, faction_id, joined_at, contribution, salary_at) VALUES (?, ?, 0, 0, 0)').run(p.id, faction);
const squadFaction = (w: World, gid: string) => (w.built.db.prepare('SELECT faction_id FROM guilds WHERE id = ?').get(gid) as any).faction_id as string | null;
const inSquad = (w: World, p: Player) => !!w.built.db.prepare('SELECT 1 FROM guild_members WHERE character_id = ?').get(p.id);
const contributionOf = (w: World, p: Player) => (w.built.db.prepare('SELECT contribution FROM faction_members WHERE character_id = ?').get(p.id) as any).contribution as number;

const hero = (w: World, p: Player) => {
  w.built.db.prepare('UPDATE characters SET level = 30, t_str = 300, t_dex = 300, t_agi = 300, t_con = 300 WHERE id = ?').run(p.id);
  w.built.db.prepare("UPDATE items SET data = json_set(data, '$.minDamage', 5000, '$.maxDamage', 6000, '$.armor', 5000) WHERE character_id = ? AND location = 'equip' AND slot = 'weapon'").run(p.id);
};

describe('公會併入勢力:小隊效力於勢力', () => {
  it('小隊效力於隊長仕官的勢力;沒仕官的隊長就是無所屬;NPC 小隊固定效力於某勢力', async () => {
    const w = await world();
    const a = await w.join('甲隊長');
    const b = await w.join('乙隊長');
    enlist(w, a, 'yi');
    const ga = (await a.call('POST', '/api/guild/create', { name: '蜀道隊' })).json.guild;
    const gb = (await b.call('POST', '/api/guild/create', { name: '散人隊' })).json.guild;
    expect(ga.faction).toEqual({ id: 'yi', name: '益州府' });
    expect(gb.faction).toBeNull();
    expect(squadFaction(w, 'g_wind')).toBe('jing');
    expect(squadFaction(w, 'g_iron')).toBe('ji');
    expect(squadFaction(w, 'g_moon')).toBe('yu');
  });

  it('加入小隊:已仕官於別的勢力不能加入;沒仕官或同勢力可以', async () => {
    const w = await world();
    const a = await w.join('甲隊長');
    const x = await w.join('丙異鄉');
    const y = await w.join('丁散人');
    const z = await w.join('戊同鄉');
    enlist(w, a, 'yi');
    const gid = (await a.call('POST', '/api/guild/create', { name: '蜀道隊' })).json.guild.id as string;
    enlist(w, x, 'jiang');
    enlist(w, z, 'yi');
    const r = await x.call('POST', '/api/guild/join', { guildId: gid });
    expect(r.json.error.code).toBe('FACTION_MISMATCH');
    expect((await y.call('POST', '/api/guild/join', { guildId: gid })).status).toBe(200);
    expect((await z.call('POST', '/api/guild/join', { guildId: gid })).status).toBe(200);
  });

  it('成員仕官於別的勢力時退出小隊與戰隊;隊長換勢力時小隊跟著換,沒仕官的成員留著', async () => {
    const w = await world();
    const a = await w.join('甲隊長');
    const m = await w.join('乙成員');
    const n = await w.join('丙成員');
    enlist(w, a, 'yi');
    const gid = (await a.call('POST', '/api/guild/create', { name: '蜀道隊' })).json.guild.id as string;
    await m.call('POST', '/api/guild/join', { guildId: gid });
    await n.call('POST', '/api/guild/join', { guildId: gid });
    await a.call('POST', '/api/guild/war/team', { memberIds: [a.id, m.id] });
    // 乙成員改仕官於江東(經由事件),應該被請出小隊與戰隊
    enlist(w, m, 'jiang');
    w.built.game.events.emit({ type: 'FactionJoined', characterId: m.id });
    expect(inSquad(w, m)).toBe(false);
    expect(w.built.db.prepare('SELECT 1 FROM guild_war_team WHERE character_id = ?').get(m.id)).toBeUndefined();
    // 隊長離開勢力:小隊變成無所屬,成員不受影響
    w.built.db.prepare('DELETE FROM faction_members WHERE character_id = ?').run(a.id);
    w.built.game.events.emit({ type: 'FactionLeft', characterId: a.id });
    expect(squadFaction(w, gid)).toBeNull();
    expect(inSquad(w, n)).toBe(true);
    // 隊長改仕官於江東:小隊跟著換;沒仕官的丙留下
    enlist(w, a, 'jiang');
    w.built.game.events.emit({ type: 'FactionJoined', characterId: a.id });
    expect(squadFaction(w, gid)).toBe('jiang');
    expect(inSquad(w, n)).toBe(true);
    // 丙仕官於益州(和小隊不同),被請出
    enlist(w, n, 'yi');
    w.built.game.events.emit({ type: 'FactionJoined', characterId: n.id });
    expect(inSquad(w, n)).toBe(false);
  });
});

describe('勢力戰', () => {
  it('隊長沒仕官、對方無所屬、同勢力都不能打;跨勢力才能打,勝方出戰者替自己的勢力累積戰功;勢力戰績加總', async () => {
    const w = await world();
    const a = await w.join('甲隊長');
    const b = await w.join('乙隊長');
    const c = await w.join('丙隊長');
    const d = await w.join('丁隊長');
    const ga = (await a.call('POST', '/api/guild/create', { name: '無所屬隊' })).json.guild.id as string;
    enlist(w, b, 'yi');
    const gb = (await b.call('POST', '/api/guild/create', { name: '蜀道隊' })).json.guild.id as string;
    enlist(w, c, 'yi');
    const gc = (await c.call('POST', '/api/guild/create', { name: '蜀山隊' })).json.guild.id as string;
    enlist(w, d, 'jiang');
    const gd = (await d.call('POST', '/api/guild/create', { name: '江東隊' })).json.guild.id as string;
    hero(w, b);
    for (const p of [a, b, c, d]) await p.call('POST', '/api/guild/war/team', { memberIds: [p.id] });
    expect(squadFaction(w, ga)).toBeNull();
    expect((await a.call('POST', '/api/guild/war/challenge', { guildId: gb })).json.error.code).toBe('NO_FACTION');
    expect((await b.call('POST', '/api/guild/war/challenge', { guildId: ga })).json.error.code).toBe('NO_FACTION');
    expect((await b.call('POST', '/api/guild/war/challenge', { guildId: gc })).json.error.code).toBe('SAME_FACTION');
    const before = contributionOf(w, b);
    const r = await b.call('POST', '/api/guild/war/challenge', { guildId: gd });
    expect(r.status).toBe(200);
    expect(r.json.war.won).toBe(true);
    expect(contributionOf(w, b) - before).toBe(balance.guildWar.contribution);
    const view = (await b.call('GET', '/api/guild/war')).json;
    expect(view.myFaction.id).toBe('yi');
    expect(view.standings.find((s: any) => s.id === 'yi').wins).toBe(1);
    expect(view.standings.find((s: any) => s.id === 'jiang').losses).toBe(1);
    expect(view.rivals.find((x: any) => x.id === gd).canFight).toBe(true);
    expect(view.rivals.find((x: any) => x.id === gc).canFight).toBe(false);
  });
});
