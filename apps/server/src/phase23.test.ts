import { afterEach, describe, expect, it } from 'vitest';
import { councilGrade, councilOutcome, councilTarget, goldPerFight, type BalanceConfig } from '@sgz/core';
import { balance, councilMissionById, councilMissions } from '@sgz/data';
import { buildApp, type BuiltApp } from './app';
import { councilCounts } from './council';
import type { GameEvent } from './events';

interface Player {
  token: string;
  id: string;
  call: (method: 'GET' | 'POST', url: string, body?: unknown) => Promise<{ status: number; json: any }>;
}
interface World {
  built: BuiltApp;
  cfg: BalanceConfig;
  clock: { t: number };
  join: (name: string, level?: number) => Promise<Player>;
}

const open: BuiltApp[] = [];
afterEach(async () => {
  while (open.length) await open.pop()!.close().catch(() => {});
});

async function world(over: Partial<BalanceConfig> = {}): Promise<World> {
  const cfg = { ...balance, ...over } as BalanceConfig;
  const clock = { t: 1_700_000_000_000 };
  let seed = 7700;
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
    const reg = await p.call('POST', '/api/auth/register', { username: `cu${n}`, password: 'secret123' });
    p.token = reg.json.token;
    p.id = (await p.call('POST', '/api/character', { name, gender: 'male', avatar: n % 12 })).json.id;
    built.db.prepare('UPDATE characters SET level = ? WHERE id = ?').run(level, p.id);
    return p;
  };
  return { built, cfg, clock, join };
}

const C = balance.council;
const periodMs = (w: World) => (C.periodDays * 86_400_000) / w.cfg.gameSpeed;
const emit = (w: World, p: Player, e: Record<string, unknown>, times = 1) =>
  w.built.game.run(p.id, undefined, () => {
    for (let i = 0; i < times; i++) w.built.game.events.emit({ ...e, characterId: p.id } as GameEvent);
    return {};
  });
const view = async (p: Player) => (await p.call('GET', '/api/council')).json;
const char = (w: World, p: Player) => w.built.db.prepare('SELECT * FROM characters WHERE id = ?').get(p.id) as any;
/** 直接塞一筆進行中的差事(不靠這一期抽到哪幾件)。 */
const give = (w: World, p: Player, missionId: string, pledge: 'safe' | 'normal' | 'vow') => {
  const key = Math.floor(w.built.game.dayKey() / C.periodDays);
  const target = councilTarget(councilMissionById.get(missionId)!.amount, pledge, w.cfg);
  w.built.db.prepare("INSERT INTO council_terms (character_id, period_key, mission_id, pledge, target, progress, status, taken_at) VALUES (?, ?, ?, ?, ?, 0, 'active', ?)").run(p.id, key, missionId, pledge, target, w.clock.t);
  return target;
};

