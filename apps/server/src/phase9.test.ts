import { afterEach, describe, expect, it } from 'vitest';
import { goldPerFight, type BalanceConfig } from '@sgz/core';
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
  set: (p: Player, cols: Record<string, number | string | null>) => void;
}

const open: BuiltApp[] = [];
let lastWorld: World | null = null;
afterEach(async () => {
  while (open.length) await open.pop()!.close().catch(() => {});
});

const H = 3_600_000;

async function world(config: BalanceConfig = balance, npc = false): Promise<World> {
  const clock = { t: 1_700_000_000_000 };
  let seed = 9100;
  const built = await buildApp({ dbPath: ':memory:', config, clock: () => clock.t, seedSource: () => ++seed, npc });
  open.push(built);
  lastWorld = { built } as World;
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

/** 超強的英雄:讓這個人所在的隊伍穩贏 */
const hero = (w: World, p: Player) => {
  w.set(p, { level: 30, t_str: 300, t_dex: 300, t_agi: 300, t_con: 300 });
  w.built.db.prepare("UPDATE items SET data = json_set(data, '$.minDamage', 5000, '$.maxDamage', 6000, '$.armor', 5000) WHERE character_id = ? AND location = 'equip' AND slot = 'weapon'").run(p.id);
};

let facCycle = 0;
async function mkGuild(p: Player, name: string, w?: World): Promise<string> {
  // 小隊效力於隊長仕官的勢力;依序換勢力,讓相鄰兩個小隊永遠不同勢力(勢力戰不能打同勢力)
  const fid = ['jiang', 'yi', 'court'][facCycle++ % 3]!;
  (w ?? lastWorld!).built.db.prepare('INSERT OR IGNORE INTO faction_members (character_id, faction_id, joined_at, contribution, salary_at) VALUES (?, ?, 0, 0, 0)').run(p.id, fid);
  const r = await p.call('POST', '/api/guild/create', { name });
  expect(r.status).toBe(200);
  return r.json.guild.id as string;
}
const gold = async (p: Player) => (await p.call('GET', '/api/character')).json.gold as number;

describe('公會戰:戰隊', () => {
  it('會長設定戰隊(最多 5 人、只能選自己公會的成員);一般成員不能設', async () => {
    const w = await world();
    const a = await w.join('甲會長');
    const b = await w.join('乙成員');
    const c = await w.join('丙路人');
    const gid = await mkGuild(a, '甲公會');
    await b.call('POST', '/api/guild/join', { guildId: gid });
    expect((await b.call('POST', '/api/guild/war/team', { memberIds: [b.id] })).json.error.code).toBe('FORBIDDEN');
    expect((await a.call('POST', '/api/guild/war/team', { memberIds: [c.id] })).json.error.code).toBe('NOT_MEMBER');
    expect((await a.call('POST', '/api/guild/war/team', { memberIds: [a.id, a.id] })).json.error.code).toBe('DUPLICATE');
    const ok = await a.call('POST', '/api/guild/war/team', { memberIds: [a.id, b.id] });
    expect(ok.status).toBe(200);
    expect(ok.json.team.map((t: any) => t.id)).toEqual([a.id, b.id]);
    expect(ok.json.candidates.every((x: any) => typeof x.inTeam === 'boolean')).toBe(true);
    const many = [a.id, b.id, 'x1', 'x2', 'x3', 'x4'];
    expect((await a.call('POST', '/api/guild/war/team', { memberIds: many })).json.error.code).toBe('TEAM_FULL');
    expect((await c.call('GET', '/api/guild/war')).json.inGuild).toBe(false);
  });

  it('離開公會或被踢出,會從戰隊裡拿掉', async () => {
    const w = await world();
    const a = await w.join('甲會長');
    const b = await w.join('乙成員');
    const c = await w.join('丙成員');
    const gid = await mkGuild(a, '甲公會');
    await b.call('POST', '/api/guild/join', { guildId: gid });
    await c.call('POST', '/api/guild/join', { guildId: gid });
    await a.call('POST', '/api/guild/war/team', { memberIds: [a.id, b.id, c.id] });
    await b.call('POST', '/api/guild/leave');
    await a.call('POST', '/api/guild/kick', { targetId: c.id });
    expect((await a.call('GET', '/api/guild/war')).json.team.map((t: any) => t.id)).toEqual([a.id]);
  });
});

describe('公會戰:挑戰', () => {
  const setup = async (w: World) => {
    const a = await w.join('甲會長');
    const b = await w.join('乙會長');
    const ga = await mkGuild(a, '甲公會');
    const gb = await mkGuild(b, '乙公會');
    return { a, b, ga, gb };
  };

  it('要有戰隊才能打;不能挑戰自己;一般成員不能發起', async () => {
    const w = await world();
    const { a, b, ga, gb } = await setup(w);
    const m = await w.join('甲成員');
    await m.call('POST', '/api/guild/join', { guildId: ga });
    expect((await a.call('POST', '/api/guild/war/challenge', { guildId: gb })).json.error.code).toBe('NO_TEAM');
    await a.call('POST', '/api/guild/war/team', { memberIds: [a.id] });
    expect((await a.call('POST', '/api/guild/war/challenge', { guildId: gb })).json.error.code).toBe('NO_TEAM');
    await b.call('POST', '/api/guild/war/team', { memberIds: [b.id] });
    expect((await a.call('POST', '/api/guild/war/challenge', { guildId: ga })).json.error.code).toBe('SELF');
    expect((await m.call('POST', '/api/guild/war/challenge', { guildId: gb })).json.error.code).toBe('FORBIDDEN');
    expect((await a.call('POST', '/api/guild/war/challenge', { guildId: 'nope' })).status).toBe(404);
  });

  it('打完留下戰報與勝負:雙方戰績更新,勝方出戰者拿到金幣與名聲', async () => {
    const w = await world();
    const { a, b, ga, gb } = await setup(w);
    hero(w, a);
    await a.call('POST', '/api/guild/war/team', { memberIds: [a.id] });
    await b.call('POST', '/api/guild/war/team', { memberIds: [b.id] });
    const g0 = await gold(a);
    const r = await a.call('POST', '/api/guild/war/challenge', { guildId: gb });
    expect(r.status).toBe(200);
    expect(r.json.war.won).toBe(true);
    expect(r.json.war.allies).toHaveLength(1);
    expect(r.json.war.enemies).toHaveLength(1);
    expect(r.json.war.rounds.length).toBeGreaterThan(0);
    expect(r.json.war.title).toContain('甲公會');
    expect(r.json.view.guild).toMatchObject({ wins: 1, losses: 0 });
    const expected = Math.round(goldPerFight(30, balance) * balance.guildWar.goldFights);
    expect(await gold(a)).toBe(g0 + expected);
    expect(r.json.war.rewards[a.id]).toMatchObject({ gold: expected, fame: balance.guildWar.fame });
    // 輸家沒有獎勵,戰績記一敗
    const row = w.built.db.prepare('SELECT war_wins, war_losses FROM guilds WHERE id = ?').get(gb) as any;
    expect(row).toEqual({ war_wins: 0, war_losses: 1 });
    void ga;
  });

  it('輸了:挑戰方沒有獎勵、戰績記一敗;守方的勝利出戰者拿獎勵', async () => {
    const w = await world();
    const { a, b, gb } = await setup(w);
    hero(w, b);
    await a.call('POST', '/api/guild/war/team', { memberIds: [a.id] });
    await b.call('POST', '/api/guild/war/team', { memberIds: [b.id] });
    const ga0 = await gold(a);
    const gb0 = await gold(b);
    const r = await a.call('POST', '/api/guild/war/challenge', { guildId: gb });
    expect(r.json.war.won).toBe(false);
    expect(await gold(a)).toBe(ga0);
    expect(await gold(b)).toBeGreaterThan(gb0);
  });

  it('冷卻與保護:挑戰方要休整,被挑戰方有保護期', async () => {
    const w = await world();
    const { a, b, ga, gb } = await setup(w);
    const c = await w.join('丙會長');
    const gc = await mkGuild(c, '丙公會');
    for (const [p] of [[a], [b], [c]] as Player[][]) await p!.call('POST', '/api/guild/war/team', { memberIds: [p!.id] });
    expect((await a.call('POST', '/api/guild/war/challenge', { guildId: gb })).status).toBe(200);
    expect((await a.call('POST', '/api/guild/war/challenge', { guildId: gc })).json.error.code).toBe('COOLDOWN');
    expect((await c.call('POST', '/api/guild/war/challenge', { guildId: gb })).json.error.code).toBe('SHIELDED');
    w.clock.t += balance.guildWar.shieldHours * H + 1000;
    expect((await c.call('POST', '/api/guild/war/challenge', { guildId: gb })).status).toBe(200);
    w.clock.t += balance.guildWar.cooldownHours * H + 1000;
    expect((await a.call('POST', '/api/guild/war/challenge', { guildId: gc })).status).toBe(200);
    void ga;
  });

  it('同一組對手 24 小時內只有第一場有獎勵(防止互相刷)', async () => {
    const w = await world();
    const { a, b, gb } = await setup(w);
    hero(w, a);
    await a.call('POST', '/api/guild/war/team', { memberIds: [a.id] });
    await b.call('POST', '/api/guild/war/team', { memberIds: [b.id] });
    const first = await a.call('POST', '/api/guild/war/challenge', { guildId: gb });
    expect(Object.keys(first.json.war.rewards)).toHaveLength(1);
    const g1 = await gold(a);
    w.clock.t += (balance.guildWar.cooldownHours + 1) * H;
    const second = await a.call('POST', '/api/guild/war/challenge', { guildId: gb });
    expect(second.status).toBe(200);
    expect(second.json.war.won).toBe(true);
    expect(Object.keys(second.json.war.rewards)).toHaveLength(0);
    expect(await gold(a)).toBe(g1);
    // 戰績仍然記錄
    expect(second.json.view.guild.wins).toBe(2);
    w.clock.t += (balance.guildWar.rewardCooldownHours + 1) * H;
    const third = await a.call('POST', '/api/guild/war/challenge', { guildId: gb });
    expect(Object.keys(third.json.war.rewards)).toHaveLength(1);
  });

  it('同一個人在 24 小時內領獎有次數上限:第三個小隊再送勝場也沒有獎勵,戰績照記', async () => {
    const w = await world({ ...balance, guildWar: { ...balance.guildWar, rewardsPerPerson: 1 } });
    const { a, b, gb } = await setup(w);
    const c = await w.join('丙會長');
    const gc = await mkGuild(c, '丙公會');
    hero(w, a);
    for (const p of [a, b, c]) await p.call('POST', '/api/guild/war/team', { memberIds: [p.id] });
    const first = await a.call('POST', '/api/guild/war/challenge', { guildId: gb });
    expect(first.json.war.won).toBe(true);
    expect(Object.keys(first.json.war.rewards)).toEqual([a.id]);
    const g1 = await gold(a);
    w.clock.t += (balance.guildWar.cooldownHours + 1) * H;
    // 換一組對手(不受「同一組對手」的限制),但甲今天已經領過一次
    const second = await a.call('POST', '/api/guild/war/challenge', { guildId: gc });
    expect(second.status).toBe(200);
    expect(second.json.war.won).toBe(true);
    expect(Object.keys(second.json.war.rewards)).toHaveLength(0);
    expect(await gold(a)).toBe(g1);
    expect(second.json.view.guild.wins).toBe(2);
    expect(second.json.view.rules.rewardsPerPerson).toBe(1);
    // 過了一天又可以領
    w.clock.t += (balance.guildWar.rewardCooldownHours + 1) * H;
    const third = await a.call('POST', '/api/guild/war/challenge', { guildId: gc });
    expect(Object.keys(third.json.war.rewards)).toEqual([a.id]);
  });

  it('戰報:雙方成員看得到,外人看不到;戰報可以重複讀取而且不變', async () => {
    const w = await world();
    const { a, b, gb } = await setup(w);
    const outsider = await w.join('路人');
    await a.call('POST', '/api/guild/war/team', { memberIds: [a.id] });
    await b.call('POST', '/api/guild/war/team', { memberIds: [b.id] });
    const r = await a.call('POST', '/api/guild/war/challenge', { guildId: gb });
    const id = r.json.id;
    expect((await b.call('GET', `/api/guild/wars/${id}`)).json).toEqual(r.json.war);
    expect((await a.call('GET', `/api/guild/wars/${id}`)).json).toEqual(r.json.war);
    expect((await outsider.call('GET', `/api/guild/wars/${id}`)).status).toBe(403);
    expect((await a.call('GET', '/api/guild/wars/none')).status).toBe(404);
    expect((await a.call('GET', '/api/guild/war')).json.history[0]).toMatchObject({ id, mine: 'attacker' });
  });

  it('用的是出戰者「現在」的職業與技能:有技能的戰隊戰報會出現技能名稱', async () => {
    const w = await world();
    const { a, b, gb } = await setup(w);
    hero(w, a);
    await a.call('POST', '/api/skills/class', { classId: 'wu' });
    await a.call('POST', '/api/skills/learn', { skillId: 'w1' });
    await a.call('POST', '/api/guild/war/team', { memberIds: [a.id] });
    await b.call('POST', '/api/guild/war/team', { memberIds: [b.id] });
    const r = await a.call('POST', '/api/guild/war/challenge', { guildId: gb });
    const text = (r.json.war.rounds as Array<{ lines: string[] }>).flatMap((x) => x.lines).join('\n');
    expect(text).toContain('痛擊');
  });

  it('同時送出兩次挑戰(同一個冪等鍵)只打一場', async () => {
    const w = await world();
    const { a, b, gb } = await setup(w);
    await a.call('POST', '/api/guild/war/team', { memberIds: [a.id] });
    await b.call('POST', '/api/guild/war/team', { memberIds: [b.id] });
    const h = { 'idempotency-key': 'gw-1' };
    const x = await a.call('POST', '/api/guild/war/challenge', { guildId: gb }, h);
    const y = await a.call('POST', '/api/guild/war/challenge', { guildId: gb }, h);
    expect(x.status).toBe(200);
    expect(y.status).toBe(200);
    expect((w.built.db.prepare('SELECT COUNT(*) AS n FROM guild_wars').get() as { n: number }).n).toBe(1);
  });

  it('解散公會會清掉戰隊與戰報;排行榜有公會戰', async () => {
    const w = await world();
    const { a, b, ga, gb } = await setup(w);
    await a.call('POST', '/api/guild/war/team', { memberIds: [a.id] });
    await b.call('POST', '/api/guild/war/team', { memberIds: [b.id] });
    await a.call('POST', '/api/guild/war/challenge', { guildId: gb });
    const lb = (await a.call('GET', '/api/leaderboard/guildwar')).json;
    expect(lb.entries).toHaveLength(2);
    expect(lb.entries[0].value).toBeGreaterThanOrEqual(lb.entries[1].value);
    expect((await a.call('POST', '/api/guild/disband')).status).toBe(200);
    expect((w.built.db.prepare('SELECT COUNT(*) AS n FROM guild_wars').get() as { n: number }).n).toBe(0);
    expect((w.built.db.prepare('SELECT COUNT(*) AS n FROM guild_war_team WHERE guild_id = ?').get(ga) as { n: number }).n).toBe(0);
  });
});

describe('公會戰:NPC 公會', () => {
  it('可以挑戰 NPC 公會練手;NPC 勝了沒有人拿獎勵,打贏 NPC 才拿獎勵', async () => {
    const w = await world(balance, true);
    const a = await w.join('挑戰者');
    await mkGuild(a, '挑戰公會');
    await a.call('POST', '/api/guild/war/team', { memberIds: [a.id] });
    const v = (await a.call('GET', '/api/guild/war')).json;
    const npcs = v.rivals.filter((r: any) => r.npc);
    expect(npcs.length).toBe(3);
    expect(npcs.every((r: any) => r.team >= 1)).toBe(true);
    const weak = npcs.find((r: any) => r.name === '半月商盟')!;
    const g0 = await gold(a);
    const lose = await a.call('POST', '/api/guild/war/challenge', { guildId: weak.id });
    expect(lose.status).toBe(200);
    if (!lose.json.war.won) expect(await gold(a)).toBe(g0);
    expect(lose.json.war.enemies.length).toBeGreaterThanOrEqual(3);
    // 變強再打一次(隔夜),會贏並拿到獎勵
    hero(w, a);
    w.clock.t += (balance.guildWar.cooldownHours + 1) * H;
    const win = await a.call('POST', '/api/guild/war/challenge', { guildId: v.rivals.find((r: any) => r.name === '白楊驛').id });
    expect(win.json.war.won).toBe(true);
    expect(Object.keys(win.json.war.rewards)).toContain(a.id);
  });

  it('NPC 公會的戰隊不用設定,也沒有人需要登入就能被挑戰', async () => {
    const w = await world(balance, true);
    const a = await w.join('挑戰者');
    await mkGuild(a, '挑戰公會');
    await a.call('POST', '/api/guild/war/team', { memberIds: [a.id] });
    const v = (await a.call('GET', '/api/guild/war')).json;
    for (const g of v.rivals.filter((r: any) => r.npc)) {
      w.clock.t += (balance.guildWar.cooldownHours + 1) * H;
      expect((await a.call('POST', '/api/guild/war/challenge', { guildId: g.id })).status).toBe(200);
    }
  });
});

describe('資料庫', () => {
  it('migration 到第 9 版', async () => {
    const w = await world();
    const v = w.built.db.prepare('SELECT version FROM schema_migrations ORDER BY version').all() as Array<{ version: number }>;
    expect(v.at(-1)!.version).toBe(23);
  });
});
