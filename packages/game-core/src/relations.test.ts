import { describe, expect, it } from 'vitest';
import { balance } from '@sgz/data';
import { ROLE_ATTR, rivalAbandonFame, rivalResolve, swornTitle, visitBond, visitGiftCost, visitInsightChance, visitLearnExp } from './relations';

const cfg = balance;
const R = cfg.relations;

describe('人物事件的算式', () => {
  it('拜訪:贈禮的交情最多、請益最少;贈禮的花費跟著等級走', () => {
    expect(visitBond('gift', cfg)).toBeGreaterThan(visitBond('chat', cfg));
    expect(visitBond('chat', cfg)).toBeGreaterThan(visitBond('learn', cfg));
    expect(visitGiftCost(10, cfg)).toBe(Math.round(10 * R.visit.giftGoldFights));
    expect(visitGiftCost(0, cfg)).toBe(1);
  });

  it('請益:交情越深經驗越多;相熟以上才有機會領悟', () => {
    expect(visitLearnExp(1000, 0, cfg)).toBe(Math.round(1000 * R.visit.learnExpPct));
    expect(visitLearnExp(1000, 3, cfg)).toBeGreaterThan(visitLearnExp(1000, 1, cfg));
    expect(visitInsightChance(0, cfg)).toBe(0);
    expect(visitInsightChance(1, cfg)).toBe(0);
    expect(visitInsightChance(2, cfg)).toBeGreaterThan(0);
    expect(visitInsightChance(3, cfg)).toBeGreaterThan(visitInsightChance(2, cfg));
    expect(visitInsightChance(9, cfg)).toBe(visitInsightChance(3, cfg));
  });

  it('結義的稱呼看對方的性別與長幼', () => {
    expect(swornTitle('male', true)).toBe('義兄');
    expect(swornTitle('male', false)).toBe('義弟');
    expect(swornTitle('female', true)).toBe('義姊');
    expect(swornTitle('female', false)).toBe('義妹');
  });

  it('鬥志隨連敗累積、有上限;認輸賠的名望有下限,但不會賠到負的', () => {
    expect(rivalResolve(0, cfg)).toBe(0);
    expect(rivalResolve(2, cfg)).toBeCloseTo(2 * R.rival.resolvePerLoss);
    expect(rivalResolve(99, cfg)).toBe(R.rival.resolveMax);
    expect(rivalAbandonFame(10_000, cfg)).toBe(Math.round(10_000 * R.rival.abandonFamePct));
    expect(rivalAbandonFame(100, cfg)).toBe(R.rival.abandonFameMin);
    expect(rivalAbandonFame(3, cfg)).toBe(3);
  });

  it('每種定位都對應到一個屬性', () => {
    expect(ROLE_ATTR).toEqual({ dps: 'str', tank: 'con', healer: 'cha', support: 'int' });
  });
});