describe('評定的規則(純函式)', () => {
  it('份量依領命方式縮放;等第依完成比例;超額有門檻', () => {
    expect(councilTarget(18, 'safe', balance)).toBe(Math.round(18 * C.pledges.safe.target));
    expect(councilTarget(18, 'vow', balance)).toBe(27);
    expect(councilTarget(1, 'safe', balance)).toBe(1);
    expect(councilGrade(10, 10, balance)).toEqual({ grade: 'a', over: false, great: false });
    expect(councilGrade(15, 10, balance)).toEqual({ grade: 'a', over: true, great: false });
    expect(councilGrade(25, 10, balance)).toEqual({ grade: 'a', over: true, great: true });
    expect(councilOutcome({ progress: 25, target: 10, pledge: 'normal', favor: 0, level: 20, inFaction: true }, balance).merit).toBe(Math.round(C.reward.merit * C.great.mult));
    expect(councilGrade(7, 10, balance).grade).toBe('b');
    expect(councilGrade(4, 10, balance).grade).toBe('c');
    expect(councilGrade(3, 10, balance).grade).toBe('d');
  });

  it('賞賜:甲等照基準;穩紮穩打比較少而且沒有歷練;丁等沒有賞賜、扣器重', () => {
    const base = { target: 10, favor: 0, level: 20, inFaction: true };
    const a = councilOutcome({ ...base, progress: 10, pledge: 'normal' }, balance);
    expect(a).toMatchObject({ grade: 'a', merit: C.reward.merit, fame: C.reward.fame, favor: C.favor.a, growth: true, vowFailed: false });
    expect(a.gold).toBe(Math.round(goldPerFight(20, balance) * C.reward.goldFights));
    expect(a.jade).toBe(C.reward.jade);
    const safe = councilOutcome({ ...base, progress: 10, pledge: 'safe' }, balance);
    expect(safe.merit).toBeLessThan(a.merit);
    expect(safe.growth).toBe(false);
    const d = councilOutcome({ ...base, progress: 1, pledge: 'normal' }, balance);
    expect(d).toMatchObject({ grade: 'd', merit: 0, gold: 0, jade: 0, fame: 0, favor: C.favor.d, growth: false });
    const over = councilOutcome({ ...base, progress: 15, pledge: 'normal' }, balance);
    expect(over.merit).toBe(Math.round(C.reward.merit * C.over.mult));
  });

  it('軍令狀:做到了賞賜加倍、器重加得多;不到乙等受罰;沒仕官沒有戰功、名望加倍;器重加成賞賜', () => {
    const base = { target: 10, favor: 0, level: 20, inFaction: true };
    const ok = councilOutcome({ ...base, progress: 10, pledge: 'vow' }, balance);
    expect(ok.merit).toBe(Math.round(C.reward.merit * C.pledges.vow.reward));
    expect(ok.favor).toBe(C.favor.vowA);
    expect(ok.jade).toBe(Math.round(C.reward.jade * C.pledges.vow.reward));
    const fail = councilOutcome({ ...base, progress: 6, pledge: 'vow' }, balance);
    expect(fail).toMatchObject({ vowFailed: true, merit: -C.vowFail.merit, favor: -C.vowFail.favor, gold: 0, jade: 0, growth: false });
    expect(councilOutcome({ ...base, progress: 7, pledge: 'vow' }, balance).vowFailed).toBe(false);
    const wander = councilOutcome({ ...base, inFaction: false, progress: 10, pledge: 'normal' }, balance);
    expect(wander.merit).toBe(0);
    expect(wander.fame).toBe(C.reward.fame * C.reward.wandererFameMult);
    const liked = councilOutcome({ ...base, favor: 100, progress: 10, pledge: 'normal' }, balance);
    expect(liked.merit).toBe(Math.round(C.reward.merit * (1 + 100 * C.favor.rewardPerPoint)));
  });

  it('每件差事只認自己那一種事件', () => {
    const by = (id: string) => councilMissionById.get(id)!;
    const e = (x: Record<string, unknown>) => ({ characterId: 'x', ...x }) as GameEvent;
    expect(councilCounts(by('gov_agri'), e({ type: 'GovCommand', command: 'agri' }))).toBe(true);
    expect(councilCounts(by('gov_agri'), e({ type: 'GovCommand', command: 'commerce' }))).toBe(false);
    expect(councilCounts(by('gov_agri'), e({ type: 'GovCommand', command: 'donate' }))).toBe(false);
    expect(councilCounts(by('win'), e({ type: 'BattleWon', source: 'expedition' }))).toBe(true);
    expect(councilCounts(by('win'), e({ type: 'BattleWon', source: 'arena' }))).toBe(false);
    expect(councilCounts(by('boss'), e({ type: 'MonsterDefeated', enemyId: 'a', boss: false }))).toBe(false);
    expect(councilCounts(by('boss'), e({ type: 'MonsterDefeated', enemyId: 'a', boss: true }))).toBe(true);
    expect(councilCounts(by('dungeon'), e({ type: 'DungeonCompleted', dungeonId: 'cao_tomb' }))).toBe(true);
    expect(councilCounts(by('arena'), e({ type: 'ArenaWon' }))).toBe(true);
    expect(councilCounts(by('spar'), e({ type: 'SparDone', targetId: 'npc:a', won: false }))).toBe(true);
    expect(councilCounts(by('intrigue'), e({ type: 'IntrigueDone' }))).toBe(true);
    expect(councilCounts(by('war'), e({ type: 'WarFought', won: false }))).toBe(true);
    expect(new Set(councilMissions.map((m) => m.id)).size).toBe(councilMissions.length);
  });
});

