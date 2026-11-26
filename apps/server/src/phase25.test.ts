import { afterEach, describe, expect, it } from 'vitest';
import { expToNext, goldPerFight, rivalAbandonFame, visitGiftCost, visitLearnExp, type BalanceConfig } from '@sgz/core';
import { RIVAL_DECLARE, SWORN_OATHS, VISIT_CHAT, VISIT_GIFT, VISIT_LEARN, VISIT_OPENINGS, balance, figures } from '@sgz/data';
import { buildApp, type BuiltApp } from './app';
import { AssistService } from './assist';
import { BondService } from './bonds';
import { HistoryService } from './history';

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
  let seed = 9900;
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
    p.token = (await p.call('POST', '/api/auth/register', { username: `rel${n}`, password: 'secret123' })).json.token;
    p.id = (await p.call('POST', '/api/character', { name, gender: 'male', avatar: n % 12 })).json.id;
    built.db.prepare('UPDATE characters SET level = 14, gold = 1000000 WHERE id = ?').run(p.id);
    return p;
  };
  return { built, cfg, clock, join };
}

const X = balance.relations;
const dayMs = (w: World) => 86_400_000 / w.cfg.gameSpeed;
const goto = (w: World, year: number, month: number) => {
  const epoch = Number((w.built.db.prepare("SELECT value FROM meta WHERE key = 'world_epoch'").get() as any).value);
  const day = (w.cfg.calendar.realHoursPerGameDay * H) / w.cfg.gameSpeed;
  const t = epoch + ((year - w.cfg.calendar.startYear) * 360 + (month - 1) * 30) * day + day / 2;
  w.clock.t = epoch + Math.ceil((t - epoch) / dayMs(w)) * dayMs(w) + 1000;
};
const row = (w: World, p: Player) => w.built.db.prepare('SELECT * FROM characters WHERE id = ?').get(p.id) as any;
const set = (w: World, p: Player, cols: Record<string, number | string | null>) => {
  const keys = Object.keys(cols);
  w.built.db.prepare(`UPDATE characters SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => cols[k]!), p.id);
};
const place = (w: World, p: Player, cityId: string) => set(w, p, { city_id: cityId, travel_to: null, travel_arrives_at: null });
const refill = (w: World, p: Player) => set(w, p, { exp_points: 30, exp_points_updated_at: w.clock.t });
const noGrowth = { g_str: 0, g_dex: 0, g_agi: 0, g_con: 0, g_cha: 0, g_int: 0 };
const growth = (w: World, p: Player) => ({ ...(w.built.db.prepare('SELECT g_str, g_dex, g_agi, g_con, g_cha, g_int FROM characters WHERE id = ?').get(p.id) as Record<string, number>) });
const bondOf = (w: World, p: Player, fig: string) => ((w.built.db.prepare('SELECT points FROM bonds WHERE character_id = ? AND figure_id = ?').get(p.id, fig) as any)?.points ?? 0) as number;
const setBond = (w: World, p: Player, fig: string, points: number) =>
  w.built.db.prepare('INSERT INTO bonds (character_id, figure_id, points, day_key, day_gain, met_at) VALUES (?, ?, ?, -1, 0, 0) ON CONFLICT(character_id, figure_id) DO UPDATE SET points = excluded.points').run(p.id, fig, points);
const visit = (p: Player, fig: string, kind: string) => p.call('POST', '/api/relations/visit', { figureId: fig, kind });
const bonds = async (p: Player) => (await p.call('GET', '/api/bonds')).json;
const fig = async (p: Player, id: string) => (await bonds(p)).figures.find((f: any) => f.id === id);

/** 讓切磋與對決的勝負確定:對手倍率拉很高(必敗)或把自己的等級拉很高(對手縮到下限,必勝)。 */
const hardSpar = { city: { ...balance.city, sparNpcMax: 6 } } as Partial<BalanceConfig>;

// 185 年:盧植(良才,軍師,Lv.38)在鄴,192 年 6 月退場;皇甫嵩(英才)在許昌
describe('人物事件的文字', () => {
  it('每一類都有句子,佔位符都是認得的;每位人物都有台詞可以在敘談時引用', () => {
    const all = [...VISIT_OPENINGS.flat(), ...VISIT_CHAT, ...VISIT_GIFT.flat(), ...Object.values(VISIT_LEARN).flat(), ...SWORN_OATHS, ...RIVAL_DECLARE];
    expect(VISIT_OPENINGS).toHaveLength(4);
    expect(VISIT_GIFT).toHaveLength(4);
    for (const t of all) for (const m of t.matchAll(/\{(\w+)\}/g)) expect(['name', 'me', 'city', 'line', 'title']).toContain(m[1]);
    for (const d of figures) expect(d.lines.length).toBeGreaterThan(0);
  });
});

describe('拜訪', () => {
  it('敘談:花行動力、交情增加,不受交情的每日上限限制;同一位一天只能拜訪一次', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goto(w, 185, 1);
    place(w, a, 'ye');
    refill(w, a);
    // 先把今天切磋的交情上限用完,拜訪還是加得進去
    w.built.db.prepare('INSERT INTO bonds (character_id, figure_id, points, day_key, day_gain, met_at) VALUES (?, ?, ?, ?, ?, 0)').run(a.id, 'luzhi', 5, w.built.game.dayKey(), w.cfg.bonds.dailyCap);
    const r = await visit(a, 'luzhi', 'chat');
    expect(r.status).toBe(200);
    expect(r.json.visit).toMatchObject({ figureName: '盧植', kindName: '敘談', bond: X.visit.chat, exp: 0, gold: 0 });
    expect(r.json.visit.lines.length).toBeGreaterThanOrEqual(2);
    expect(r.json.visit.lines.join('')).toContain('學問和刀劍');
    expect(r.json.visit.lines.join('')).not.toMatch(/\{\w+\}/);
    expect(bondOf(w, a, 'luzhi')).toBe(5 + X.visit.chat);
    expect(r.json.character.points.action.current).toBe(30 - X.visit.ap);
    expect(r.json.bonds.relations.visit.left).toBe(X.visit.perDay - 1);
    expect(r.json.bonds.figures.find((f: any) => f.id === 'luzhi').rel.visit).toMatchObject({ can: false, block: '今天拜訪過了' });
    const again = await visit(a, 'luzhi', 'gift');
    expect(again.json.error.code).toBe('VISITED');
    // 隔天可以再去
    w.clock.t += dayMs(w);
    expect((await visit(a, 'luzhi', 'chat')).status).toBe(200);
  });

  it('請益給經驗、贈禮花金幣;交情跨過門檻會告訴你', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goto(w, 185, 1);
    place(w, a, 'ye');
    refill(w, a);
    setBond(w, a, 'luzhi', 9);
    const before = row(w, a);
    const learn = await visit(a, 'luzhi', 'learn');
    expect(learn.json.visit).toMatchObject({ bond: X.visit.learn, exp: visitLearnExp(expToNext(14, w.cfg), 0, w.cfg), tierUp: '相識' });
    expect(row(w, a).exp).toBe(before.exp + learn.json.visit.exp);

    w.clock.t += dayMs(w);
    refill(w, a);
    const cost = visitGiftCost(goldPerFight(14, w.cfg), w.cfg);
    const gift = await visit(a, 'luzhi', 'gift');
    expect(gift.json.visit).toMatchObject({ bond: X.visit.gift, gold: cost, tierUp: null });
    expect(row(w, a).gold).toBe(1000000 - cost);

    w.clock.t += dayMs(w);
    set(w, a, { gold: cost - 1 });
    const poor = await visit(a, 'luzhi', 'gift');
    expect(poor.json.error.code).toBe('NO_GOLD');
    // 失敗的那一次不算拜訪過,也沒扣行動力
    expect((await fig(a, 'luzhi')).rel.visit.can).toBe(true);
    expect((await visit(a, 'luzhi', 'nope')).json.error.code).toBe('BAD_KIND');
  });

  it('人不在同一座城、名望不夠、一天拜訪太多位,都進不了門', async () => {
    const w = await world({ relations: { ...X, visit: { ...X.visit, perDay: 1 } } });
    const a = await w.join('甲君');
    goto(w, 185, 1);
    place(w, a, 'xuchang');
    refill(w, a);
    expect((await visit(a, 'luzhi', 'chat')).json.error.code).toBe('NOT_HERE');
    const gate = await visit(a, 'huangfusong', 'chat');
    expect(gate.json.error.code).toBe('REFUSED');
    expect(gate.json.error.message).toContain(String(w.cfg.bonds.fameGate.A));
    expect(row(w, a).exp_points).toBe(30);
    set(w, a, { fame: w.cfg.bonds.fameGate.A });
    expect((await visit(a, 'huangfusong', 'chat')).status).toBe(200);
    place(w, a, 'ye');
    expect((await visit(a, 'luzhi', 'chat')).json.error.code).toBe('DAILY_LIMIT');
    expect((await visit(a, 'nobody', 'chat')).status).toBe(404);
  });

  it('請益不再有領悟:不論交情多深,回應裡沒有 insight,也不會增加屬性歷練', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goto(w, 185, 1);
    place(w, a, 'ye');
    for (const points of [0, w.cfg.bonds.tiers[1]!, w.cfg.bonds.tiers[2]!]) {
      w.clock.t += dayMs(w);
      refill(w, a);
      setBond(w, a, 'luzhi', points);
      const r = await visit(a, 'luzhi', 'learn');
      expect(r.status).toBe(200);
      expect(r.json.visit.exp).toBeGreaterThan(0);
      expect(r.json.visit).not.toHaveProperty('insight');
      expect(growth(w, a)).toEqual(noGrowth);
    }
    expect((await bonds(a)).relations.rules).not.toHaveProperty('insightPct');
  });

  it('總覽的提示會提醒城裡有人還沒拜訪', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goto(w, 185, 1);
    place(w, a, 'ye');
    refill(w, a);
    const hints = async () => (await a.call('GET', '/api/hints')).json.hints as Array<{ id: string; text: string }>;
    expect((await hints()).find((h) => h.id === 'visit')?.text).toContain('盧植');
    await visit(a, 'luzhi', 'chat');
    expect((await hints()).find((h) => h.id === 'visit')).toBeUndefined();
  });
});

describe('結義', () => {
  it('交情夠、同城、付得起祭禮才行;結義後進年表、拜訪免行動力;不再給屬性歷練', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goto(w, 185, 1);
    place(w, a, 'ye');
    refill(w, a);
    setBond(w, a, 'luzhi', X.sworn.minPoints - 1);
    const early = await a.call('POST', '/api/relations/swear', { figureId: 'luzhi' });
    expect(early.json.error.code).toBe('CANNOT_SWEAR');
    expect((await fig(a, 'luzhi')).rel.swear).toMatchObject({ can: false });

    setBond(w, a, 'luzhi', X.sworn.minPoints);
    expect((await fig(a, 'luzhi')).rel.swear.can).toBe(true);
    place(w, a, 'xuchang');
    expect((await a.call('POST', '/api/relations/swear', { figureId: 'luzhi' })).json.error.message).toContain('同一座城');
    place(w, a, 'ye');

    const cost = Math.round(goldPerFight(14, w.cfg) * X.sworn.goldFights);
    const r = await a.call('POST', '/api/relations/swear', { figureId: 'luzhi' });
    expect(r.status).toBe(200);
    // 盧植 38 級,比我高:是義兄
    expect(r.json.sworn).toMatchObject({ figureName: '盧植', title: '義兄', gold: cost });
    // 結義不再給屬性歷練
    expect(r.json.sworn).not.toHaveProperty('growth');
    expect(r.json.sworn.text).toContain('義兄');
    expect(r.json.sworn.text).not.toMatch(/\{\w+\}/);
    expect(row(w, a).gold).toBe(1000000 - cost);
    expect(growth(w, a)).toEqual(noGrowth);
    expect(r.json.bonds.relations.sworn).toEqual([expect.objectContaining({ figureId: 'luzhi', title: '義兄', cityName: '鄴', alive: true })]);
    expect(r.json.bonds.relations.sworn[0]).not.toHaveProperty('attrName');
    expect(r.json.bonds.figures.find((f: any) => f.id === 'luzhi').rel).toMatchObject({ relation: 'sworn', relationText: '義兄' });
    expect((w.built.db.prepare("SELECT text FROM chronicle WHERE kind = 'sworn'").get() as any).text).toContain('甲君與盧植在鄴結為異姓兄弟');
    expect((await a.call('POST', '/api/relations/swear', { figureId: 'luzhi' })).json.error.code).toBe('ALREADY');

    // 拜訪義兄不花行動力
    const ap = row(w, a).exp_points;
    expect((await visit(a, 'luzhi', 'chat')).status).toBe(200);
    expect(row(w, a).exp_points).toBe(ap);
  });

  it('最多結義兩位;義兄弟助陣的冷卻比較短', async () => {
    const w = await world({ relations: { ...X, sworn: { ...X.sworn, max: 1 } } });
    const a = await w.join('甲君');
    goto(w, 185, 1);
    place(w, a, 'ye');
    setBond(w, a, 'luzhi', 100);
    expect((await a.call('POST', '/api/relations/swear', { figureId: 'luzhi' })).status).toBe(200);
    set(w, a, { fame: 99999 });
    place(w, a, 'xuchang');
    setBond(w, a, 'huangfusong', 100);
    expect((await a.call('POST', '/api/relations/swear', { figureId: 'huangfusong' })).json.error.message).toContain('最多');

    // 助陣:義兄一天後就有空,一般的知交要三天
    const hour = 3_600_000 / w.cfg.gameSpeed;
    const until = (f: string) => (w.built.db.prepare('SELECT until FROM assist_cooldowns WHERE character_id = ? AND figure_id = ?').get(a.id, f) as any).until as number;
    const assist = new AssistService(w.built.game, new BondService(w.built.game, new HistoryService(w.built.game)), null as never);
    assist.sworn = (c, f) => !!w.built.db.prepare('SELECT 1 FROM sworn WHERE character_id = ? AND figure_id = ?').get(c, f);
    assist.take(a.id, 'luzhi');
    assist.take(a.id, 'huangfusong');
    expect(until('luzhi')).toBe(w.clock.t + Math.round(X.sworn.assistCooldownDays * 24 * hour));
    expect(until('huangfusong')).toBe(w.clock.t + Math.round(w.cfg.assist.cooldownDays * 24 * hour));
    expect(X.sworn.assistCooldownDays).toBeLessThan(w.cfg.assist.cooldownDays);
  });

  it('義兄離世:收到遺贈的信、名望增加、年表記一筆,而且只會一次', async () => {
    const w = await world();
    const a = await w.join('甲君');
    goto(w, 185, 1);
    place(w, a, 'ye');
    setBond(w, a, 'luzhi', 100);
    await a.call('POST', '/api/relations/swear', { figureId: 'luzhi' });
    const fame0 = row(w, a).fame;
    goto(w, 192, 7);
    const v = await bonds(a);
    expect(v.relations.sworn[0]).toMatchObject({ figureId: 'luzhi', alive: false });
    expect(row(w, a).fame).toBe(fame0 + X.sworn.mournFame);
    const mails = w.built.db.prepare('SELECT gold, note FROM mailbox WHERE character_id = ?').all(a.id) as any[];
    expect(mails).toHaveLength(1);
    expect(mails[0].note).toContain('盧植去世了');
    expect(mails[0].gold).toBe(Math.round(goldPerFight(14, w.cfg) * X.sworn.mournGoldFights));
    await bonds(a);
    await bonds(a);
    expect((w.built.db.prepare('SELECT COUNT(*) AS n FROM mailbox WHERE character_id = ?').get(a.id) as any).n).toBe(1);
    expect(row(w, a).fame).toBe(fame0 + X.sworn.mournFame);
    expect((w.built.db.prepare("SELECT COUNT(*) AS n FROM chronicle WHERE kind = 'sworn'").get() as any).n).toBe(2);
  });
});

describe('宿敵', () => {
  const spar = (p: Player, f: string) => p.call('POST', '/api/city/spar', { target: `fig:${f}` });
  const declare = (p: Player, f: string) => p.call('POST', '/api/relations/rival', { figureId: f });
  const duel = (p: Player) => p.call('POST', '/api/relations/duel');

  it('要先在切磋裡敗給他才能立為宿敵;同時只能有一位;結義的兄弟不能是宿敵', async () => {
    const w = await world(hardSpar);
    const a = await w.join('甲君');
    goto(w, 185, 1);
    place(w, a, 'ye');
    refill(w, a);
    expect((await declare(a, 'luzhi')).json.error.code).toBe('CANNOT_RIVAL');
    const s = await spar(a, 'luzhi');
    expect(s.status).toBe(200);
    expect(s.json.battle.won).toBe(false);
    expect((await fig(a, 'luzhi')).rel.rival.can).toBe(true);
    const d = await declare(a, 'luzhi');
    expect(d.status).toBe(200);
    expect(d.json.declared.text).toContain('盧植');
    expect(d.json.bonds.relations.rival).toMatchObject({ figureId: 'luzhi', wins: 0, losses: 0, need: X.rival.winsNeeded, here: true, canDuel: true, resolvePct: 0 });
    expect(d.json.bonds.figures.find((f: any) => f.id === 'luzhi').rel).toMatchObject({ relation: 'rival', relationText: '宿敵' });
    expect((await declare(a, 'luzhi')).json.error.code).toBe('CANNOT_RIVAL');
    setBond(w, a, 'luzhi', 100);
    expect((await a.call('POST', '/api/relations/swear', { figureId: 'luzhi' })).json.error.message).toContain('宿敵');
  });

  it('對決:輸了累積鬥志、一天一次、要在同一座城;贏滿場數就了結,拿到獎勵與交情', async () => {
    const w = await world(hardSpar);
    const a = await w.join('甲君');
    goto(w, 185, 1);
    place(w, a, 'ye');
    refill(w, a);
    await spar(a, 'luzhi');
    await declare(a, 'luzhi');
    expect((await duel(a)).status).toBe(200);
    let v = (await bonds(a)).relations.rival;
    expect(v).toMatchObject({ wins: 0, losses: 1, canDuel: false, block: '今天已經對決過了', resolvePct: Math.round(X.rival.resolvePerLoss * 100) });
    expect(row(w, a).exp_points).toBe(30 - X.rival.ap);
    expect((await duel(a)).json.error.code).toBe('COOLDOWN');

    w.clock.t += dayMs(w);
    place(w, a, 'xuchang');
    expect((await duel(a)).json.error.code).toBe('NOT_HERE');
    place(w, a, 'ye');
    const lost = await duel(a);
    expect(lost.json.duel).toMatchObject({ won: false, settled: false, wins: 0 });
    expect(lost.json.battle.epilogue.join('')).toContain('鬥志');
    expect(lost.json.battle.enemy).toMatchObject({ id: 'rival:luzhi', tag: '宿敵對決' });
    // 鬥志讓我方的生命比平常高
    const baseHp = (await a.call('GET', '/api/character')).json.maxHp;
    expect(lost.json.battle.player.maxHp).toBe(Math.round(baseHp * (1 + X.rival.resolvePerLoss)));

    // 把等級拉高:對手縮到下限,之後每天贏一場
    set(w, a, { level: 60 });
    const fame0 = row(w, a).fame;
    const jade0 = row(w, a).jade;
    const bond0 = bondOf(w, a, 'luzhi');
    let last: any = null;
    for (let i = 0; i < X.rival.winsNeeded; i++) {
      w.clock.t += dayMs(w);
      refill(w, a);
      last = await duel(a);
      expect(last.status).toBe(200);
      expect(last.json.duel.won).toBe(true);
      expect(last.json.duel.settled).toBe(i === X.rival.winsNeeded - 1);
    }
    expect(last.json.battle.epilogue.join('')).toContain('宿怨了結');
    const me = row(w, a);
    expect(me.fame).toBe(fame0 + X.rival.settle.fame);
    expect(me.jade).toBe(jade0 + X.rival.settle.jade);
    // 了結宿怨不再給屬性歷練
    expect(growth(w, a)).toEqual(noGrowth);
    expect(bondOf(w, a, 'luzhi')).toBeGreaterThanOrEqual(bond0 + X.rival.settle.bond);
    const b = await bonds(a);
    expect(b.relations.rival).toBeNull();
    expect(b.relations.settled).toEqual(['盧植']);
    expect(b.relations.rivalReadyAt).toBeGreaterThan(w.clock.t);
    expect(b.figures.find((f: any) => f.id === 'luzhi').rel).toMatchObject({ relation: 'settled', relationText: '好敵手', rival: { can: false, block: '你們的恩怨已經了結' } });
    expect((w.built.db.prepare("SELECT text FROM chronicle WHERE kind = 'rival'").get() as any).text).toContain('不打不相識');
    expect((await duel(a)).json.error.code).toBe('NO_RIVAL');
  });

  it('認輸要賠名望,之後有冷卻;宿敵退場時這段恩怨自動結束、不賠名望', async () => {
    const w = await world(hardSpar);
    const a = await w.join('甲君');
    goto(w, 185, 1);
    place(w, a, 'ye');
    refill(w, a);
    set(w, a, { fame: 1000 });
    await spar(a, 'luzhi');
    await declare(a, 'luzhi');
    const fame0 = row(w, a).fame;
    const r = await a.call('POST', '/api/relations/abandon');
    expect(r.json.abandoned).toMatchObject({ figureName: '盧植', fame: rivalAbandonFame(fame0, w.cfg) });
    expect(row(w, a).fame).toBe(fame0 - rivalAbandonFame(fame0, w.cfg));
    expect(r.json.bonds.relations.rival).toBeNull();
    expect((await declare(a, 'luzhi')).json.error.message).toContain('過幾天');
    expect((await a.call('POST', '/api/relations/abandon')).json.error.code).toBe('NO_RIVAL');

    w.clock.t += dayMs(w) * (X.rival.cooldownDays + 1);
    expect((await declare(a, 'luzhi')).status).toBe(200);
    const fame1 = row(w, a).fame;
    goto(w, 192, 7);
    const b = await bonds(a);
    expect(b.relations.rival).toBeNull();
    expect(row(w, a).fame).toBe(fame1);
    expect((w.built.db.prepare("SELECT status FROM rivals WHERE character_id = ? ORDER BY id DESC").get(a.id) as any).status).toBe('lapsed');
  });
});
