import { describe, expect, it } from 'vitest';
import { buildEnemyCombatant, computeRewards, createRng, expToNext } from '@sgz/core';
import { balance as cfg, enemies } from './index';

/** 守住平衡的基本不變式。完整的勝率驗收請跑 `npm run simulate`。 */
describe('平衡不變式', () => {
  it('每種敵人隨等級變強:生命、傷害、護甲都單調不減,且整體嚴格增加', () => {
    for (const e of enemies) {
      let prev = buildEnemyCombatant(e, e.levelMin, cfg);
      for (let lv = e.levelMin + 1; lv <= e.levelMax + 5; lv++) {
        const c = buildEnemyCombatant(e, lv, cfg);
        expect(c.maxHp).toBeGreaterThanOrEqual(prev.maxHp);
        expect(c.maxDamage).toBeGreaterThanOrEqual(prev.maxDamage);
        expect(c.armor).toBeGreaterThanOrEqual(prev.armor);
        expect(c.maxHp + c.maxDamage * 10 + c.armor).toBeGreaterThan(prev.maxHp + prev.maxDamage * 10 + prev.armor);
        prev = c;
      }
    }
  });

  it('打同等級敵人,升一級所需場數隨等級緩慢增加(基礎 + 斜率 × 等級 附近;低等級受最低經驗與取整影響,不檢查)', () => {
    const def = { ...enemies[3]!, expMult: 1 }; // 山賊小卒的倍率不是 1,覆寫成 1 方便推算
    let prevFights = 0;
    for (const lv of [10, 20, 40]) {
      const rw = computeRewards(createRng(1), cfg, def, lv, lv);
      const fights = expToNext(lv, cfg) / rw.exp;
      const expected = cfg.rewards.fightsBase + cfg.rewards.fightsSlope * lv;
      expect(fights).toBeGreaterThan(expected * 0.8);
      expect(fights).toBeLessThan(expected * 1.2);
      expect(fights).toBeGreaterThan(prevFights);
      prevFights = fights;
    }
  });

  it('同等級下,金幣收入隨等級增加', () => {
    const def = enemies[0]!;
    let prev = 0;
    for (const lv of [1, 5, 10, 20, 40]) {
      const g = computeRewards(createRng(3), cfg, def, lv, lv).gold;
      expect(g).toBeGreaterThan(prev);
      prev = g;
    }
  });

  it('打低很多級的敵人,獎勵會遞減(防止刷低級怪)', () => {
    const def = enemies[0]!;
    const same = computeRewards(createRng(5), cfg, def, 10, 10);
    const farm = computeRewards(createRng(5), cfg, def, 10, 25);
    expect(farm.exp).toBeLessThan(same.exp * 0.5);
  });

  it('稀有度權重、倍率與詞綴數都隨稀有度遞增', () => {
    const order = ['common', 'uncommon', 'rare', 'epic', 'legendary'] as const;
    for (let i = 1; i < order.length; i++) {
      const a = order[i - 1]!;
      const b = order[i]!;
      expect(cfg.loot.rarityMult[b]).toBeGreaterThan(cfg.loot.rarityMult[a]);
      expect(cfg.loot.sellMult[b]).toBeGreaterThan(cfg.loot.sellMult[a]);
      expect(cfg.loot.rarityWeights[b]).toBeLessThan(cfg.loot.rarityWeights[a]);
      expect(cfg.loot.modCount[b][1]).toBeGreaterThanOrEqual(cfg.loot.modCount[a][1]);
    }
  });

  it('遊戲速度預設為 1', () => {
    expect(cfg.gameSpeed).toBe(1);
  });
});
