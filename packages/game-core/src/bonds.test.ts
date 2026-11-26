import { describe, expect, it } from 'vitest';
import { balance } from '@sgz/data';
import { bondFameGate, bondGain, bondNextAt, bondTier, createRng, seedOf } from './index';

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

describe('文字種子', () => {
  it('種子由文字決定:同一次觸發永遠得到同一個結果,不同觸發不同', () => {
    expect(seedOf('甲|activity|1000')).toBe(seedOf('甲|activity|1000'));
    expect(seedOf('甲|activity|1000')).not.toBe(seedOf('甲|activity|1001'));
    const roll = (s: string) => createRng(seedOf(s)).next();
    expect(roll('甲|arrive|5')).toBe(roll('甲|arrive|5'));
    // 大量不同的戳記,命中率接近設定的機率
    const p = 0.25;
    let hit = 0;
    for (let i = 0; i < 4000; i++) if (createRng(seedOf(`角色|arrive|${i}`)).chance(p)) hit++;
    expect(hit / 4000).toBeGreaterThan(p - 0.03);
    expect(hit / 4000).toBeLessThan(p + 0.03);
  });
});

