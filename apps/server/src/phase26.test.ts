import { afterEach, describe, expect, it } from 'vitest';
import { RECALL_KEYS, approachChance, approachWeight, expToNext, goldPerFight, pastKind, recallPick, type ApproachMemory, type BalanceConfig } from '@sgz/core';
import { APPROACH_RECALLS, approaches, balance, cities } from '@sgz/data';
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

async function world(over: Partial<BalanceConfig> = {}, auto = false): Promise<World> {
  const cfg = { ...balance, ...over } as BalanceConfig;
  const clock = { t: 1_700_000_000_000 };
  let seed = 7700;
  const built = await buildApp({ dbPath: ':memory:', config: cfg, clock: () => clock.t, seedSource: () => ++seed, npc: false, approaches: auto });
  open.push(built);
  let n = 0;
  const join = async (name: string): Promise<Player> => {
    n++;
    const p = { token: '', id: '', name } as Player;
    p.call = async (method, url, body) => {
      const res = await built.app.inject({ method, url, payload: body as never, headers: p.token ? { authorization: `Bearer ${p.token}` } : {} });
      return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : null };
    };
    p.token = (await p.call('POST', '/api/auth/register', { username: `ap${n}`, password: 'secret123' })).json.token;
    p.id = (await p.call('POST', '/api/character', { name, gender: 'male', avatar: n % 12 })).json.id;
    built.db.prepare('UPDATE characters SET level = 14, gold = 100000 WHERE id = ?').run(p.id);
    return p;
  };
  return { built, cfg, clock, join };
}

const A = balance.approaches;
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
const bondOf = (w: World, p: Player, fig: string) => ((w.built.db.prepare('SELECT points FROM bonds WHERE character_id = ? AND figure_id = ?').get(p.id, fig) as any)?.points ?? 0) as number;
const setBond = (w: World, p: Player, fig: string, points: number) =>
  w.built.db.prepare('INSERT INTO bonds (character_id, figure_id, points, day_key, day_gain, met_at) VALUES (?, ?, ?, -1, 0, 0) ON CONFLICT(character_id, figure_id) DO UPDATE SET points = excluded.points').run(p.id, fig, points);
const inbox = async (p: Player) => (await p.call('GET', '/api/bonds')).json.approaches;
const spawn = (w: World, p: Player, fig: string, def: string) => w.built.approaches.spawn(p.id, fig, `${def}|${w.clock.t}`, def);
const choose = (p: Player, id: string, option: string) => p.call('POST', `/api/approaches/${id}/choose`, { option });
const gold = (w: World, fights: number) => Math.round(goldPerFight(14, w.cfg) * fights);
const exp = (w: World, pct: number) => Math.round(expToNext(14, w.cfg) * pct);
const def = (id: string) => approaches.find((x) => x.id === id)!;

/** 185 年、人在鄴、和盧植(軍師)相熟。 */
async function setup(over: Partial<BalanceConfig> = {}, auto = false) {
  const w = await world(over, auto);
  const a = await w.join('甲君');
  goto(w, 185, 1);
  place(w, a, 'ye');
  refill(w, a);
  setBond(w, a, 'luzhi', 35);
  return { w, a };
}

