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
