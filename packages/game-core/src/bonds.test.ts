import { describe, expect, it } from 'vitest';
import { balance, cities, encounters } from '@sgz/data';
import { ACTIVITIES, bondFameGate, bondGain, bondNextAt, bondTier, createRng, encounterChance, seedOf } from './index';

describe('交情', () => {
  it('階級依門檻:素昧、相識、相熟、知交', () => {
    const [a, b, c] = balance.bonds.tiers;
    expect(bondTier(0, balance)).toBe(0);
    expect(bondTier(a - 0.1, balance)).toBe(0);
    expect(bondTier(a, balance)).toBe(1);
    expect(bondTier(b, balance)).toBe(2);
    expect(bondTier(c, balance)).toBe(3);
    expect(bondNextAt(0, balance)).toBe(a);
    expect(bondNextAt(b, balance)).toBe(c);
    expect(bondNextAt(c, balance)).toBeNull();
  });

  it('每日上限、同勢力倍率與總上限', () => {
    const B = balance.bonds;
    expect(bondGain(3, { sameFaction: false, todayGain: 0, points: 0, capped: true }, balance)).toBe(3);
    expect(bondGain(3, { sameFaction: true, todayGain: 0, points: 0, capped: true }, balance)).toBe(3 * B.sameFactionMult);
    expect(bondGain(3, { sameFaction: false, todayGain: B.dailyCap - 1, points: 0, capped: true }, balance)).toBe(1);
    expect(bondGain(3, { sameFaction: false, todayGain: B.dailyCap, points: 0, capped: true }, balance)).toBe(0);
    // 劇情任務不受每日上限
    expect(bondGain(B.story, { sameFaction: false, todayGain: B.dailyCap, points: 0, capped: false }, balance)).toBe(B.story);
    expect(bondGain(B.story, { sameFaction: false, todayGain: 0, points: B.max - 2, capped: false }, balance)).toBe(2);
  });

  it('名望門檻只有英才與奇才有', () => {
    expect(bondFameGate('C', balance)).toBe(0);
    expect(bondFameGate('B', balance)).toBe(0);
    expect(bondFameGate('A', balance)).toBe(balance.bonds.fameGate.A);
    expect(bondFameGate('S', balance)).toBe(balance.bonds.fameGate.S);
  });
});

describe('見聞', () => {
  it('機率:行程依小時數、有上限;抵達與切磋是固定值', () => {
    const E = balance.encounters;
    expect(encounterChance('activity', 1, balance)).toBeCloseTo(E.activityPerHour);
    expect(encounterChance('activity', 100, balance)).toBe(E.activityMax);
    expect(encounterChance('arrive', 0, balance)).toBe(E.arrive);
    expect(encounterChance('spar', 0, balance)).toBe(E.spar);
  });

  it('種子由文字決定:同一次觸發永遠得到同一個結果,不同觸發不同', () => {
    expect(seedOf('甲|activity|1000')).toBe(seedOf('甲|activity|1000'));
    expect(seedOf('甲|activity|1000')).not.toBe(seedOf('甲|activity|1001'));
    const roll = (s: string) => createRng(seedOf(s)).next();
    expect(roll('甲|arrive|5')).toBe(roll('甲|arrive|5'));
    // 大量不同的戳記,命中率接近設定的機率
    const p = balance.encounters.arrive;
    let hit = 0;
    for (let i = 0; i < 4000; i++) if (createRng(seedOf(`角色|arrive|${i}`)).chance(p)) hit++;
    expect(hit / 4000).toBeGreaterThan(p - 0.03);
    expect(hit / 4000).toBeLessThan(p + 0.03);
  });
});

describe('見聞的內容', () => {
  const cityIds = new Set(cities.map((c) => c.id));

  it('至少 60 件;代號不重複;每一種觸發都有不限城池、不限月份的可用內容', () => {
    expect(encounters.length).toBeGreaterThanOrEqual(60);
    expect(new Set(encounters.map((e) => e.id)).size).toBe(encounters.length);
    for (const trigger of ['activity', 'arrive', 'spar'] as const) {
      const always = encounters.filter((e) => e.triggers.includes(trigger) && !e.cities && !e.months && !e.needFigure && !e.needFaction);
      expect(always.length, trigger).toBeGreaterThanOrEqual(3);
    }
    // 每一種行程都至少有 4 件自己的見聞,重複做同一種行程不會馬上看到重複的
    for (const a of ACTIVITIES) {
      expect(encounters.filter((e) => e.triggers.includes('activity') && e.activities?.includes(a)).length, a).toBeGreaterThanOrEqual(4);
    }
  });

  it('文字與條件一致:佔位符只有 {city}、{figure};提到人物的一定需要城裡有人物;城池與行程代號都存在', () => {
    for (const e of encounters) {
      expect(e.title.length, e.id).toBeGreaterThan(0);
      expect(e.text.replaceAll('{city}', '').replaceAll('{figure}', ''), e.id).not.toMatch(/[{}]/);
      if (e.text.includes('{figure}')) expect(e.needFigure, e.id).toBe(true);
      for (const c of e.cities ?? []) expect(cityIds.has(c), `${e.id}:${c}`).toBe(true);
      for (const a of e.activities ?? []) expect((ACTIVITIES as readonly string[]).includes(a), `${e.id}:${a}`).toBe(true);
      for (const m of e.months ?? []) expect(m >= 1 && m <= 12, `${e.id}:${m}`).toBe(true);
      expect(e.weight, e.id).toBeGreaterThan(0);
    }
  });

  it('獎勵都很小:金幣最多 3 場、經驗最多 3%、回復最多 12%、名望最多 1、材料最多 1 個', () => {
    for (const e of encounters) {
      const r = e.reward;
      expect(r.goldFights ?? 0, e.id).toBeLessThanOrEqual(3);
      expect(r.expPct ?? 0, e.id).toBeLessThanOrEqual(0.03);
      expect(r.healPct ?? 0, e.id).toBeLessThanOrEqual(0.12);
      expect(r.fame ?? 0, e.id).toBeLessThanOrEqual(1);
      expect(r.materialCount ?? 0, e.id).toBeLessThanOrEqual(1);
      // 需要名將的見聞可以只給交情;其他的一定要有東西
      if (!e.needFigure) expect(Object.keys(r).length, e.id).toBeGreaterThan(0);
    }
  });
});