describe('人物來往的資料與算式', () => {
  it('每一件都有回應可選、佔位符認得、任務有期限與後果;三種都有,義兄弟與宿敵也各有專屬的', () => {
    expect(new Set(approaches.map((x) => x.id)).size).toBe(approaches.length);
    for (const d of approaches) {
      expect(d.weight, d.id).toBeGreaterThan(0);
      expect(d.options.length, d.id).toBeGreaterThan(0);
      expect(new Set(d.options.map((o) => o.id)).size, d.id).toBe(d.options.length);
      const texts = [d.title, d.text, ...d.options.flatMap((o) => [o.label, o.text, o.task?.doneText ?? '', o.task?.failText ?? ''])];
      for (const t of texts) for (const m of t.matchAll(/\{(\w+)\}/g)) expect(['name', 'me', 'city', 'target', 'n', 'days'], `${d.id}:${t}`).toContain(m[1]);
      for (const o of d.options) {
        expect(!!o.task !== !!o.effect, `${d.id}/${o.id} 要嘛當場了結、要嘛是任務`).toBe(true);
        if (o.task) {
          expect(o.task.amount).toBeGreaterThan(0);
          expect(o.task.days).toBeGreaterThan(0);
          expect(['win', 'spar', 'travel', 'visit', 'duel']).toContain(o.task.type);
          if (o.task.type === 'travel') expect(d.needTarget, d.id).toBe(true);
        }
      }
      if (d.text.includes('{target}')) expect(d.needTarget, d.id).toBe(true);
      if (d.kind === 'call') expect(d.sameCity, d.id).toBe(true);
    }
    for (const k of ['letter', 'call', 'plea']) expect(approaches.some((x) => x.kind === k && x.who === 'friend')).toBe(true);
    expect(approaches.some((x) => x.who === 'sworn')).toBe(true);
    expect(approaches.some((x) => x.who === 'rival')).toBe(true);
    for (const c of cities) expect(c.neighbors.length, c.id).toBeGreaterThan(0);
  });

  it('不認識任何人就不會有人來;認識越多越常有,有上限;交情越深越常被挑到', () => {
    expect(approachChance(0, { sworn: false, rival: false }, balance)).toBe(0);
    expect(approachChance(1, { sworn: false, rival: false }, balance)).toBeCloseTo(A.chanceBase + A.chancePerKnown);
    expect(approachChance(0, { sworn: false, rival: true }, balance)).toBeCloseTo(A.chanceBase + A.chanceRival);
    expect(approachChance(99, { sworn: true, rival: true }, balance)).toBe(A.chanceMax);
    expect(approachWeight(0, { sworn: false, rival: false }, balance)).toBe(0);
    expect(approachWeight(3, { sworn: false, rival: false }, balance)).toBeGreaterThan(approachWeight(1, { sworn: false, rival: false }, balance));
    expect(approachWeight(3, { sworn: true, rival: false }, balance)).toBe(A.weightTier[3] * A.weightSwornMult);
    expect(approachWeight(0, { sworn: false, rival: true }, balance)).toBe(A.weightRival);
  });
});

