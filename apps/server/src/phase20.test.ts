import { afterEach, describe, expect, it } from 'vitest';
import { expToNext, type BalanceConfig } from '@sgz/core';
import { balance } from '@sgz/data';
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
  let seed = 4400;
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
    built.db.prepare('UPDATE characters SET level = 14, gold = 1000000 WHERE id = ?').run(p.id);
    return p;
  };
  return { built, cfg, clock, join };
}

/** 一個「遊戲日」(24 遊戲小時)的真實毫秒:交情的每日上限用這個尺度。 */
const dayMs = (w: World) => 86_400_000 / w.cfg.gameSpeed;
const gameMin = (w: World, m: number) => (m * 60_000) / w.cfg.gameSpeed;

/** 跳到某年某月,再對齊到下一個遊戲日的開頭(之後幾個小時內都在同一個遊戲日)。 */
const goto = (w: World, year: number, month: number) => {
  const epoch = Number((w.built.db.prepare("SELECT value FROM meta WHERE key = 'world_epoch'").get() as any).value);
  const day = (w.cfg.calendar.realHoursPerGameDay * H) / w.cfg.gameSpeed;
  const t = epoch + ((year - w.cfg.calendar.startYear) * 360 + (month - 1) * 30) * day + day / 2;
  w.clock.t = epoch + Math.ceil((t - epoch) / dayMs(w)) * dayMs(w) + 1000;
};
const place = (w: World, p: Player, cityId: string) => w.built.db.prepare('UPDATE characters SET city_id = ?, travel_to = NULL, travel_arrives_at = NULL WHERE id = ?').run(cityId, p.id);
const setFame = (w: World, p: Player, fame: number) => w.built.db.prepare('UPDATE characters SET fame = ? WHERE id = ?').run(fame, p.id);
const bondOf = (w: World, p: Player, fig: string) => (w.built.db.prepare('SELECT points FROM bonds WHERE character_id = ? AND figure_id = ?').get(p.id, fig) as any)?.points as number | undefined;
const setBond = (w: World, p: Player, fig: string, points: number) =>
  w.built.db.prepare('INSERT INTO bonds (character_id, figure_id, points, day_key, day_gain, met_at) VALUES (?, ?, ?, -1, 0, 0) ON CONFLICT(character_id, figure_id) DO UPDATE SET points = excluded.points').run(p.id, fig, points);
const spar = (p: Player, fig: string) => p.call('POST', '/api/city/spar', { target: `fig:${fig}` });

