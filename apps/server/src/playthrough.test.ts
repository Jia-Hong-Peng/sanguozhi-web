import { afterEach, describe, expect, it } from 'vitest';
import type { BalanceConfig } from '@sgz/core';
import { balance } from '@sgz/data';
import { buildApp, type BuiltApp } from './app';

/**
 * 新手試玩:一個新角色照「一天上線三次、每次把行動力花在打得贏的敵人上」的方式玩 12 個遊戲日,
 * 過程中照常領評定、立志、立名、訓練、穿上撿到的裝備。用來量「目標做不做得到、多久有回饋」,
 * 並把最基本的期待寫成斷言(數字印在測試輸出裡,給 BALANCING §35 用)。
 */
const open: BuiltApp[] = [];
afterEach(async () => {
  while (open.length) await open.pop()!.close().catch(() => {});
});

interface Run {
  days: Array<{ day: number; level: number; wins: number; fame: number }>;
  terms: Array<{ period: number; title: string; pledge: string; progress: number; target: number; grade: string; early: boolean }>;
  stageDay: number[];
  sessions: number;
  /** 這次上線有做到「選擇」的次數(領命、覆命、立名、換裝、訓練) */
  choices: number;
  idleSessions: number;
}

async function play(seed0: number, pledge: 'safe' | 'normal' | 'vow', days: number, perDay: number): Promise<Run> {
  const cfg = balance as BalanceConfig;
  const clock = { t: 1_700_000_000_000 };
  let seed = seed0;
  const built = await buildApp({ dbPath: ':memory:', config: cfg, clock: () => clock.t, seedSource: () => ++seed, npc: false });
  open.push(built);
  let token = '';
  const call = async (method: 'GET' | 'POST', url: string, body?: unknown) => {
    const res = await built.app.inject({ method, url, payload: body as never, headers: token ? { authorization: `Bearer ${token}` } : {} });
    return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : null };
  };
  token = (await call('POST', '/api/auth/register', { username: `pt${seed0}`, password: 'secret123' })).json.token;
  await call('POST', '/api/character', { name: `試玩${seed0}`, gender: 'male', avatar: 1 });
  await call('POST', '/api/ambition/choose', { path: 'valor' });

  const out: Run = { days: [], terms: [], stageDay: [], sessions: 0, choices: 0, idleSessions: 0 };
  const gap = 86_400_000 / cfg.gameSpeed / perDay;
  const PREFER = ['win', 'loot', 'boss', 'arena', 'spar', 'dungeon'];
  const seen = new Set<number>();

  for (let s = 0; s < days * perDay; s++) {
    out.sessions++;
    let choices = 0;
    // 評定:看結果、領命
    let cv = (await call('GET', '/api/council')).json;
    if (cv.unseen) await call('POST', '/api/council/ack');
    for (const h of cv.history) {
      if (seen.has(h.periodKey) || !h.result) continue;
      seen.add(h.periodKey);
      out.terms.push({ period: h.periodKey, title: h.title, pledge: h.pledgeName, progress: h.progress, target: h.target, grade: h.result.gradeName, early: h.result.early });
    }
    if (!cv.term && cv.proposals.length > 0) {
      const pick = [...cv.proposals].sort((a: any, b: any) => PREFER.indexOf(a.id) - PREFER.indexOf(b.id))[0];
      await call('POST', '/api/council/take', { missionId: pick.id, pledge });
      choices++;
    }
    // 穿上撿到的裝備(空欄位才穿)、有錢就訓練一次
    const inv = (await call('GET', '/api/inventory')).json;
    for (const b of inv.bag) {
      const slot = b.item.slot as string;
      if (slot && !inv.equipped[slot] && (b.item.levelReq ?? 0) <= inv.level) {
        const r = await call('POST', '/api/inventory/equip', { itemId: b.item.id });
        if (r.status === 200) {
          inv.equipped[slot] = b.item;
          choices++;
        }
      }
    }
    const me0 = (await call('GET', '/api/character')).json;
    for (const a of ['str', 'con', 'dex'] as const) {
      const d = me0.attributes[a];
      if (d.nextCost !== null && d.nextCost <= me0.gold * 0.5) {
        if ((await call('POST', '/api/character/train', { attr: a })).status === 200) choices++;
        break;
      }
    }
    // 出征:挑打得贏、等級最高的敵人,打到沒行動力或血太少
    let fought = 0;
    for (let i = 0; i < 40; i++) {
      const ex = (await call('GET', '/api/expedition')).json;
      const me = (await call('GET', '/api/character')).json;
      if (ex.points < 1 || me.hp < ex.minHp) break;
      const cands = ex.regions.filter((r: any) => !r.locked).flatMap((r: any) => r.enemies).filter((e: any) => !e.locked && e.estimatedWinRate >= 0.7);
      if (cands.length === 0) break;
      const target = cands.sort((a: any, b: any) => b.levelMax - a.levelMax || b.estimatedWinRate - a.estimatedWinRate)[0];
      if ((await call('POST', '/api/expedition/fight', { enemyId: target.id })).status !== 200) break;
      fought++;
    }
    // 覆命、立名
    cv = (await call('GET', '/api/council')).json;
    if (cv.term?.canReport) {
      await call('POST', '/api/council/report');
      choices++;
    }
    const am = (await call('GET', '/api/ambition')).json;
    if (am.current?.canClaim) {
      const r = await call('POST', '/api/ambition/claim');
      if (r.status === 200) {
        out.stageDay.push(Math.floor(s / perDay) + 1);
        choices++;
      }
    }
    out.choices += choices;
    if (choices === 0 && fought === 0) out.idleSessions++;
    if ((s + 1) % perDay === 0) {
      const me = (await call('GET', '/api/character')).json;
      out.days.push({ day: (s + 1) / perDay, level: me.level, wins: me.wins, fame: me.fame });
    }
    clock.t += gap;
  }
  const cv = (await call('GET', '/api/council')).json;
  for (const h of cv.history) {
    if (seen.has(h.periodKey) || !h.result) continue;
    out.terms.push({ period: h.periodKey, title: h.title, pledge: h.pledgeName, progress: h.progress, target: h.target, grade: h.result.gradeName, early: h.result.early });
  }
  return out;
}