describe('來信', () => {
  it('回信:當場了結,交情增加;附禮要花金幣;回應過就不能再選', async () => {
    const { w, a } = await setup();
    const id = spawn(w, a, 'luzhi', 'letter_greet')!;
    expect(id).toBeTruthy();
    const box = await inbox(a);
    expect(box.open).toHaveLength(1);
    expect(box.open[0]).toMatchObject({ id, kind: 'letter', kindName: '來信', figureName: '盧植', title: '盧植的來信', status: 'open', seen: false });
    expect(box.open[0].text).toContain('甲君足下');
    expect(box.open[0].text).not.toMatch(/\{\w+\}/);
    expect(box.open[0].options.map((o: any) => o.id)).toEqual(['reply', 'gift']);
    expect(box.open[0].options[1]).toMatchObject({ cost: gold(w, 3), canAfford: true, effect: '交情 +6' });

    const b0 = bondOf(w, a, 'luzhi');
    const r = await choose(a, id, 'gift');
    expect(r.status).toBe(200);
    expect(r.json.chosen).toMatchObject({ status: 'answered' });
    expect(bondOf(w, a, 'luzhi')).toBe(b0 + 6);
    expect(row(w, a).gold).toBe(100000 - gold(w, 3));
    expect(r.json.bonds.approaches.open).toHaveLength(0);
    expect(r.json.bonds.approaches.recent[0]).toMatchObject({ id, status: 'answered', chosen: '回信並附上薄禮', seen: true });
    expect(r.json.bonds.approaches.recent[0].result).toContain('交情 +6');
    expect(r.json.bonds.approaches.recent[0].result).toContain(`金幣 −${gold(w, 3).toLocaleString()}`);
    expect((await choose(a, id, 'reply')).json.error.code).toBe('CLOSED');
    expect((await choose(a, 'nope', 'reply')).status).toBe(404);
  });

  it('錢不夠就選不了附禮;選不存在的回應會被拒絕;這兩種情況信都還在', async () => {
    const { w, a } = await setup();
    const id = spawn(w, a, 'luzhi', 'letter_greet')!;
    set(w, a, { gold: 1 });
    expect((await inbox(a)).open[0].options[1].canAfford).toBe(false);
    expect((await choose(a, id, 'gift')).json.error.code).toBe('NO_GOLD');
    expect((await choose(a, id, 'burn')).json.error.code).toBe('BAD_OPTION');
    expect((await inbox(a)).open).toHaveLength(1);
    expect(row(w, a).gold).toBe(1);
  });

  it('邀約:答應之後在期限內登門拜訪就算赴約,交情與經驗另外加;結果會標成新的', async () => {
    const { w, a } = await setup();
    place(w, a, 'xuchang');
    const id = spawn(w, a, 'luzhi', 'letter_invite')!;
    const card = (await inbox(a)).open[0];
    expect(card.text).toContain('我在鄴得了一罈好酒');
    expect(card.options[0].task).toMatchObject({ text: '4 個遊戲日內到鄴登門拜訪他', reward: `交情 +6、經驗 +${exp(w, 0.05)}`, fail: '交情 −3' });
    const acc = await choose(a, id, 'accept');
    expect(acc.json.chosen.status).toBe('active');
    expect(acc.json.bonds.approaches.active[0].task).toMatchObject({ progress: 0, amount: 1 });

    w.clock.t += dayMs(w);
    place(w, a, 'ye');
    refill(w, a);
    const b0 = bondOf(w, a, 'luzhi');
    const v = await a.call('POST', '/api/relations/visit', { figureId: 'luzhi', kind: 'chat' });
    expect(v.status).toBe(200);
    expect(bondOf(w, a, 'luzhi')).toBe(b0 + w.cfg.relations.visit.chat + 6);
    expect(v.json.bonds.approaches.active).toHaveLength(0);
    expect(v.json.bonds.approaches.unseen).toBe(1);
    expect(v.json.bonds.approaches.recent[0]).toMatchObject({ id, status: 'done', seen: false });
    expect(v.json.bonds.approaches.recent[0].result).toContain('那罈酒喝到半夜');
    const ack = await a.call('POST', '/api/approaches/ack', {});
    expect(ack.json.bonds.approaches.unseen).toBe(0);
  });

  it('答應了沒去:期限一過算失信,交情減少', async () => {
    const { w, a } = await setup();
    place(w, a, 'xuchang');
    const id = spawn(w, a, 'luzhi', 'letter_invite')!;
    await choose(a, id, 'accept');
    const b0 = bondOf(w, a, 'luzhi');
    w.clock.t += dayMs(w) * 4 + 1000;
    const box = await inbox(a);
    expect(box.active).toHaveLength(0);
    expect(box.recent[0]).toMatchObject({ id, status: 'failed', seen: false });
    expect(box.recent[0].result).toContain('交情 −3');
    expect(bondOf(w, a, 'luzhi')).toBe(b0 - 3);
    // 再看一次不會重複扣
    await inbox(a);
    expect(bondOf(w, a, 'luzhi')).toBe(b0 - 3);
  });

  it('信放著不回:過期,沒有懲罰', async () => {
    const { w, a } = await setup();
    const id = spawn(w, a, 'luzhi', 'letter_greet')!;
    const b0 = bondOf(w, a, 'luzhi');
    w.clock.t += dayMs(w) * A.openDays.letter + 1000;
    const box = await inbox(a);
    expect(box.open).toHaveLength(0);
    expect(box.recent[0]).toMatchObject({ id, status: 'expired' });
    expect(bondOf(w, a, 'luzhi')).toBe(b0);
    expect((await choose(a, id, 'reply')).json.error.code).toBe('CLOSED');
  });
});

