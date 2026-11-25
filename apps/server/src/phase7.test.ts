import { afterEach, describe, expect, it } from 'vitest';
import type { BalanceConfig } from '@sgz/core';
import { balance, cities, factions, officers } from '@sgz/data';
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
  city: (id: string, cols: Record<string, number | string>) => void;
  row: (id: string) => any;
  p: Player;
}

const open: BuiltApp[] = [];
afterEach(async () => {
  while (open.length) await open.pop()!.close().catch(() => {});
});

const H = 3_600_000;

async function world(config: BalanceConfig = balance, npc = false, seedStart = 7000): Promise<World> {
  const clock = { t: 1_700_000_000_000 };
  let seed = seedStart;
  const built = await buildApp({ dbPath: ':memory:', config, clock: () => clock.t, seedSource: () => ++seed, npc });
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
    const c = await p.call('POST', '/api/character', { name, gender: 'male', avatar: n % 12 });
    p.id = c.json.id;
    return p;
  };
  const set = (p: Player, cols: Record<string, number | string | null>) => {
    const sets = Object.keys(cols).map((k) => `${k} = ?`).join(', ');
    built.db.prepare(`UPDATE characters SET ${sets} WHERE id = ?`).run(...(Object.values(cols) as never[]), p.id);
  };
  const city = (id: string, cols: Record<string, number | string>) => {
    const sets = Object.keys(cols).map((k) => `${k} = ?`).join(', ');
    built.db.prepare(`UPDATE city_state SET ${sets} WHERE city_id = ?`).run(...(Object.values(cols) as never[]), id);
  };
  const row = (id: string) => built.db.prepare('SELECT * FROM city_state WHERE city_id = ?').get(id);
  const p = await join('旅人');
  set(p, { level: 12, gold: 1_000_000 });
  return { built, clock, join, set, city, row, p };
}

/** 在現在所在的城池仕官 */
const enlist = async (w: World, p = w.p) => {
  const r = await p.call('POST', '/api/hall/join');
  expect(r.status).toBe(200);
  return r;
};
const setRank = (w: World, p: Player, contribution: number) => w.built.db.prepare('UPDATE faction_members SET contribution = ? WHERE character_id = ?').run(contribution, p.id);
const OFFICER = balance.strategy.ranks[4]!.contribution + 200; // 校尉以上
const countCities = (w: World, f: string) => (w.built.db.prepare('SELECT COUNT(*) AS n FROM city_state WHERE faction_id = ?').get(f) as { n: number }).n;

describe('天下:初始世界', () => {
  it('21 座城都有狀態,每個勢力至少有 2 座城,總數對得上', async () => {
    const w = await world();
    const rows = w.built.db.prepare('SELECT faction_id, COUNT(*) AS n FROM city_state GROUP BY faction_id').all() as Array<{ faction_id: string; n: number }>;
    expect(rows.reduce((s, r) => s + r.n, 0)).toBe(cities.length);
    for (const f of factions) expect(rows.find((r) => r.faction_id === f.id)!.n).toBeGreaterThanOrEqual(2);
    for (const f of factions) expect(cities.find((c) => c.id === f.capital)!.faction).toBe(f.id);
  });

  it('大地圖:自己所在的城看得到準確數字,其他城是大概數字;偵察後也看得到', async () => {
    const w = await world();
    const m = (await w.p.call('GET', '/api/map')).json;
    expect(m.cities).toHaveLength(21);
    expect(m.here).toBe('xinye');
    const here = m.cities.find((c: any) => c.id === 'xinye');
    const far = m.cities.find((c: any) => c.id === 'beiping');
    expect(here.exact).toBe(true);
    expect(far.exact).toBe(false);
    expect(far.troops % 1000).toBe(0);
    expect(m.factions.reduce((s: number, f: any) => s + f.cities, 0)).toBe(21);
    // 偵察:花一點政務點數,期限內看得到準確數字
    w.built.db.prepare("UPDATE city_state SET troops = 4321 WHERE city_id = 'beiping'").run();
    const t = await w.p.call('POST', '/api/intrigue/intel', { cityId: 'beiping' });
    expect(t.status).toBe(200);
    const m2 = (await w.p.call('GET', '/api/map')).json;
    expect(m2.cities.find((c: any) => c.id === 'beiping').troops).toBe(4321);
    w.clock.t += balance.strategy.intrigue.intelMinutes * 60_000 + 1000;
    expect((await w.p.call('GET', '/api/map')).json.cities.find((c: any) => c.id === 'beiping').exact).toBe(false);
  });

  it('城池會自己產金產糧,養兵要吃糧,沒糧的軍隊會逃亡', async () => {
    const w = await world();
    const before = w.row('xiangyang');
    w.clock.t += 10 * H;
    await w.p.call('GET', '/api/map');
    const after = w.row('xiangyang');
    expect(after.gold).toBeGreaterThan(before.gold);
    w.city('xiangyang', { food: 0, agri: 0 });
    const troops = w.row('xiangyang').troops;
    w.clock.t += 5 * H;
    await w.p.call('GET', '/api/map');
    expect(w.row('xiangyang').troops).toBeLessThan(troops);
  });
});