describe('評定:領命', () => {
  it('沒仕官的人也有差事(太守交代的),只有不需要仕官的;同一期的差事固定', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const v = await view(a);
    expect(v.lord.wanderer).toBe(true);
    expect(v.lord.title).toBe('太守');
    expect(v.proposals).toHaveLength(C.proposals);
    for (const m of v.proposals) expect(councilMissionById.get(m.id)!.faction).toBe(false);
    expect(v.proposals[0].pledges.map((x: any) => x.id)).toEqual(['safe', 'normal', 'vow']);
    expect(v.proposals[0].pledges[1].merit).toBe(0);
    expect((await view(a)).proposals.map((m: any) => m.id)).toEqual(v.proposals.map((m: any) => m.id));
    expect(v.term).toBeNull();
    expect(v.period.endsAt).toBeGreaterThan(w.clock.t);
    expect(v.period.endsAt - w.clock.t).toBeLessThanOrEqual(periodMs(w));
  });

  it('等級不夠的差事不會出現', async () => {
    const w = await world();
    const a = await w.join('小兵', 1);
    const ids = (await view(a)).proposals.map((m: any) => m.id);
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(councilMissionById.get(id)!.minLevel).toBeLessThanOrEqual(1);
  });

  it('領命:一期只能領一件;不在這一期的差事不能領;領命方式要正確', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const v = await view(a);
    const m = v.proposals[0];
    expect((await a.call('POST', '/api/council/take', { missionId: m.id, pledge: 'bogus' })).status).toBe(400);
    expect((await a.call('POST', '/api/council/take', { missionId: 'gov_agri', pledge: 'normal' })).json.error.code).toBe('NOT_OFFERED');
    const t = await a.call('POST', '/api/council/take', { missionId: m.id, pledge: 'vow' });
    expect(t.status).toBe(200);
    expect(t.json.council.term).toMatchObject({ missionId: m.id, pledge: 'vow', target: m.pledges[2].target, progress: 0, status: 'active', canReport: false });
    expect(t.json.council.proposals).toHaveLength(0);
    expect((await a.call('POST', '/api/council/take', { missionId: v.proposals[1].id, pledge: 'normal' })).json.error.code).toBe('ALREADY_TAKEN');
    expect((await a.call('POST', '/api/council/report')).json.error.code).toBe('NOT_DONE');
  });

  it('仕官之後由主公交代,會有內政差事可抽,賞賜裡有戰功', async () => {
    const w = await world();
    const a = await w.join('甲君');
    expect((await a.call('POST', '/api/hall/join')).status).toBe(200);
    const v = await view(a);
    expect(v.lord.wanderer).toBe(false);
    expect(v.lord.title).toBe('主公');
    expect(v.proposals[0].pledges[1].merit).toBe(Math.round(C.reward.merit * (councilMissionById.get(v.proposals[0].id)!.weight ?? 1)));
  });
});