describe('登門', () => {
  it('要和你在同一座城、而且交情到相熟;款待有三種態度,推說不在會扣交情', async () => {
    const { w, a } = await setup();
    place(w, a, 'xuchang');
    expect(spawn(w, a, 'luzhi', 'call_talk')).toBeNull();
    place(w, a, 'ye');
    setBond(w, a, 'luzhi', 15);
    expect(spawn(w, a, 'luzhi', 'call_talk')).toBeNull();
    setBond(w, a, 'luzhi', 35);
    // 盧植是軍師,不會來找你過招
    expect(spawn(w, a, 'luzhi', 'call_spar')).toBeNull();
    const id = spawn(w, a, 'luzhi', 'call_drop_by')!;
    const card = (await inbox(a)).open[0];
    expect(card).toMatchObject({ kind: 'call', kindName: '登門' });
    expect(card.options.map((o: any) => o.effect)).toEqual(['交情 +7、名望 +4', '交情 +3', '交情 −3']);
    const b0 = bondOf(w, a, 'luzhi');
    const r = await choose(a, id, 'away');
    expect(r.json.bonds.approaches.recent[0].result).toContain('交情 −3');
    expect(bondOf(w, a, 'luzhi')).toBe(b0 - 3);

    w.clock.t += 1000;
    const id2 = spawn(w, a, 'luzhi', 'call_talk')!;
    const e0 = row(w, a).exp;
    await choose(a, id2, 'advise');
    expect(row(w, a).exp).toBe(e0 + exp(w, 0.04));
    expect(bondOf(w, a, 'luzhi')).toBe(b0 - 3 + 5);
  });

  it('登門只等一天', async () => {
    const { w, a } = await setup();
    spawn(w, a, 'luzhi', 'call_drop_by');
    w.clock.t += dayMs(w) * A.openDays.call - 2000;
    expect((await inbox(a)).open).toHaveLength(1);
    w.clock.t += 4000;
    expect((await inbox(a)).open).toHaveLength(0);
  });
});

describe('求助', () => {
  it('討賊:答應之後出征的勝場會累積,做滿自動結算,拿到金幣、名望與交情', async () => {
    const { w, a } = await setup();
    setBond(w, a, 'huangfusong', 12);
    // 盧植是軍師,不會託你討賊;皇甫嵩是盾兵,會
    expect(spawn(w, a, 'luzhi', 'plea_bandits')).toBeNull();
    const id = spawn(w, a, 'huangfusong', 'plea_bandits')!;
    const card = (await inbox(a)).open[0];
    expect(card.text).toContain('3 日之內替我清掉 8 股');
    expect(card.ignored).toBe('交情 −1');
    await choose(a, id, 'accept');
    const me0 = row(w, a);
    const b0 = bondOf(w, a, 'huangfusong');
    const win = () => w.built.game.events.emit({ type: 'MonsterDefeated', characterId: a.id, enemyId: 'rat', boss: false });
    for (let i = 0; i < 7; i++) win();
    let box = await inbox(a);
    expect(box.active[0].task).toMatchObject({ progress: 7, amount: 8 });
    expect(row(w, a).gold).toBe(me0.gold);
    win();
    win(); // 多打的不會重複結算
    box = await inbox(a);
    expect(box.active).toHaveLength(0);
    expect(box.recent[0]).toMatchObject({ id, status: 'done' });
    const t = def('plea_bandits').options[0]!.task!;
    expect(row(w, a).gold).toBe(me0.gold + gold(w, t.reward.goldFights!));
    expect(row(w, a).fame).toBe(me0.fame + t.reward.fame!);
    // 皇甫嵩是英才,名望不到門檻時正向的交情加不進去(和其他來源一樣)
    expect(bondOf(w, a, 'huangfusong')).toBe(b0);
  });

  it('送信:要走到指定的鄰城才算;走到別的城不算', async () => {
    const { w, a } = await setup();
    const id = spawn(w, a, 'luzhi', 'plea_message')!;
    const card = (await inbox(a)).open[0];
    const target = (w.built.db.prepare('SELECT target_city FROM approaches WHERE id = ?').get(id) as any).target_city as string;
    const ye = cities.find((c) => c.id === 'ye')!;
    expect(ye.neighbors).toContain(target);
    const targetName = cities.find((c) => c.id === target)!.name;
    expect(card.text).toContain(`送到${targetName}`);
    await choose(a, id, 'accept');
    const other = cities.find((c) => c.id !== target && c.id !== 'ye')!.id;
    w.built.game.events.emit({ type: 'Arrived', characterId: a.id, cityId: other, at: w.clock.t });
    expect((await inbox(a)).active[0].task.progress).toBe(0);
    const b0 = bondOf(w, a, 'luzhi');
    w.built.game.events.emit({ type: 'Arrived', characterId: a.id, cityId: target, at: w.clock.t });
    const box = await inbox(a);
    expect(box.recent[0]).toMatchObject({ id, status: 'done' });
    expect(bondOf(w, a, 'luzhi')).toBe(b0 + 9);
  });

  it('借錢有三種回應;推辭或放著不理都會扣交情', async () => {
    const { w, a } = await setup();
    const b0 = bondOf(w, a, 'luzhi');
    const id = spawn(w, a, 'luzhi', 'plea_gold')!;
    const r = await choose(a, id, 'lend');
    expect(row(w, a).gold).toBe(100000 - gold(w, 12));
    expect(bondOf(w, a, 'luzhi')).toBe(b0 + 9);
    expect(r.json.character.fame).toBe(6);

    w.clock.t += 1000;
    const id2 = spawn(w, a, 'luzhi', 'plea_gold')!;
    await choose(a, id2, 'decline');
    expect(bondOf(w, a, 'luzhi')).toBe(b0 + 9 - 2);

    w.clock.t += 1000;
    const id3 = spawn(w, a, 'luzhi', 'plea_gold')!;
    w.clock.t += dayMs(w) * A.openDays.plea + 1000;
    const box = await inbox(a);
    expect(box.recent[0]).toMatchObject({ id: id3, status: 'expired', seen: false });
    expect(box.recent[0].result).toContain('交情 −1');
    expect(bondOf(w, a, 'luzhi')).toBe(b0 + 9 - 2 - 1);
  });

  it('陪練:切磋的場數會累積', async () => {
    const { w, a } = await setup();
    const id = spawn(w, a, 'luzhi', 'plea_spar')!;
    await choose(a, id, 'accept');
    for (let i = 0; i < 3; i++) w.built.game.events.emit({ type: 'SparDone', characterId: a.id, targetId: 'npc:某人', won: true });
    expect((await inbox(a)).recent[0]).toMatchObject({ id, status: 'done' });
  });
});