describe('仕官與官階', () => {
  it('在城池所屬的勢力仕官;等級不夠、重複仕官會被擋', async () => {
    const w = await world();
    w.set(w.p, { level: 3 });
    expect((await w.p.call('POST', '/api/hall/join')).json.error.code).toBe('LEVEL_TOO_LOW');
    w.set(w.p, { level: 12 });
    const r = await enlist(w);
    expect(r.json.hall.member).toMatchObject({ factionId: 'jing', rank: '士卒', contribution: 0 });
    expect((await w.p.call('POST', '/api/hall/join')).json.error.code).toBe('IN_FACTION');
    expect(r.json.character.faction).toMatchObject({ id: 'jing', rank: '士卒' });
  });

  it('離開後有冷卻,之後可以到別的勢力仕官,貢獻歸零', async () => {
    const w = await world();
    await enlist(w);
    setRank(w, w.p, 500);
    expect((await w.p.call('POST', '/api/hall/leave')).status).toBe(200);
    expect((await w.p.call('POST', '/api/hall/join')).json.error.code).toBe('COOLDOWN');
    w.clock.t += balance.strategy.rejoinHours * H + 1000;
    // 搬到許昌(豫潁盟)
    w.built.db.prepare("UPDATE characters SET city_id = 'xuchang' WHERE id = ?").run(w.p.id);
    const r = await enlist(w);
    expect(r.json.hall.member).toMatchObject({ factionId: 'yu', contribution: 0 });
  });

  it('旅途中不能仕官;沒仕官不能下內政指令', async () => {
    const w = await world();
    expect((await w.p.call('POST', '/api/hall/command', { command: 'agri' })).json.error.code).toBe('NOT_IN_FACTION');
    await w.p.call('POST', '/api/world/travel', { cityId: 'wan' });
    expect((await w.p.call('POST', '/api/hall/join')).status).not.toBe(200);
  });

  it('官階隨貢獻提高', async () => {
    const w = await world();
    await enlist(w);
    const ranks = balance.strategy.ranks;
    for (const [i, r] of ranks.entries()) {
      setRank(w, w.p, r.contribution);
      expect((await w.p.call('GET', '/api/hall')).json.member.rank).toBe(r.name);
      expect((await w.p.call('GET', '/api/hall')).json.member.rankIndex).toBe(i);
    }
  });
});