// 185 年:盧植(良才)在鄴,皇甫嵩(英才)在許昌
describe('交情', () => {
  it('和歷史人物切磋累積交情;同一位人物每個遊戲日有上限,隔天才能再增加', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goto(w, 185, 1);
    place(w, a, 'ye');
    const first = await spar(a, 'luzhi');
    expect(first.status).toBe(200);
    const one = bondOf(w, a, 'luzhi')!;
    expect([w.cfg.bonds.spar, w.cfg.bonds.sparWin]).toContain(one);
    for (let i = 0; i < 4; i++) {
      w.clock.t += gameMin(w, w.cfg.city.sparCooldownMinutes + 1);
      expect((await spar(a, 'luzhi')).status).toBe(200);
    }
    expect(bondOf(w, a, 'luzhi')).toBe(w.cfg.bonds.dailyCap);
    w.clock.t += dayMs(w);
    await spar(a, 'luzhi');
    expect(bondOf(w, a, 'luzhi')).toBeGreaterThan(w.cfg.bonds.dailyCap);
  });

  it('英才以上的人物要有名望才開始累積;沒到之前可以切磋,但交情是 0', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goto(w, 185, 1);
    place(w, a, 'xuchang');
    expect((await spar(a, 'huangfusong')).status).toBe(200);
    expect(bondOf(w, a, 'huangfusong')).toBe(0);
    const row = (await a.call('GET', '/api/bonds')).json.figures.find((f: any) => f.id === 'huangfusong');
    expect(row.met).toBe(true);
    expect(row.gate).toEqual({ need: w.cfg.bonds.fameGate.A, have: 0 });
    setFame(w, a, w.cfg.bonds.fameGate.A);
    w.clock.t += gameMin(w, w.cfg.city.sparCooldownMinutes + 1);
    await spar(a, 'huangfusong');
    expect(bondOf(w, a, 'huangfusong')).toBeGreaterThan(0);
  });

  it('同勢力的人物交情 ×1.5(皇甫嵩 185 年屬群雄,沒有對應勢力;曹操 197 年屬曹魏=豫潁盟)', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const b = await w.join('乙君');
    goto(w, 197, 1);
    for (const p of [a, b]) {
      place(w, p, 'xuchang');
      setFame(w, p, w.cfg.bonds.fameGate.S);
    }
    w.built.db.prepare("INSERT INTO faction_members (character_id, faction_id, joined_at, contribution, salary_at) VALUES (?, 'yu', 0, 0, 0)").run(a.id);
    const ra = await spar(a, 'caocao');
    const rb = await spar(b, 'caocao');
    const base = (won: boolean) => (won ? w.cfg.bonds.sparWin : w.cfg.bonds.spar);
    const wonOf = (r: any, p: Player) => !!(w.built.db.prepare('SELECT won FROM battles WHERE id = ?').get(r.json.battleId) as any).won && !!p;
    expect(bondOf(w, a, 'caocao')).toBe(base(wonOf(ra, a)) * w.cfg.bonds.sameFactionMult);
    expect(bondOf(w, b, 'caocao')).toBe(base(wonOf(rb, b)));
  });

  it('請教:相識之後和他切磋經驗提高', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const b = await w.join('乙君');
    goto(w, 185, 1);
    place(w, a, 'ye');
    place(w, b, 'ye');
    setBond(w, a, 'luzhi', w.cfg.bonds.tiers[0]);
    const ra = await spar(a, 'luzhi');
    const rb = await spar(b, 'luzhi');
    expect(ra.json.consult).toBe(true);
    expect(rb.json.consult).toBe(false);
    const expOf = (r: any) => {
      const row = w.built.db.prepare('SELECT won, rewards FROM battles WHERE id = ?').get(r.json.battleId) as any;
      return { won: !!row.won, exp: JSON.parse(row.rewards).exp as number };
    };
    const sparExp = (won: boolean, bonus: number) => Math.max(1, Math.round(expToNext(14, w.cfg) * w.cfg.city.sparExpPct * (won ? 1 : w.cfg.city.sparLossFactor) * (1 + bonus)));
    expect(expOf(ra).exp).toBe(sparExp(expOf(ra).won, w.cfg.bonds.consultExpBonus));
    expect(expOf(rb).exp).toBe(sparExp(expOf(rb).won, 0));
    // 見聞已移除:切磋的回應不再帶見聞
    expect(ra.json).not.toHaveProperty('encounter');
  });

  it('完成他發的劇情任務 +15,不受每日上限', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goto(w, 184, 6);
    place(w, a, 'xuchang');
    setFame(w, a, w.cfg.bonds.fameGate.A);
    setBond(w, a, 'huangfusong', 0);
    w.built.db.prepare('UPDATE bonds SET day_key = ?, day_gain = ? WHERE character_id = ?').run(w.built.game.dayKey(), w.cfg.bonds.dailyCap, a.id);
    expect((await a.call('POST', '/api/story/sq_turban_clear/accept', {})).status).toBe(200);
    for (let i = 0; i < 12; i++) w.built.game.events.emit({ type: 'MonsterDefeated', characterId: a.id, enemyId: 'turban', boss: false });
    expect((await a.call('POST', '/api/story/sq_turban_clear/claim', { choice: 'assault' })).status).toBe(200);
    expect(bondOf(w, a, 'huangfusong')).toBe(w.cfg.bonds.story);
  });

  it('名將錄只列出見過的人與同城的人;還沒登場的人不會出現;人物退場後標為故交', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goto(w, 185, 1);
    place(w, a, 'ye');
    let v = (await a.call('GET', '/api/bonds')).json;
    expect(v.figures.map((f: any) => f.id)).toEqual(['luzhi']);
    expect(v.figures[0]).toMatchObject({ here: true, met: false, tier: 0, tierName: '素昧', status: 'active' });
    await spar(a, 'luzhi');
    place(w, a, 'xinye');
    v = (await a.call('GET', '/api/bonds')).json;
    expect(v.figures.find((f: any) => f.id === 'luzhi')).toMatchObject({ here: false, met: true });
    expect(v.figures.some((f: any) => f.id === 'zhugeliang')).toBe(false);
    goto(w, 193, 1); // 盧植 192 年退場
    v = (await a.call('GET', '/api/bonds')).json;
    expect(v.figures.find((f: any) => f.id === 'luzhi')).toMatchObject({ status: 'gone', cityName: null });
    expect(bondOf(w, a, 'luzhi')).toBeGreaterThan(0);
  });
});