describe('義兄弟與宿敵', () => {
  it('義兄弟有專屬的家書;一般的相識不會寄', async () => {
    const { w, a } = await setup();
    expect(spawn(w, a, 'luzhi', 'letter_sworn')).toBeNull();
    setBond(w, a, 'luzhi', 100);
    expect((await a.call('POST', '/api/relations/swear', { figureId: 'luzhi' })).status).toBe(200);
    const g0 = row(w, a).gold;
    const id = spawn(w, a, 'luzhi', 'letter_sworn')!;
    expect((await inbox(a)).open[0]).toMatchObject({ who: 'sworn', title: '盧植捎來家書' });
    await choose(a, id, 'keep');
    expect(row(w, a).gold).toBe(g0 + gold(w, 8));
  });

  it('宿敵會下戰書:應戰之後在期限內去對決(不論勝負)就有名望;宿敵不會寄一般的信', async () => {
    const w = await world({ city: { ...balance.city, sparNpcMax: 6 } });
    const a = await w.join('甲君');
    goto(w, 185, 1);
    place(w, a, 'ye');
    refill(w, a);
    set(w, a, { fame: 100 });
    await a.call('POST', '/api/city/spar', { target: 'fig:luzhi' });
    expect((await a.call('POST', '/api/relations/rival', { figureId: 'luzhi' })).status).toBe(200);
    expect(spawn(w, a, 'luzhi', 'letter_greet')).toBeNull();
    // 戰書要他不在你這座城才會寄
    expect(spawn(w, a, 'luzhi', 'letter_challenge')).toBeNull();
    place(w, a, 'xuchang');
    const id = spawn(w, a, 'luzhi', 'letter_challenge')!;
    const card = (await inbox(a)).open[0];
    expect(card).toMatchObject({ who: 'rival', title: '盧植的戰書' });
    expect(card.options[0].task.text).toBe('4 個遊戲日內到鄴和他對決一場');
    await choose(a, id, 'accept');
    w.clock.t += dayMs(w);
    place(w, a, 'ye');
    refill(w, a);
    const f0 = row(w, a).fame;
    const duel = await a.call('POST', '/api/relations/duel');
    expect(duel.status).toBe(200);
    expect(duel.json.duel.won).toBe(false);
    expect(row(w, a).fame).toBe(f0 + 12);
    expect((await inbox(a)).recent[0]).toMatchObject({ id, status: 'done' });
  });

  it('人物退場之後,還沒了結的事不了了之,沒有獎懲', async () => {
    const { w, a } = await setup();
    const id1 = spawn(w, a, 'luzhi', 'plea_gold')!;
    w.clock.t += 1000;
    const id2 = spawn(w, a, 'luzhi', 'plea_spar')!;
    await choose(a, id2, 'accept');
    const b0 = bondOf(w, a, 'luzhi');
    goto(w, 192, 7);
    const box = await inbox(a);
    expect(box.open).toHaveLength(0);
    expect(box.active).toHaveLength(0);
    expect(box.recent.map((c: any) => c.id).sort()).toEqual([id1, id2].sort());
    for (const c of box.recent) expect(c).toMatchObject({ status: 'expired', seen: true });
    expect(bondOf(w, a, 'luzhi')).toBe(b0);
    expect(spawn(w, a, 'luzhi', 'letter_greet')).toBeNull();
  });
});