describe('內政指令', () => {
  it('農業:提高城池的農業、花一點政務點數、得到貢獻;點數用完就不能再下', async () => {
    const w = await world();
    await enlist(w);
    const a0 = w.row('xinye').agri;
    const r = await w.p.call('POST', '/api/hall/command', { command: 'agri' });
    expect(r.status).toBe(200);
    expect(w.row('xinye').agri).toBeGreaterThan(a0);
    expect(r.json.result.contribution).toBe(balance.strategy.contribution.agri);
    expect(r.json.hall.member.contribution).toBe(balance.strategy.contribution.agri);
    expect(r.json.character.gov.current).toBe(balance.points.action.max - 1);
    for (let i = 0; i < balance.points.action.max - 1; i++) expect((await w.p.call('POST', '/api/hall/command', { command: 'commerce' })).status).toBe(200);
    expect((await w.p.call('POST', '/api/hall/command', { command: 'agri' })).json.error.code).toBe('NO_POINTS');
    // 點數隨時間回復
    w.clock.t += (balance.points.action.regenMinutes * 60_000) * 2 + 1000;
    expect((await w.p.call('POST', '/api/hall/command', { command: 'agri' })).status).toBe(200);
  });

  it('數值越高越難加,而且不會超過 100', async () => {
    const w = await world();
    await enlist(w);
    w.city('xinye', { agri: 99.9 });
    const r = await w.p.call('POST', '/api/hall/command', { command: 'agri' });
    expect(r.status).toBe(200);
    expect(w.row('xinye').agri).toBeLessThanOrEqual(100);
    w.city('xinye', { agri: 100 });
    expect((await w.p.call('POST', '/api/hall/command', { command: 'agri' })).json.error.code).toBe('MAXED');
    // 被擋下的指令不會扣政務點數
    expect((await w.p.call('GET', '/api/hall')).json.gov.current).toBe(balance.points.action.max - 1);
  });

  it('徵兵:增加城裡的兵、扣城裡的金、拉低平均訓練度;兵滿或沒錢就不能徵', async () => {
    const w = await world();
    await enlist(w);
    const before = w.row('xinye');
    const r = await w.p.call('POST', '/api/hall/command', { command: 'draft' });
    expect(r.status).toBe(200);
    const after = w.row('xinye');
    const n = r.json.result.troops;
    expect(n).toBeGreaterThan(0);
    expect(after.troops).toBe(before.troops + n);
    expect(after.gold).toBeLessThanOrEqual(before.gold - n * balance.strategy.draftGold + 5);
    expect(after.training).toBeLessThan(before.training);
    w.city('xinye', { gold: 0 });
    expect((await w.p.call('POST', '/api/hall/command', { command: 'draft' })).json.error.code).toBe('CANNOT_DRAFT');
    w.city('xinye', { gold: 100000, troops: balance.strategy.troopCap.small });
    expect((await w.p.call('POST', '/api/hall/command', { command: 'draft' })).json.error.code).toBe('CANNOT_DRAFT');
  });

  it('米施:捐出自己的金幣給城池,提高民忠與貢獻;不用政務點數', async () => {
    const w = await world();
    await enlist(w);
    w.city('xinye', { loyalty: 30 });
    const g0 = (await w.p.call('GET', '/api/character')).json.gold;
    expect((await w.p.call('POST', '/api/hall/command', { command: 'donate', amount: 10 })).json.error.code).toBe('BAD_AMOUNT');
    const r = await w.p.call('POST', '/api/hall/command', { command: 'donate', amount: 4000 });
    expect(r.status).toBe(200);
    expect(r.json.character.gold).toBe(g0 - 4000);
    expect(w.row('xinye').loyalty).toBeGreaterThan(30);
    expect(r.json.result.contribution).toBe(Math.floor(4000 / balance.strategy.donateGoldPerContribution));
    expect(r.json.character.gov.current).toBe(balance.points.action.max);
  });

  it('只能在自己勢力的城池下指令', async () => {
    const w = await world();
    await enlist(w);
    w.built.db.prepare("UPDATE characters SET city_id = 'xuchang' WHERE id = ?").run(w.p.id);
    expect((await w.p.call('POST', '/api/hall/command', { command: 'agri' })).json.error.code).toBe('NOT_OWN_CITY');
    expect((await w.p.call('POST', '/api/hall/command', { command: 'nonsense' })).json.error.code).toBe('BAD_COMMAND');
  });

  it('同一個冪等鍵重送:只執行一次', async () => {
    const w = await world();
    await enlist(w);
    const h = { 'idempotency-key': 'cmd-1' };
    const a0 = w.row('xinye').agri;
    await w.p.call('POST', '/api/hall/command', { command: 'agri' }, h);
    const a1 = w.row('xinye').agri;
    await w.p.call('POST', '/api/hall/command', { command: 'agri' }, h);
    expect(w.row('xinye').agri).toBe(a1);
    expect(a1).toBeGreaterThan(a0);
    expect((await w.p.call('GET', '/api/hall')).json.member.contribution).toBe(balance.strategy.contribution.agri);
  });
});

describe('薪俸', () => {
  it('剛仕官領不到,過了一天可以領,從勢力最富的城出錢,領完要再等一天', async () => {
    const w = await world();
    await enlist(w);
    expect((await w.p.call('POST', '/api/hall/salary')).json.error.code).toBe('NOT_READY');
    w.clock.t += balance.strategy.salaryHours * H + 1000;
    const g0 = (await w.p.call('GET', '/api/character')).json.gold;
    const treasury = (id: string) => (w.row(id) as any).gold as number;
    const r = await w.p.call('POST', '/api/hall/salary');
    expect(r.status).toBe(200);
    expect(r.json.paid).toBeGreaterThan(0);
    expect(r.json.character.gold).toBe(g0 + r.json.paid);
    expect(treasury('xiangyang')).toBeGreaterThan(0);
    expect((await w.p.call('POST', '/api/hall/salary')).json.error.code).toBe('NOT_READY');
  });

  it('府庫空虛就領不到,而且不會重複扣', async () => {
    const w = await world();
    await enlist(w);
    w.clock.t += balance.strategy.salaryHours * H + 1000;
    for (const id of ['xinye', 'xiangyang', 'jiangling', 'jiangxia', 'changsha']) w.city(id, { gold: 0, commerce: 0 });
    expect((await w.p.call('POST', '/api/hall/salary')).json.error.code).toBe('TREASURY_EMPTY');
    expect((await w.p.call('GET', '/api/hall')).json.member.salaryAvailable).toBe(true);
  });

  it('官階越高薪俸越多', async () => {
    const w = await world();
    await enlist(w);
    const low = (await w.p.call('GET', '/api/hall')).json.member.salary;
    setRank(w, w.p, balance.strategy.ranks[6]!.contribution);
    expect((await w.p.call('GET', '/api/hall')).json.member.salary).toBeGreaterThan(low * 5);
  });
});