describe('新手試玩(量目標做不做得到)', () => {
  it('一天上線三次、玩 12 個遊戲日:評定做得完,第一個稱號幾天內拿得到', async () => {
    const lines: string[] = [];
    for (const [label, pledge, perDay] of [['照常領命·一天 3 次', 'normal', 3], ['立軍令狀·一天 3 次', 'vow', 3], ['照常領命·一天 1 次', 'normal', 1], ['穩紮穩打·一天 1 次', 'safe', 1]] as const) {
      const r = await play(4100 + perDay * 7 + pledge.length, pledge, 12, perDay);
      const grades = r.terms.map((t) => `${t.title}${t.progress}/${t.target}${t.grade}${t.early ? '(提早)' : ''}`).join(' | ');
      lines.push(`${label}:第 1/3/6/12 天等級 ${[1, 3, 6, 12].map((d) => r.days[d - 1]?.level).join(' / ')};勝場 ${r.days.at(-1)!.wins};立名在第 ${r.stageDay.join('、') || '—'} 天;每次上線平均 ${(r.choices / r.sessions).toFixed(1)} 個選擇,${r.idleSessions} 次上線完全沒事做`);
      lines.push(`  考核:${grades}`);
      if (pledge === 'safe') {
        // 一天只上線一次的人,穩紮穩打要做得完
        expect(r.terms.filter((t) => t.grade === '甲').length).toBeGreaterThanOrEqual(Math.ceil(r.terms.length / 2));
        expect(r.stageDay[0] ?? 99).toBeLessThanOrEqual(6);
      }
      if (pledge === 'vow') {
        // 軍令狀對一天上線三次的人也不是穩拿的
        expect(r.terms.length).toBeGreaterThanOrEqual(3);
      }
      if (pledge === 'normal' && perDay === 3) {
        // 基本期待:正常玩的人,照常領命至少有一半的期數拿到甲等;第一個稱號在 6 天內
        expect(r.terms.length).toBeGreaterThanOrEqual(3);
        expect(r.terms.filter((t) => t.grade === '甲').length).toBeGreaterThanOrEqual(Math.ceil(r.terms.length / 2));
        expect(r.stageDay[0] ?? 99).toBeLessThanOrEqual(3);
      }
    }
    console.log(`\n=== 新手試玩 ===\n${lines.join('\n')}\n`);
  }, 120_000);
});