describe('評定:進度與考核', () => {
  it('只有對的事件會累積進度;做滿可以提早覆命,拿到甲等的賞賜與屬性歷練', async () => {
    const w = await world();
    const a = await w.join('甲君');
    await a.call('POST', '/api/hall/join');
    const target = give(w, a, 'win', 'normal');
    emit(w, a, { type: 'BattleWon', source: 'arena' }, 5);
    expect((await view(a)).term.progress).toBe(0);
    emit(w, a, { type: 'BattleWon', source: 'expedition' }, target);
    const before = char(w, a);
    const meritBefore = (w.built.db.prepare('SELECT contribution FROM faction_members WHERE character_id = ?').get(a.id) as any).contribution;
    const v = await view(a);
    expect(v.term).toMatchObject({ progress: target, canReport: true, gradeNowName: '甲' });
    const r = await a.call('POST', '/api/council/report');
    expect(r.status).toBe(200);
    const res = r.json.council.term.result;
    expect(res).toMatchObject({ gradeName: '甲', over: false, vowFailed: false, favor: C.favor.a, favorAfter: C.favor.a, attrName: '力量', early: true });
    expect(res.merit).toBeGreaterThanOrEqual(C.reward.merit);
    const after = char(w, a);
    expect(after.gold).toBe(before.gold + res.gold);
    expect(res.jade).toBeGreaterThanOrEqual(C.reward.jade);
    expect(after.jade).toBe(before.jade + res.jade);
    expect(after.fame).toBe(before.fame + res.fame);
    expect(after.g_str).toBe(1);
    expect((w.built.db.prepare('SELECT contribution FROM faction_members WHERE character_id = ?').get(a.id) as any).contribution).toBe(meritBefore + res.merit);
    // 歷練算進屬性,而且不佔訓練的額度
    const me = (await a.call('GET', '/api/character')).json;
    expect(me.attributes.str.growth).toBe(1);
    expect(me.attributes.str.effective).toBe(me.attributes.str.base + me.attributes.str.trained + 1 + me.attributes.str.equipment + me.attributes.str.temporary);
    // 覆命只有一次;這一期不能再領
    expect((await a.call('POST', '/api/council/report')).json.error.code).toBe('NO_TERM');
    expect(r.json.council.proposals).toHaveLength(0);
    expect(r.json.council.favor.value).toBe(C.favor.a);
  });

  it('期末沒覆命會自動考核(下一次查看時補算),結果要看過才會消失;下一期有新的差事', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const target = give(w, a, 'spar', 'normal');
    emit(w, a, { type: 'SparDone', targetId: 'npc:x', won: false }, Math.ceil(target * 0.7));
    w.clock.t += periodMs(w);
    // 過期之後的事件不算上一期的
    emit(w, a, { type: 'SparDone', targetId: 'npc:x', won: true }, 3);
    const v = await view(a);
    expect(v.term).toBeNull();
    expect(v.proposals.length).toBeGreaterThan(0);
    expect(v.unseen.result).toMatchObject({ gradeName: '乙', early: false, attrName: null, merit: 0 });
    expect(v.unseen.progress).toBe(Math.ceil(target * 0.7));
    expect(v.favor.value).toBe(C.favor.b);
    expect(char(w, a).g_dex).toBe(0);
    const hint = (await a.call('GET', '/api/hints')).json.hints.find((h: any) => h.id === 'council');
    expect(hint.text).toContain('乙等');
    expect((await a.call('POST', '/api/council/ack')).json.council.unseen).toBeNull();
    expect((await view(a)).history).toHaveLength(1);
  });

  it('軍令狀沒做到:扣戰功(不會扣成負的)、扣器重、寫進年表;做到了器重加得多', async () => {
    const w = await world();
    const a = await w.join('甲君');
    await a.call('POST', '/api/hall/join');
    w.built.db.prepare('UPDATE faction_members SET contribution = 20 WHERE character_id = ?').run(a.id);
    w.built.db.prepare('INSERT OR REPLACE INTO council_state (character_id, faction_id, favor) VALUES (?, (SELECT faction_id FROM faction_members WHERE character_id = ?), 30)').run(a.id, a.id);
    give(w, a, 'arena', 'vow');
    emit(w, a, { type: 'ArenaWon' }, 1);
    w.clock.t += periodMs(w);
    const v = await view(a);
    expect(v.unseen.result).toMatchObject({ vowFailed: true, merit: -C.vowFail.merit, favorAfter: 30 - C.vowFail.favor });
    expect((w.built.db.prepare('SELECT contribution FROM faction_members WHERE character_id = ?').get(a.id) as any).contribution).toBe(0);
    expect((w.built.db.prepare("SELECT COUNT(*) AS n FROM chronicle WHERE kind = 'council'").get() as any).n).toBe(1);

    const target = give(w, a, 'arena', 'vow');
    emit(w, a, { type: 'ArenaWon' }, target);
    const r = await a.call('POST', '/api/council/report');
    expect(r.json.council.term.result).toMatchObject({ gradeName: '甲', favor: C.favor.vowA, attrName: '敏捷' });
  });

  it('歷練有上限;穩紮穩打的甲等沒有歷練', async () => {
    const w = await world();
    const a = await w.join('甲君');
    w.built.db.prepare('UPDATE characters SET g_con = ? WHERE id = ?').run(C.growthCap, a.id);
    const t1 = give(w, a, 'dungeon', 'normal');
    emit(w, a, { type: 'DungeonCompleted', dungeonId: 'cao_tomb' }, t1);
    expect((await a.call('POST', '/api/council/report')).json.council.term.result.attrName).toBeNull();
    expect(char(w, a).g_con).toBe(C.growthCap);
    w.clock.t += periodMs(w);
    const t2 = give(w, a, 'spar', 'safe');
    emit(w, a, { type: 'SparDone', targetId: 'npc:x', won: true }, t2);
    const r = (await a.call('POST', '/api/council/report')).json.council.term.result;
    expect(r).toMatchObject({ gradeName: '甲', attrName: null });
    expect(char(w, a).g_dex).toBe(0);
  });

  it('超額:做到 150% 再覆命,賞賜更多', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const target = give(w, a, 'arena', 'normal');
    const v0 = await view(a);
    expect(v0.term.overAt).toBe(Math.ceil(target * C.over.at));
    emit(w, a, { type: 'ArenaWon' }, v0.term.overAt);
    const r = (await a.call('POST', '/api/council/report')).json.council.term.result;
    expect(r.over).toBe(true);
    expect(r.fame).toBe(Math.round(C.reward.fame * C.over.mult * C.reward.wandererFameMult));
  });
});