describe('戰爭', () => {
  const strong = (w: World) => {
    // 讓襄陽(荊襄府)有大軍,許昌(豫潁盟)只有少少的兵,但襄陽不和許昌相鄰,所以用宛(豫潁盟)/新野
    w.city('xinye', { troops: 9000, training: 90, tech: 60 });
    w.city('wan', { troops: 500, training: 20, defense: 10, tech: 0 });
  };

  it('發起進軍:要有官階、相鄰、對方的城、來源城兵夠;兵會先從來源城扣掉', async () => {
    const w = await world();
    await enlist(w);
    strong(w);
    const d = (from: string, target: string) => w.p.call('POST', '/api/wars/declare', { from, target });
    expect((await d('xinye', 'wan')).json.error.code).toBe('RANK_TOO_LOW');
    setRank(w, w.p, OFFICER);
    expect((await d('xinye', 'luoyang')).json.error.code).toBe('NOT_ADJACENT');
    expect((await d('xinye', 'xiangyang')).json.error.code).toBe('OWN_TARGET');
    expect((await d('wan', 'xinye')).json.error.code).toBe('NOT_OWN_CITY');
    w.city('xinye', { troops: 100 });
    expect((await d('xinye', 'wan')).json.error.code).toBe('TOO_FEW_TROOPS');
    w.city('xinye', { troops: 9000 });
    const r = await d('xinye', 'wan');
    expect(r.status).toBe(200);
    expect(r.json.pending).toHaveLength(1);
    const war = r.json.pending[0];
    expect(war).toMatchObject({ from: 'xinye', target: 'wan', mySide: 'attacker' });
    expect(war.troops).toBeGreaterThan(0);
    expect(war.troops).toBeLessThan(9000);
    expect((w.row('xinye') as any).troops).toBeLessThanOrEqual(9000 - war.troops + 5);
    // 已經在進攻:同一個來源、同一個目標、同一個勢力都不能再開
    expect((await d('xinye', 'wan')).json.error.code).toBe('ALREADY_UNDER_ATTACK');
    expect((await d('xinye', 'runan')).json.error.code).toBe('SOURCE_BUSY');
    expect((await d('xiangyang', 'xinye')).json.error.code).toBe('OWN_TARGET');
  });

  it('時間到了才結算;兵力懸殊時進攻方奪城,城池易主、數值打折、傳聞出現', async () => {
    const w = await world();
    await enlist(w);
    strong(w);
    setRank(w, w.p, OFFICER);
    const before = w.row('wan') as any;
    await w.p.call('POST', '/api/wars/declare', { from: 'xinye', target: 'wan' });
    w.clock.t += balance.strategy.war.durationHours * H - 1000;
    expect(((await w.p.call('GET', '/api/wars')).json.pending as any[]).length).toBe(1);
    w.clock.t += 2000;
    const v = (await w.p.call('GET', '/api/wars')).json;
    expect(v.pending).toHaveLength(0);
    expect(v.recent[0].status).toBe('resolved');
    expect(v.recent[0].result.attackerWins).toBe(true);
    const after = w.row('wan') as any;
    expect(after.faction_id).toBe('jing');
    expect(after.troops).toBeGreaterThan(0);
    expect(after.agri).toBeLessThan(before.agri);
    expect(countCities(w, 'jing')).toBe(6);
    expect(countCities(w, 'yu')).toBe(3);
    const feed = (await w.p.call('GET', '/api/feed')).json.feed as any[];
    expect(feed.some((f) => f.kind === 'war' && f.text.includes('攻下'))).toBe(true);
    // 結算只發生一次
    await w.p.call('GET', '/api/wars');
    expect(countCities(w, 'jing')).toBe(6);
  });

  it('進攻失敗:城沒丟,殘兵回到來源城', async () => {
    const w = await world();
    await enlist(w);
    w.city('xinye', { troops: 3200, training: 10, tech: 0 });
    w.city('wan', { troops: 14000, training: 90, defense: 90, tech: 60 });
    setRank(w, w.p, OFFICER);
    await w.p.call('POST', '/api/wars/declare', { from: 'xinye', target: 'wan' });
    const home0 = (w.row('xinye') as any).troops;
    w.clock.t += balance.strategy.war.durationHours * H + 1000;
    const v = (await w.p.call('GET', '/api/wars')).json;
    expect(v.recent[0].result.attackerWins).toBe(false);
    expect((w.row('wan') as any).faction_id).toBe('yu');
    expect((w.row('xinye') as any).troops).toBeGreaterThanOrEqual(home0);
  });

  it('不能攻打勢力最後一座城;打完要休整一陣子', async () => {
    const w = await world();
    await enlist(w);
    strong(w);
    setRank(w, w.p, OFFICER);
    // 把豫潁盟剩下的城都換成荊襄府的,只留宛
    for (const id of ['xuchang', 'chenliu', 'runan']) w.city(id, { faction_id: 'ji' });
    expect((await w.p.call('POST', '/api/wars/declare', { from: 'xinye', target: 'wan' })).json.error.code).toBe('LAST_CITY');
    w.city('runan', { faction_id: 'yu' });
    expect((await w.p.call('POST', '/api/wars/declare', { from: 'xinye', target: 'wan' })).status).toBe(200);
    w.clock.t += balance.strategy.war.durationHours * H + 1000;
    await w.p.call('GET', '/api/wars');
    w.city('xuchang', { faction_id: 'yu' });
    w.city('chenliu', { faction_id: 'yu' });
    w.city('xinye', { troops: 9000 });
    expect((await w.p.call('POST', '/api/wars/declare', { from: 'xinye', target: 'runan' })).json.error.code).toBe('WAR_COOLDOWN');
    w.clock.t += balance.strategy.war.cooldownHours * H + 1000;
    expect((await w.p.call('POST', '/api/wars/declare', { from: 'xinye', target: 'runan' })).status).toBe(200);
  });

  it('參戰:屬於交戰雙方才能打,贏了替自己的一方加戰力;有次數上限、花政務點數', async () => {
    const w = await world();
    await enlist(w);
    strong(w);
    setRank(w, w.p, OFFICER);
    await w.p.call('POST', '/api/wars/declare', { from: 'xinye', target: 'wan' });
    const id = ((await w.p.call('GET', '/api/wars')).json.pending[0] as any).id;
    // 超強的英雄,讓小隊戰穩贏
    w.set(w.p, { level: 14, t_str: 200, t_dex: 200, t_agi: 200, t_con: 200, hp: 99999, hp_updated_at: w.clock.t });
    w.built.db.prepare("UPDATE items SET data = json_set(data, '$.minDamage', 4000, '$.maxDamage', 5000, '$.armor', 4000) WHERE character_id = ? AND location = 'equip' AND slot = 'weapon'").run(w.p.id);
    const r = await w.p.call('POST', `/api/wars/${id}/fight`, { mercIds: [], priority: 'weakest' });
    expect(r.status).toBe(200);
    expect(r.json.battle.won).toBe(true);
    expect(r.json.battle.title).toContain('攻城');
    expect(r.json.war.pending[0].atkBonus).toBeCloseTo(balance.strategy.war.bonusPerWin);
    expect(r.json.war.pending[0].myFights).toBe(1);
    expect(r.json.character.gov.current).toBe(balance.points.action.max - balance.strategy.war.fightPoints);
    expect(r.json.character.faction.contribution).toBe(OFFICER + balance.strategy.war.fightContribution);
    for (let i = 0; i < balance.strategy.war.maxFightsPerPlayer - 1; i++) {
      w.set(w.p, { hp: 99999, hp_updated_at: w.clock.t });
      expect((await w.p.call('POST', `/api/wars/${id}/fight`, { mercIds: [], priority: 'weakest' })).status).toBe(200);
    }
    expect((await w.p.call('POST', `/api/wars/${id}/fight`, { mercIds: [], priority: 'weakest' })).json.error.code).toBe('FIGHT_LIMIT');
    const bonus = ((await w.p.call('GET', '/api/wars')).json.pending[0] as any).atkBonus;
    expect(bonus).toBeLessThanOrEqual(balance.strategy.war.bonusCap + 1e-9);
  });

  it('不屬於交戰雙方的人不能參戰;戰爭結束後也不能', async () => {
    const w = await world();
    await enlist(w);
    strong(w);
    setRank(w, w.p, OFFICER);
    await w.p.call('POST', '/api/wars/declare', { from: 'xinye', target: 'wan' });
    const id = ((await w.p.call('GET', '/api/wars')).json.pending[0] as any).id;
    const other = await w.join('路人');
    w.set(other, { level: 12 });
    expect((await other.call('POST', `/api/wars/${id}/fight`, { mercIds: [], priority: 'weakest' })).json.error.code).toBe('NOT_PARTICIPANT');
    // 另一個勢力的人也不行
    const third = await w.join('他國人');
    w.set(third, { level: 12, city_id: 'ye' });
    await enlist(w, third);
    expect((await third.call('POST', `/api/wars/${id}/fight`, { mercIds: [], priority: 'weakest' })).json.error.code).toBe('NOT_PARTICIPANT');
    w.clock.t += balance.strategy.war.durationHours * H + 1000;
    expect((await w.p.call('POST', `/api/wars/${id}/fight`, { mercIds: [], priority: 'weakest' })).json.error.code).toBe('WAR_OVER');
  });

  it('戰爭期間目標城被別人奪走,進軍取消、兵回家', async () => {
    const w = await world();
    await enlist(w);
    strong(w);
    setRank(w, w.p, OFFICER);
    await w.p.call('POST', '/api/wars/declare', { from: 'xinye', target: 'wan' });
    const committed = ((await w.p.call('GET', '/api/wars')).json.pending[0] as any).troops;
    const home = (w.row('xinye') as any).troops;
    w.city('wan', { faction_id: 'court' });
    w.clock.t += balance.strategy.war.durationHours * H + 1000;
    await w.p.call('GET', '/api/wars');
    expect((w.row('wan') as any).faction_id).toBe('court');
    expect((w.row('xinye') as any).troops).toBeGreaterThanOrEqual(home + committed - 5);
  });

  it('勝方的參戰者在結算時得到貢獻', async () => {
    const w = await world();
    await enlist(w);
    strong(w);
    setRank(w, w.p, OFFICER);
    await w.p.call('POST', '/api/wars/declare', { from: 'xinye', target: 'wan' });
    const id = ((await w.p.call('GET', '/api/wars')).json.pending[0] as any).id;
    w.set(w.p, { level: 14, t_str: 200, t_dex: 200, t_agi: 200, t_con: 200, hp: 99999, hp_updated_at: w.clock.t });
    w.built.db.prepare("UPDATE items SET data = json_set(data, '$.minDamage', 4000, '$.maxDamage', 5000, '$.armor', 4000) WHERE character_id = ? AND location = 'equip' AND slot = 'weapon'").run(w.p.id);
    await w.p.call('POST', `/api/wars/${id}/fight`, { mercIds: [], priority: 'weakest' });
    w.clock.t += balance.strategy.war.durationHours * H + 1000;
    const c = (await w.p.call('GET', '/api/hall')).json.member.contribution;
    expect(c).toBe(OFFICER + balance.strategy.war.fightContribution + balance.strategy.war.victoryContribution);
  });
});