describe('每天擲一次', () => {
  const sure = { approaches: { ...A, chanceBase: 1, chanceMax: 1 } } as Partial<BalanceConfig>;

  it('一個遊戲日只擲一次;同一位人物有間隔;同時最多兩件沒了結', async () => {
    const { w, a } = await setup(sure, true);
    setBond(w, a, 'huangfusong', 35);
    let box = await inbox(a);
    expect(box.open).toHaveLength(1);
    const first = box.open[0].figureId;
    box = await inbox(a);
    expect(box.open).toHaveLength(1);
    // 第二天:換另一位(第一位還在間隔內)
    w.clock.t += dayMs(w);
    box = await inbox(a);
    expect(box.open.length + box.recent.length).toBe(2);
    const figs = [...box.open, ...box.recent].map((c: any) => c.figureId);
    expect(new Set(figs)).toEqual(new Set(['luzhi', 'huangfusong']));
    expect(figs).toContain(first);
    const pendingNow = box.open.length;
    // 第三天:如果兩件都還沒了結就不會再來
    w.clock.t += 1000;
    box = await inbox(a);
    expect(box.open.length).toBe(pendingNow);
    expect((w.built.db.prepare('SELECT COUNT(*) AS n FROM approaches WHERE character_id = ?').get(a.id) as any).n).toBe(2);
  });

  it('不認識任何人就不會有人來;預設關閉時也不會(其他測試不受影響)', async () => {
    const lonely = await world(sure, true);
    const b = await lonely.join('乙君');
    goto(lonely, 185, 1);
    place(lonely, b, 'ye');
    expect((await inbox(b)).open).toHaveLength(0);

    const { a } = await setup(sure, false);
    expect((await inbox(a)).open).toHaveLength(0);
  });

  it('有人來找你時,總覽的提示與選單的提醒都看得到', async () => {
    const { w, a } = await setup(sure, true);
    const goals = (await a.call('GET', '/api/goals')).json;
    expect(goals.approaches).toMatchObject({ open: 1, unseen: 0 });
    const hint = goals.hints.find((h: any) => h.id === 'approach');
    expect(hint.text).toContain('盧植');
    expect(hint.link).toBe('#/bonds');
    const box = await inbox(a);
    const c = box.open[0];
    await choose(a, c.id, c.options[c.options.length - 1].id);
    expect((await a.call('GET', '/api/goals')).json.approaches.open).toBe(0);
    void w;
  });
});