describe('評定:器重', () => {
  it('器重不夠不能重議;夠了每一期一次,重議後差事會換一批;器重高多一件差事', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const v = await view(a);
    expect(v.favor.canReroll).toBe(false);
    expect((await a.call('POST', '/api/council/reroll')).json.error.code).toBe('LOW_FAVOR');
    w.built.db.prepare('UPDATE council_state SET favor = ? WHERE character_id = ?').run(C.favor.rerollAt, a.id);
    expect((await view(a)).favor.canReroll).toBe(true);
    const r = await a.call('POST', '/api/council/reroll');
    expect(r.status).toBe(200);
    expect(r.json.council.favor.canReroll).toBe(false);
    expect((await a.call('POST', '/api/council/reroll')).json.error.code).toBe('NO_REROLL');
    w.built.db.prepare('UPDATE council_state SET favor = ? WHERE character_id = ?').run(C.favor.extraAt, a.id);
    const more = await view(a);
    expect(more.proposals).toHaveLength(C.proposals + 1);
    expect(more.favor.rewardBonus).toBe(Math.round(C.favor.extraAt * C.favor.rewardPerPoint * 100));
    // 下一期又可以重議
    w.clock.t += periodMs(w);
    expect((await view(a)).favor.canReroll).toBe(true);
  });

  it('換主公(仕官、下野)時器重只留一半', async () => {
    const w = await world();
    const a = await w.join('甲君');
    await view(a);
    w.built.db.prepare('UPDATE council_state SET favor = 41 WHERE character_id = ?').run(a.id);
    await a.call('POST', '/api/hall/join');
    expect((await view(a)).favor.value).toBe(Math.floor(41 * C.favor.changeKeep));
    expect((await view(a)).favor.value).toBe(Math.floor(41 * C.favor.changeKeep));
    await a.call('POST', '/api/hall/leave');
    expect((await view(a)).favor.value).toBe(Math.floor(Math.floor(41 * C.favor.changeKeep) * C.favor.changeKeep));
  });

  it('提示:沒領命時提醒去評定;領了顯示進度;做滿提醒覆命', async () => {
    const w = await world();
    const a = await w.join('甲君');
    const hint = async () => (await a.call('GET', '/api/hints')).json.hints.find((h: any) => h.id === 'council');
    expect((await hint()).text).toContain('等你挑一件');
    const target = give(w, a, 'arena', 'normal');
    expect((await hint()).text).toContain(`0 / ${target}`);
    emit(w, a, { type: 'ArenaWon' }, target);
    expect((await hint()).text).toContain('覆命');
    expect((await hint()).link).toBe('#/council');
  });
});