describe('諜略', () => {
  /** 讓謀略成功率保持中等,多試幾次看統計 */
  const tryMany = async (w: World, kind: string, target: string, n: number) => {
    const out: any[] = [];
    for (let i = 0; i < n; i++) {
      w.set(w.p, { gold: 1_000_000, hp: 99999, hp_updated_at: w.clock.t });
      w.built.db.prepare('UPDATE characters SET exp_points = 30, exp_points_updated_at = 0 WHERE id = ?').run(w.p.id);
      w.clock.t += balance.strategy.intrigue.cooldownMinutes * 60_000 + 1000;
      const r = await w.p.call('POST', '/api/intrigue/scheme', { kind, cityId: target });
      expect(r.status).toBe(200);
      out.push(r.json.outcome);
    }
    return out;
  };

  it('只能對相鄰或所在的敵城;要仕官;不能對自己人', async () => {
    const w = await world();
    expect((await w.p.call('POST', '/api/intrigue/scheme', { kind: 'rumor', cityId: 'wan' })).json.error.code).toBe('NOT_IN_FACTION');
    await enlist(w);
    const s = (kind: string, cityId: string) => w.p.call('POST', '/api/intrigue/scheme', { kind, cityId });
    expect((await s('rumor', 'beiping')).json.error.code).toBe('TOO_FAR');
    expect((await s('rumor', 'xiangyang')).json.error.code).toBe('OWN_CITY');
    expect((await s('nonsense', 'wan')).json.error.code).toBe('BAD_KIND');
  });

  it('流言降低民忠、縱火燒糧、離間降訓練;失手會受傷但不會死;每次都花錢花點數', async () => {
    const w = await world();
    await enlist(w);
    w.city('wan', { loyalty: 90, food: 100000, training: 80, defense: 0 });
    const rum = await tryMany(w, 'rumor', 'wan', 12);
    expect(rum.some((o) => o.success)).toBe(true);
    expect(rum.some((o) => !o.success)).toBe(true);
    for (const o of rum) {
      expect(o.cost).toBeGreaterThan(0);
      expect(o.chance).toBeGreaterThanOrEqual(10);
      expect(o.chance).toBeLessThanOrEqual(90);
    }
    expect((w.row('wan') as any).loyalty).toBeLessThan(90);
    w.city('wan', { food: 100000 });
    const burned = await tryMany(w, 'arson', 'wan', 12);
    expect(burned.some((o) => o.success)).toBe(true);
    expect((w.row('wan') as any).food).toBeLessThan(100000);
    w.city('wan', { training: 80 });
    await tryMany(w, 'discord', 'wan', 12);
    expect((w.row('wan') as any).training).toBeLessThan(80);
    expect((w.row('wan') as any).training).toBeGreaterThanOrEqual(balance.strategy.minTraining);
    const hp = (await w.p.call('GET', '/api/character')).json.hp;
    expect(hp).toBeGreaterThanOrEqual(1);
  });

  it('同一座城同一種謀略有冷卻', async () => {
    const w = await world();
    await enlist(w);
    const a = await w.p.call('POST', '/api/intrigue/scheme', { kind: 'rumor', cityId: 'wan' });
    expect(a.status).toBe(200);
    expect((await w.p.call('POST', '/api/intrigue/scheme', { kind: 'rumor', cityId: 'wan' })).json.error.code).toBe('COOLDOWN');
    expect((await w.p.call('POST', '/api/intrigue/scheme', { kind: 'arson', cityId: 'wan' })).status).toBe(200);
  });

  it('成功的謀略得到貢獻,失敗的沒有', async () => {
    const w = await world();
    await enlist(w);
    const out = await tryMany(w, 'rumor', 'wan', 15);
    const wins = out.filter((o) => o.success).length;
    expect((await w.p.call('GET', '/api/hall')).json.member.contribution).toBe(wins * balance.strategy.intrigue.contribution);
  });
});