describe('年表', () => {
  it('全服第一位通關關隘、第一位達到名望稱號各只記一筆;史書與城內頁讀得到', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const b = await w.join('乙君');
    w.built.game.events.emit({ type: 'DungeonCompleted', characterId: a.id, dungeonId: 'cao_tomb' });
    w.built.game.events.emit({ type: 'DungeonCompleted', characterId: b.id, dungeonId: 'cao_tomb' });
    w.built.game.events.emit({ type: 'FameChanged', characterId: b.id, fame: w.cfg.chronicle.fameFirstFrom });
    w.built.game.events.emit({ type: 'FameChanged', characterId: a.id, fame: w.cfg.chronicle.fameFirstFrom });
    w.built.game.events.emit({ type: 'FameChanged', characterId: a.id, fame: 99 });
    w.built.game.addChronicle('capture', '甲勢力攻下新野。', { cityId: 'xinye', factionId: 'jing' });
    const h = (await a.call('GET', '/api/history')).json;
    const texts = h.chronicle.map((c: any) => c.text);
    expect(texts.filter((t: string) => t.includes('第一位通關'))).toEqual([expect.stringContaining('甲君')]);
    expect(texts.filter((t: string) => t.includes('州郡名士'))).toEqual([expect.stringContaining('乙君')]);
    expect(h.chronicle[0]).toMatchObject({ text: '甲勢力攻下新野。', cityName: '新野', year: expect.any(Number) });
    const city = (await a.call('GET', '/api/city')).json;
    expect(city.chronicle.map((c: any) => c.text)).toEqual(['甲勢力攻下新野。']);
  });

  it('第一位和某人物結為知交的人記入年表', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goto(w, 185, 1);
    place(w, a, 'ye');
    setBond(w, a, 'luzhi', w.cfg.bonds.tiers[2] - 1);
    await spar(a, 'luzhi');
    const h = (await a.call('GET', '/api/history')).json;
    expect(h.chronicle.map((c: any) => c.text)).toContain('甲君成為第一位與盧植結為知交的人。');
  });
});

describe('名望與遷移', () => {
  it('名望的稱號和官階分開:布衣 → 鄉里知名 → 郡中名士 …', async () => {
    const w = await world();
    const a = await w.join('甲君');
    expect((await a.call('GET', '/api/character')).json.rank).toBe('布衣');
    setFame(w, a, 1500);
    expect((await a.call('GET', '/api/character')).json.rank).toBe('州郡名士');
  });

  it('交情與年表的表還在;見聞錄與其他拿掉的系統的表在遷移 32 刪掉', async () => {
    const w = await world();
    const v = w.built.db.prepare('SELECT version FROM schema_migrations ORDER BY version').all() as any[];
    expect(v.at(-1)!.version).toBe(33);
    const has = (t: string) => !!w.built.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
    for (const t of ['bonds', 'chronicle']) expect(has(t), t).toBe(true);
    for (const t of ['quests', 'trial_clears', 'market_listings', 'intel', 'intrigue_cd', 'officers', 'guild_war_team', 'guild_wars', 'companions', 'companion_invites', 'encounter_log', 'prospects', 'mentor_cooldowns']) expect(has(t), t).toBe(false);
    const cols = (t: string) => (w.built.db.prepare(`PRAGMA table_info(${t})`).all() as any[]).map((c) => c.name as string);
    for (const c of ['act_kind', 'act_city', 'act_started_at', 'act_ends_at', 'act_hours', 'home_city', 'home_set_at']) expect(cols('characters'), c).not.toContain(c);
    expect(cols('dungeon_runs')).not.toContain('trial');
    for (const c of ['war_wins', 'war_losses', 'war_last_at', 'war_shield_until']) expect(cols('guilds'), c).not.toContain(c);
  });
});