describe('往事:人物來找你時會提起發生過的事', () => {
  const mem = (over: Partial<ApproachMemory> = {}): ApproachMemory => ({ last: null, duelWon: null, giftDaysAgo: null, visits: 0, daysSinceVisit: null, swornDays: null, knownDays: 0, tier: 1, rival: false, ...over });
  const M = A.memory;

  it('上一次來往留下什麼:守信、失信、沒回應;當場了結的看交情增減', () => {
    expect(pastKind('done', 0, balance)).toBe('kept');
    expect(pastKind('failed', -4, balance)).toBe('broken');
    expect(pastKind('expired', 0, balance)).toBe('ignored');
    expect(pastKind('answered', -1, balance)).toBe('slighted');
    expect(pastKind('answered', M.favoredAt, balance)).toBe('favored');
    expect(pastKind('answered', M.favoredAt - 1, balance)).toBe('plain');
  });

  it('提哪一件:上一次來往優先,太久以前的不提;再來是對決、送禮、久未見面、結義、常客、舊識;都沒有就不提', () => {
    expect(recallPick(mem(), balance)).toBeNull();
    expect(recallPick(mem({ last: { kind: 'plain', daysAgo: 0 } }), balance)).toBeNull();
    expect(recallPick(mem({ last: { kind: 'broken', daysAgo: 1 }, knownDays: 99, visits: 9 }), balance)).toBe('broken');
    expect(recallPick(mem({ last: { kind: 'broken', daysAgo: M.recallDays + 1 }, knownDays: M.oldDays }), balance)).toBe('old');
    expect(recallPick(mem({ rival: true, duelWon: false, knownDays: 99 }), balance)).toBe('duel_lost');
    expect(recallPick(mem({ rival: true, duelWon: true }), balance)).toBe('duel_won');
    expect(recallPick(mem({ duelWon: true }), balance)).toBeNull();
    expect(recallPick(mem({ giftDaysAgo: M.giftDays, visits: 9 }), balance)).toBe('gift');
    expect(recallPick(mem({ tier: 2, daysSinceVisit: M.absentDays, swornDays: 5 }), balance)).toBe('absent');
    expect(recallPick(mem({ tier: 1, daysSinceVisit: M.absentDays, swornDays: 5 }), balance)).toBe('sworn');
    expect(recallPick(mem({ visits: M.regularVisits, daysSinceVisit: 0, knownDays: 99 }), balance)).toBe('regular');
  });

  it('每一件事都有簡稱;每一種往事都有句子,佔位符認得', () => {
    for (const d of approaches) expect(d.memo.length, d.id).toBeGreaterThan(0);
    for (const k of RECALL_KEYS) {
      expect(APPROACH_RECALLS[k].length, k).toBeGreaterThan(0);
      for (const t of APPROACH_RECALLS[k]) for (const m of t.matchAll(/\{(\w+)\}/g)) expect(['name', 'memo', 'n'], t).toContain(m[1]);
    }
  });

  it('失信之後他再來,會提起那件事;那句話來的時候就定下,不會變', async () => {
    const { w, a } = await setup();
    w.built.db.prepare('UPDATE bonds SET met_at = ? WHERE character_id = ?').run(w.clock.t, a.id);
    const first = spawn(w, a, 'luzhi', 'plea_message')!;
    expect((await inbox(a)).open[0].recall).toBeNull();
    await choose(a, first, 'accept');
    w.clock.t += 5 * dayMs(w);
    expect((await inbox(a)).recent[0]).toMatchObject({ id: first, status: 'failed' });
    const again = spawn(w, a, 'luzhi', 'letter_greet')!;
    let box = await inbox(a);
    const line = box.open[0].recall as string;
    expect(box.open[0].id).toBe(again);
    expect(line).toContain('上回託你送信');
    expect(APPROACH_RECALLS.broken.map((t) => t.replaceAll('{name}', '盧植').replaceAll('{memo}', '託你送信'))).toContain(line);
    w.clock.t += 2 * dayMs(w);
    box = await inbox(a);
    expect(box.open[0].recall).toBe(line);
  });

  it('待他厚、怠慢他、不理他,下次來的時候說的話都不一樣', async () => {
    const { w, a } = await setup();
    w.built.db.prepare('UPDATE bonds SET met_at = ? WHERE character_id = ?').run(w.clock.t, a.id);
    const lineAfter = async (defId: string, option: string | null, memo: string) => {
      const id = spawn(w, a, 'luzhi', defId)!;
      if (option) await choose(a, id, option);
      else w.clock.t += 3 * dayMs(w);
      await inbox(a);
      const next = spawn(w, a, 'luzhi', 'letter_advice')!;
      const c = (await inbox(a)).open.find((x: any) => x.id === next);
      await choose(a, next, 'read');
      expect(c.recall, defId).toContain(memo);
      return c.recall as string;
    };
    const pool = (k: 'favored' | 'slighted' | 'ignored', memo: string) => APPROACH_RECALLS[k].map((t) => t.replaceAll('{name}', '盧植').replaceAll('{memo}', memo));
    expect(pool('favored', '來信問候')).toContain(await lineAfter('letter_greet', 'gift', '來信問候'));
    w.clock.t += dayMs(w);
    expect(pool('slighted', '登門坐坐')).toContain(await lineAfter('call_drop_by', 'away', '登門坐坐'));
    w.clock.t += dayMs(w);
    expect(pool('ignored', '向你週轉')).toContain(await lineAfter('plea_gold', null, '向你週轉'));
  });
});