describe('挖角', () => {
  const lushu = officers.find((o) => o.id === 'o_lushu')!;

  it('在武將所在的城可以看到他,成功會變成自己的部將(帶著資質),失敗退回一半禮金', async () => {
    const w = await world();
    const v = (await w.p.call('GET', '/api/intrigue')).json;
    const o = v.officers.find((x: any) => x.id === lushu.id);
    expect(o).toBeTruthy();
    expect(o.cost).toBeGreaterThan(0);
    let got = false;
    let fails = 0;
    for (let i = 0; i < 25 && !got; i++) {
      w.built.db.prepare('UPDATE characters SET exp_points = 30, exp_points_updated_at = 0, gold = 1000000 WHERE id = ?').run(w.p.id);
      const g0 = 1_000_000;
      const r = await w.p.call('POST', '/api/intrigue/poach', { officerId: lushu.id });
      expect(r.status).toBe(200);
      if (r.json.outcome.success) {
        got = true;
        expect(r.json.character.gold).toBe(g0 - o.cost);
      } else {
        fails++;
        expect(r.json.character.gold).toBe(g0 - r.json.outcome.lost);
        expect(r.json.outcome.lost).toBeLessThanOrEqual(Math.ceil(o.cost * balance.strategy.poach.failLossFrac) + 1);
      }
    }
    expect(got).toBe(true);
    const roster = (await w.p.call('GET', '/api/mercenaries')).json.roster as any[];
    const m = roster.find((x) => x.name === lushu.name);
    expect(m).toMatchObject({ role: lushu.role, grade: lushu.grade });
    expect(m.level).toBe(Math.min(lushu.level, 12));
    // 挖走之後暫時不在原地
    expect(((await w.p.call('GET', '/api/intrigue')).json.officers as any[]).some((x) => x.id === lushu.id)).toBe(false);
    expect(fails).toBeGreaterThanOrEqual(0);
  });

  it('不在這座城、部將名冊滿了、錢不夠、等級不夠,都不能挖', async () => {
    const w = await world();
    expect((await w.p.call('POST', '/api/intrigue/poach', { officerId: 'o_gengtie' })).json.error.code).toBe('NOT_HERE');
    expect((await w.p.call('POST', '/api/intrigue/poach', { officerId: 'nobody' })).status).toBe(404);
    w.set(w.p, { gold: 1 });
    expect((await w.p.call('POST', '/api/intrigue/poach', { officerId: lushu.id })).json.error.code).toBe('NOT_ENOUGH_GOLD');
    w.set(w.p, { gold: 1_000_000, level: 5 });
    expect((await w.p.call('POST', '/api/intrigue/poach', { officerId: lushu.id })).json.error.code).toBe('LOCKED');
    w.set(w.p, { level: 12 });
    for (let i = 0; i < balance.mercenary.maxRoster; i++) {
      w.built.db.prepare("INSERT INTO mercenaries (id, character_id, name, role, level, exp, priority, recruited_at, grade) VALUES (?, ?, ?, 'dps', 5, 0, 'weakest', ?, 'B')").run(`m${i}`, w.p.id, `兵${i}號`, i);
    }
    expect((await w.p.call('POST', '/api/intrigue/poach', { officerId: lushu.id })).json.error.code).toBe('ROSTER_FULL');
  });

  it('兩個人搶同一位武將:只有一個人能成功', async () => {
    const w = await world();
    const b = await w.join('對手');
    w.set(b, { level: 12, gold: 1_000_000 });
    let winners = 0;
    for (let i = 0; i < 30; i++) {
      for (const p of [w.p, b]) {
        w.built.db.prepare('UPDATE characters SET exp_points = 30, exp_points_updated_at = 0, gold = 1000000 WHERE id = ?').run(p.id);
        const r = await p.call('POST', '/api/intrigue/poach', { officerId: lushu.id });
        if (r.status === 200 && r.json.outcome.success) winners++;
      }
      if (winners > 0) break;
    }
    expect(winners).toBe(1);
  });
});