/** 什麼都做一點的玩家:量每一種差事「一期大概做得到幾次」,用來核對份量。 */
async function capacity(seed0: number, perDay: number, days: number) {
  const cfg = balance as BalanceConfig;
  const clock = { t: 1_700_000_000_000 };
  let seed = seed0;
  const built = await buildApp({ dbPath: ':memory:', config: cfg, clock: () => clock.t, seedSource: () => ++seed, npc: true });
  open.push(built);
  let token = '';
  const call = async (method: 'GET' | 'POST', url: string, body?: unknown) => {
    const res = await built.app.inject({ method, url, payload: body as never, headers: token ? { authorization: `Bearer ${token}` } : {} });
    return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : null };
  };
  token = (await call('POST', '/api/auth/register', { username: `cap${seed0}`, password: 'secret123' })).json.token;
  const id = (await call('POST', '/api/character', { name: `產能${seed0}`, gender: 'male', avatar: 1 })).json.id as string;
  const periods: Array<Record<string, number>> = [];
  const cur = (): Record<string, number> => {
    const k = Math.floor(built.game.dayKey() / cfg.council.periodDays);
    return (periods[k] ??= { win: 0, boss: 0, arena: 0, spar: 0, loot: 0, gov: 0, level: 0, wins: 0, fame: 0 });
  };
  built.game.events.on((e) => {
    if (e.characterId !== id) return;
    const c = cur();
    if (e.type === 'BattleWon' && e.source === 'expedition') c.win!++;
    if (e.type === 'MonsterDefeated' && e.boss) c.boss!++;
    if (e.type === 'ArenaWon') c.arena!++;
    if (e.type === 'SparDone') c.spar!++;
    if (e.type === 'ItemObtained') c.loot! += e.count;
    if (e.type === 'GovCommand' && e.command !== 'donate') c.gov!++;
  });
  const gap = 86_400_000 / cfg.gameSpeed / perDay;
  for (let s = 0; s < days * perDay; s++) {
    const inv = (await call('GET', '/api/inventory')).json;
    for (const b of inv.bag) {
      const slot = b.item.slot as string;
      if (slot && !inv.equipped[slot] && (b.item.levelReq ?? 0) <= inv.level) {
        if ((await call('POST', '/api/inventory/equip', { itemId: b.item.id })).status === 200) inv.equipped[slot] = b.item;
      }
    }
    const me0 = (await call('GET', '/api/character')).json;
    if (!me0.faction && me0.level >= cfg.strategy.joinMinLevel) await call('POST', '/api/hall/join');
    for (const a of ['str', 'con', 'dex'] as const) {
      const d = me0.attributes[a];
      if (d.nextCost !== null && d.nextCost <= me0.gold * 0.5) {
        await call('POST', '/api/character/train', { attr: a });
        break;
      }
    }
    // 切磋:不花行動力,能切就切
    const city = (await call('GET', '/api/city')).json;
    const roster: any[] = city.roster ?? city.city?.roster ?? [];
    for (const x of roster.filter((r) => !r.me).slice(0, 12)) {
      const r = await call('POST', '/api/city/spar', { target: x.npc ? `npc:${x.name}` : x.id });
      if (r.status !== 200 && r.json?.error?.code === 'DAILY_LIMIT') break;
    }
    // 內政:仕官之後每次上線下 4 道(挑還沒到頂的)
    if (me0.faction) {
      let done = 0;
      for (const c of ['agri', 'commerce', 'tech', 'training', 'defense']) {
        for (let i = 0; i < 4 && done < 4; i++) {
          if ((await call('POST', '/api/hall/command', { command: c })).status === 200) done++;
          else break;
        }
      }
    }
    // 出征:先打打得贏的首領,再打一般敵人
    for (let i = 0; i < 40; i++) {
      const ex = (await call('GET', '/api/expedition')).json;
      const me = (await call('GET', '/api/character')).json;
      if (ex.points < 1 || me.hp < ex.minHp) break;
      const cands = ex.regions.filter((r: any) => !r.locked).flatMap((r: any) => r.enemies).filter((e: any) => !e.locked && e.estimatedWinRate >= 0.7);
      if (cands.length === 0) break;
      const boss = i < 2 ? cands.find((e: any) => e.boss) : undefined;
      const target = boss ?? cands.sort((a: any, b: any) => b.levelMax - a.levelMax || b.estimatedWinRate - a.estimatedWinRate)[0];
      if ((await call('POST', '/api/expedition/fight', { enemyId: target.id })).status !== 200) break;
    }
    // 擂台:挑打得到的最後一名,贏了再挑一次
    for (let i = 0; i < 3; i++) {
      const ar = (await call('GET', '/api/arena')).json;
      if (!ar.unlocked || ar.onCooldown) break;
      const t = ar.rivals.filter((r: any) => r.challengeable).at(-1);
      if (!t || (await call('POST', '/api/arena/challenge', { rivalId: t.id })).status !== 200) break;
    }
    const meEnd = (await call('GET', '/api/character')).json;
    cur().level = meEnd.level;
    cur().wins = meEnd.wins;
    cur().fame = meEnd.fame;
    clock.t += gap;
  }
  return periods.filter(Boolean);
}

describe('各種差事一期的產能', () => {
  it('什麼都做一點的玩家,一期各做得到幾次(印出來核對份量)', async () => {
    const lines: string[] = [];
    for (const perDay of [3, 1]) {
      const ps = await capacity(5200 + perDay, perDay, Number(process.env.PLAY_DAYS ?? 18));
      for (const [i, p] of ps.entries()) lines.push(`一天 ${perDay} 次·第 ${i + 1} 期(等級 ${p.level}):出征勝 ${p.win} · 首領 ${p.boss} · 擂台勝 ${p.arena} · 切磋 ${p.spar} · 戰利品 ${p.loot} · 內政 ${p.gov} · 累計勝場 ${p.wins} · 名望 ${p.fame}`);
    }
    console.log(`\n=== 產能 ===\n${lines.join('\n')}\n`);
    expect(lines.length).toBeGreaterThan(0);
  }, 900_000);
});

