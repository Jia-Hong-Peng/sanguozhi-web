import { describe, expect, it } from 'vitest';
import { balance as cfg } from '@sgz/data';
import {
  attackPower,
  cityTick,
  commandGain,
  commitTroops,
  createRng,
  defensePower,
  dominancePenalty,
  donateLoyalty,
  draftAmount,
  initialCity,
  intrigueChance,
  nextRank,
  poachChance,
  rankIndex,
  resolveWar,
  salaryFor,
  trainingAfterDraft,
  warBonusAfterFight,
  type AttrRecord,
} from './index';

const attrs = (v: number): AttrRecord => ({ str: v, dex: v, agi: v, con: v, cha: v, int: v });

describe('內政', () => {
  it('指令增加量:屬性越高越多、官階越高越多、數值越高越難加、不會超過 100', () => {
    expect(commandGain('agri', attrs(60), 20, 0, cfg)).toBeGreaterThan(commandGain('agri', attrs(10), 20, 0, cfg));
    expect(commandGain('agri', attrs(30), 20, 4, cfg)).toBeGreaterThan(commandGain('agri', attrs(30), 20, 0, cfg));
    expect(commandGain('tech', attrs(30), 80, 0, cfg)).toBeLessThan(commandGain('tech', attrs(30), 20, 0, cfg));
    expect(commandGain('tech', attrs(30), 99.9, 0, cfg)).toBeLessThanOrEqual(0.1 + 1e-9);
    expect(commandGain('tech', attrs(30), 100, 0, cfg)).toBe(0);
  });

  it('徵兵:受魅力、城裡的金與兵力上限限制;新兵拉低平均訓練度', () => {
    const st = { ...initialCity('medium', cfg) };
    const n = draftAmount(attrs(30), 0, st, 'medium', cfg);
    expect(n).toBeGreaterThan(0);
    expect(draftAmount(attrs(80), 0, st, 'medium', cfg)).toBeGreaterThan(n);
    expect(draftAmount(attrs(30), 0, { ...st, gold: 0 }, 'medium', cfg)).toBe(0);
    expect(draftAmount(attrs(30), 0, { ...st, troops: cfg.strategy.troopCap.medium }, 'medium', cfg)).toBe(0);
    expect(draftAmount(attrs(30), 0, { ...st, gold: 10 }, 'medium', cfg)).toBe(5);
    expect(trainingAfterDraft(60, 1000, 1000, cfg)).toBeLessThan(60);
    expect(trainingAfterDraft(60, 1000, 0, cfg)).toBe(60);
  });

  it('城池自然變化:有收入、養兵吃糧、斷糧逃兵;訓練與城防緩慢折舊,有下限;金糧有上限', () => {
    const st = initialCity('medium', cfg);
    const later = cityTick(st, 'medium', 10, cfg);
    expect(later.gold).toBeGreaterThan(st.gold);
    expect(later.training).toBeLessThan(st.training);
    expect(later.training).toBeGreaterThanOrEqual(cfg.strategy.minTraining);
    const starving = cityTick({ ...st, food: 0, agri: 0 }, 'medium', 10, cfg);
    expect(starving.troops).toBeLessThan(st.troops);
    expect(starving.food).toBe(0);
    expect(cityTick({ ...st, gold: cfg.strategy.goldCap }, 'medium', 1000, cfg).gold).toBeLessThanOrEqual(cfg.strategy.goldCap);
    expect(cityTick(st, 'medium', 0, cfg)).toEqual(st);
    expect(cityTick({ ...st, loyalty: 10 }, 'medium', 5, cfg).loyalty).toBeGreaterThan(10);
  });

  it('官階與薪俸:貢獻越多官階越高,薪俸隨官階與等級增加', () => {
    expect(rankIndex(0, cfg)).toBe(0);
    expect(rankIndex(cfg.strategy.ranks[3]!.contribution, cfg)).toBe(3);
    expect(rankIndex(10 ** 9, cfg)).toBe(cfg.strategy.ranks.length - 1);
    expect(nextRank(10 ** 9, cfg)).toBeNull();
    expect(nextRank(0, cfg)!.contribution).toBe(cfg.strategy.ranks[1]!.contribution);
    expect(salaryFor(3, 10, cfg)).toBeGreaterThan(salaryFor(2, 10, cfg));
    expect(salaryFor(2, 30, cfg)).toBeGreaterThan(salaryFor(2, 10, cfg));
  });

  it('米施的民忠有上限,規模越大越難', () => {
    expect(donateLoyalty(1e9, 'medium', cfg)).toBe(10);
    expect(donateLoyalty(4000, 'capital', cfg)).toBeLessThan(donateLoyalty(4000, 'small', cfg));
  });

  it('各規模的初始城池:越大越富、越多兵', () => {
    const s = (z: 'capital' | 'large' | 'medium' | 'small') => initialCity(z, cfg);
    expect(s('capital').troops).toBeGreaterThan(s('large').troops);
    expect(s('large').troops).toBeGreaterThan(s('medium').troops);
    expect(s('medium').troops).toBeGreaterThan(s('small').troops);
    for (const z of ['capital', 'large', 'medium', 'small'] as const) expect(s(z).troops).toBeLessThanOrEqual(cfg.strategy.troopCap[z]);
  });
});