describe('NPC 勢力的行動', () => {
  const warlike: BalanceConfig = { ...balance, strategy: { ...balance.strategy, ai: { ...balance.strategy.ai, warChance: 0.5, maxActiveWars: 6 } }, npc: { ...balance.npc, tickMinutes: 10 } };

  const run = async (w: World, rounds: number) => {
    const ms = (warlike.npc.tickMinutes * 60_000) / warlike.gameSpeed;
    for (let i = 0; i < rounds; i++) {
      w.clock.t += ms + 1000;
      await w.p.call('GET', '/api/character');
    }
  };

  it('NPC 勢力會建設城池、徵兵,也會對相鄰的敵城出兵;城池總數不變、每個勢力至少留一座', async () => {
    const w = await world(warlike, true);
    const troops0 = (w.row('xinye') as any).troops;
    await run(w, 600);
    const wars = (w.built.db.prepare('SELECT COUNT(*) AS n FROM wars').get() as { n: number }).n;
    expect(wars).toBeGreaterThan(0);
    const owners = w.built.db.prepare('SELECT faction_id, COUNT(*) AS n FROM city_state GROUP BY faction_id').all() as Array<{ faction_id: string; n: number }>;
    expect(owners.reduce((s, o) => s + o.n, 0)).toBe(21);
    for (const f of factions) expect(owners.find((o) => o.faction_id === f.id)?.n ?? 0, f.id).toBeGreaterThanOrEqual(1);
    const bad = w.built.db.prepare('SELECT COUNT(*) AS n FROM city_state WHERE troops < 0 OR gold < 0 OR food < 0').get() as { n: number };
    expect(bad.n).toBe(0);
    expect(troops0).toBeGreaterThan(0);
  }, 60_000);

  it('不會一家獨大:長時間運行後,最大的勢力也沒有吃掉大半個天下', async () => {
    const results: number[] = [];
    for (const seed of [11, 2200, 5300]) {
      const w = await world(warlike, true, seed);
      await run(w, 800);
      const owners = w.built.db.prepare('SELECT faction_id, COUNT(*) AS n FROM city_state GROUP BY faction_id').all() as Array<{ faction_id: string; n: number }>;
      results.push(Math.max(...owners.map((o) => o.n)));
      for (const f of factions) expect(owners.find((o) => o.faction_id === f.id)?.n ?? 0).toBeGreaterThanOrEqual(1);
    }
    console.log('最大勢力的城池數', results.join(', '));
    for (const m of results) expect(m).toBeLessThanOrEqual(14);
  }, 120_000);

  it('沒開 NPC 時,勢力不會自己打仗(只有玩家能發起)', async () => {
    const w = await world(warlike, false);
    const ms = (warlike.npc.tickMinutes * 60_000) / warlike.gameSpeed;
    for (let i = 0; i < 50; i++) {
      w.clock.t += ms + 1000;
      await w.p.call('GET', '/api/character');
    }
    expect((w.built.db.prepare('SELECT COUNT(*) AS n FROM wars').get() as { n: number }).n).toBe(0);
  });
});

describe('資料庫版本', () => {
  it('migration 到第 9 版', async () => {
    const w = await world();
    const v = w.built.db.prepare('SELECT version FROM schema_migrations ORDER BY version').all() as Array<{ version: number }>;
    expect(v.map((x) => x.version)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29]);
  });
});