describe('戰爭', () => {
  it('戰力:兵、訓練、技術、加成都是越高越強;守方有城防與主場優勢', () => {
    expect(attackPower(1000, 50, 20, 0)).toBeGreaterThan(attackPower(500, 50, 20, 0));
    expect(attackPower(1000, 80, 20, 0)).toBeGreaterThan(attackPower(1000, 20, 20, 0));
    expect(attackPower(1000, 50, 60, 0)).toBeGreaterThan(attackPower(1000, 50, 20, 0));
    expect(attackPower(1000, 50, 20, 0.2)).toBeGreaterThan(attackPower(1000, 50, 20, 0));
    const open = defensePower(1000, 50, 20, 0, 'medium', 0, cfg);
    expect(defensePower(1000, 50, 20, 80, 'medium', 0, cfg)).toBeGreaterThan(open);
    expect(open).toBeGreaterThan(attackPower(1000, 50, 20, 0));
  });

  it('結算:實力懸殊必然分出勝負;結果可重現;損失在 0 到全部之間', () => {
    const rng = () => createRng(1);
    expect(resolveWar(5000, 1000, 5000, 1000, rng(), cfg).attackerWins).toBe(true);
    expect(resolveWar(1000, 5000, 1000, 5000, rng(), cfg).attackerWins).toBe(false);
    expect(resolveWar(2000, 1900, 3000, 3000, rng(), cfg)).toEqual(resolveWar(2000, 1900, 3000, 3000, rng(), cfg));
    for (const o of [resolveWar(2000, 1900, 3000, 3000, createRng(5), cfg), resolveWar(9000, 1000, 3000, 3000, createRng(5), cfg), resolveWar(100, 9000, 3000, 3000, createRng(5), cfg)]) {
      expect(o.attackerSurvivors).toBeGreaterThanOrEqual(0);
      expect(o.attackerSurvivors).toBeLessThanOrEqual(3000);
      expect(o.defenderSurvivors).toBeGreaterThanOrEqual(0);
      expect(o.defenderSurvivors).toBeLessThanOrEqual(3000);
    }
  });

  it('勝率隨實力比單調上升', () => {
    let prev = -1;
    for (const ratio of [0.5, 0.8, 1, 1.2, 1.5, 2]) {
      let wins = 0;
      for (let i = 0; i < 400; i++) if (resolveWar(1000 * ratio, 1000, 1000, 1000, createRng(i), cfg).attackerWins) wins++;
      expect(wins).toBeGreaterThanOrEqual(prev);
      prev = wins;
    }
    expect(prev).toBe(400);
  });

  it('追趕機制:城越多進攻越吃力、有上限;派兵比例隨規模下降但有下限', () => {
    expect(dominancePenalty(5, 5, cfg)).toBe(0);
    expect(dominancePenalty(2, 5, cfg)).toBe(0);
    expect(dominancePenalty(8, 4, cfg)).toBeGreaterThan(dominancePenalty(6, 4, cfg));
    expect(dominancePenalty(100, 1, cfg)).toBe(cfg.strategy.war.catchUpMax);
    expect(commitTroops(10000, 4, 4, cfg)).toBe(Math.floor(10000 * cfg.strategy.war.commitFrac));
    expect(commitTroops(10000, 10, 4, cfg)).toBeLessThan(commitTroops(10000, 4, 4, cfg));
    expect(commitTroops(10000, 100, 4, cfg)).toBe(Math.floor(10000 * cfg.strategy.war.commitMin));
  });

  it('參戰加成:每贏一場增加一點,有上限', () => {
    expect(warBonusAfterFight(0, cfg)).toBeCloseTo(cfg.strategy.war.bonusPerWin);
    expect(warBonusAfterFight(cfg.strategy.war.bonusCap, cfg)).toBe(cfg.strategy.war.bonusCap);
  });
});

describe('謀略與挖角', () => {
  it('謀略成功率:智慧越高越容易、敵城民忠與城防越高越難,介於 10%–90%', () => {
    const st = initialCity('medium', cfg);
    expect(intrigueChance(60, st, cfg)).toBeGreaterThan(intrigueChance(10, st, cfg));
    expect(intrigueChance(30, { ...st, loyalty: 100, defense: 100 }, cfg)).toBeLessThan(intrigueChance(30, { ...st, loyalty: 0, defense: 0 }, cfg));
    for (const int of [0, 10, 50, 100, 500]) {
      const c = intrigueChance(int, st, cfg);
      expect(c).toBeGreaterThanOrEqual(0.1);
      expect(c).toBeLessThanOrEqual(0.9);
    }
  });

  it('挖角成功率:魅力與官階越高越容易,介於最低與最高之間', () => {
    expect(poachChance(80, 0, cfg)).toBeGreaterThan(poachChance(10, 0, cfg));
    expect(poachChance(30, 5, cfg)).toBeGreaterThan(poachChance(30, 0, cfg));
    expect(poachChance(0, 0, cfg)).toBeGreaterThanOrEqual(cfg.strategy.poach.minChance);
    expect(poachChance(10 ** 6, 6, cfg)).toBe(cfg.strategy.poach.maxChance);
  });
});
