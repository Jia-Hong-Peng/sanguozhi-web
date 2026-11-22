import { describe, expect, it } from 'vitest';
import { affixes, balance as cfg, enemies, itemTemplates } from '@sgz/data';
import {
  addExp,
  attributeDetails,
  buildEnemyCombatant,
  buildPlayerCombatant,
  checkTrain,
  computeRewards,
  createRng,
  expToNext,
  firstFreeCell,
  generateItem,
  maxHp,
  regenExpeditionPoints,
  regenHp,
  rollLoot,
  runCombat,
  trainCap,
  trainCost,
  type Combatant,
  type Equipped,
  type Item,
} from '../src/index';

const zero = { str: 0, dex: 0, agi: 0, con: 0, cha: 0, int: 0 };

function makeItem(over: Partial<Item> = {}): Item {
  return {
    id: 'x',
    templateId: 't',
    name: '測試',
    slot: 'weapon',
    rarity: 'common',
    itemLevel: 1,
    levelReq: 1,
    minDamage: 5,
    maxDamage: 9,
    armor: 0,
    block: 0,
    attrs: {},
    crit: 0,
    prefix: null,
    suffix: null,
    sellValue: 1,
    ...over,
  };
}

function fighter(level: number, over: Partial<Combatant> = {}): Combatant {
  const attrs = { str: 20, dex: 20, agi: 20, con: 20, cha: 10, int: 10 };
  return {
    name: 'x',
    level,
    maxHp: maxHp(level, attrs.con, cfg),
    attrs,
    minDamage: 6,
    maxDamage: 10,
    armor: 0,
    block: 0,
    crit: 0,
    ...over,
  };
}

describe('屬性訓練', () => {
  it('費用公式與設計文件的表一致', () => {
    expect(trainCost(0, cfg)).toBe(20);
    expect(trainCost(10, cfg)).toBe(51);
    expect(trainCost(50, cfg)).toBe(263);
  });

  it('費用隨已訓練值遞增', () => {
    let prev = 0;
    for (let i = 0; i < 60; i++) {
      const c = trainCost(i, cfg);
      expect(c).toBeGreaterThanOrEqual(prev);
      prev = c;
    }
  });

  it('金幣不足不能訓練,足夠則回傳費用', () => {
    expect(checkTrain(0, 1, 19, cfg)).toEqual({ ok: false, reason: 'gold', cost: 20 });
    expect(checkTrain(0, 1, 20, cfg)).toEqual({ ok: true, cost: 20, newTrained: 1 });
  });

  it('達到訓練上限就不能再訓練', () => {
    const cap = trainCap(1, cfg);
    expect(checkTrain(cap, 1, 1e9, cfg)).toEqual({ ok: false, reason: 'cap', cost: null });
  });

  it('有效屬性 = 基本 + 訓練 + 裝備 + 暫時', () => {
    const equipped: Equipped = { weapon: makeItem({ attrs: { str: 4 } }), ring: makeItem({ slot: 'ring', attrs: { str: 1 } }) };
    const d = attributeDetails(
      { level: 1, trained: { ...zero, str: 10 }, equipped, temporary: { str: 2 } },
      cfg,
    );
    expect(d.str).toMatchObject({ base: 10, trained: 10, equipment: 5, temporary: 2, effective: 27 });
    expect(d.dex.effective).toBe(10);
  });
});

describe('等級與經驗', () => {
  it('9 級所需經驗與截圖校準值相符', () => {
    expect(expToNext(9, cfg)).toBe(85);
  });

  it('連續升級並保留多餘經驗', () => {
    const r = addExp(1, 0, 10 + 10 + 10 + 5, cfg);
    expect(r.level).toBeGreaterThan(1);
    expect(r.exp).toBeGreaterThanOrEqual(0);
  });

  it('滿級後不再升級', () => {
    const r = addExp(cfg.level.max, 0, 1e9, cfg);
    expect(r).toMatchObject({ level: cfg.level.max, exp: 0, levelsGained: 0 });
  });

  it('拒絕負數經驗', () => {
    expect(() => addExp(1, 0, -1, cfg)).toThrow();
  });

  it('最大生命 = 基礎 + 每級 × 等級 + 每點體質 × 體質', () => {
    const { base, perLevel, quad, perCon } = cfg.hp;
    expect(maxHp(9, 60, cfg)).toBe(Math.floor(base + perLevel * 9 + quad * 81 + perCon * 60));
    expect(maxHp(10, 60, cfg)).toBeGreaterThan(maxHp(9, 60, cfg));
    expect(maxHp(9, 61, cfg)).toBeGreaterThan(maxHp(9, 60, cfg));
  });
});

describe('計時器', () => {
  it('出征點數依時間回復,且不超過上限', () => {
    const t0 = 1_000_000;
    const s = regenExpeditionPoints({ points: 0, updatedAt: t0 }, t0 + 35 * 60_000, cfg);
    expect(s.points).toBe(3);
    const full = regenExpeditionPoints({ points: 19, updatedAt: t0 }, t0 + 999 * 60_000, cfg);
    expect(full.points).toBe(cfg.points.expedition.max);
  });

  it('不足一點的時間會保留,不會被吃掉', () => {
    const t0 = 0;
    const a = regenExpeditionPoints({ points: 0, updatedAt: t0 }, 15 * 60_000, cfg);
    expect(a.points).toBe(1);
    const b = regenExpeditionPoints(a, 20 * 60_000, cfg);
    expect(b.points).toBe(2);
  });

  it('時間倒退不會讓點數變負或變多', () => {
    const s = regenExpeditionPoints({ points: 5, updatedAt: 1000 }, 0, cfg);
    expect(s.points).toBe(5);
  });

  it('遊戲速度只加快回復', () => {
    const fast = { ...cfg, gameSpeed: 5 };
    const s = regenExpeditionPoints({ points: 0, updatedAt: 0 }, 10 * 60_000, fast);
    expect(s.points).toBe(5);
  });

  it('生命隨時間回復,不超過上限', () => {
    const r = regenHp({ hp: 10, updatedAt: 0 }, 3_600_000, 100, 0, cfg);
    expect(r.hp).toBeCloseTo(10 + 100 * cfg.hp.regenPctPerHour, 5);
    expect(regenHp({ hp: 10, updatedAt: 0 }, 1e12, 100, 0, cfg).hp).toBe(100);
  });
});

describe('戰鬥引擎', () => {
  it('固定種子必須得到完全相同的結果', () => {
    const a = fighter(5);
    const d = fighter(5);
    const r1 = runCombat({ seed: 12345, attacker: a, defender: d, config: cfg });
    const r2 = runCombat({ seed: 12345, attacker: a, defender: d, config: cfg });
    expect(r1).toEqual(r2);
  });

  it('不同種子結果不同(至少事件序列不同)', () => {
    const a = fighter(5);
    const d = fighter(5);
    const outcomes = new Set<string>();
    for (let s = 1; s <= 20; s++) {
      outcomes.add(JSON.stringify(runCombat({ seed: s, attacker: a, defender: d, config: cfg }).events));
    }
    expect(outcomes.size).toBeGreaterThan(1);
  });

  it('在回合上限內結束,傷害與生命都是有限的非負數', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const r = runCombat({ seed, attacker: fighter(8), defender: fighter(8), config: cfg });
      expect(r.rounds).toBeLessThanOrEqual(cfg.combat.maxRounds);
      expect(['a', 'd']).toContain(r.winner);
      for (const e of r.events) {
        expect(Number.isFinite(e.damage)).toBe(true);
        expect(e.damage).toBeGreaterThanOrEqual(0);
        expect(e.hpA).toBeGreaterThanOrEqual(0);
        expect(e.hpD).toBeGreaterThanOrEqual(0);
        if (e.kind === 'hit') expect(e.damage).toBeGreaterThanOrEqual(cfg.combat.minDamage);
      }
    }
  });

  it('生命歸零的一方落敗', () => {
    const strong = fighter(10, { minDamage: 500, maxDamage: 500 });
    const weak = fighter(1);
    const r = runCombat({ seed: 1, attacker: strong, defender: weak, config: cfg });
    expect(r.winner).toBe('a');
    expect(r.finalHp.d).toBe(0);
  });

  it('超過回合上限時,剩餘生命百分比高者勝', () => {
    const tank = fighter(5, { minDamage: 0, maxDamage: 0 });
    const r = runCombat({ seed: 1, attacker: tank, defender: { ...tank }, config: { ...cfg, combat: { ...cfg.combat, minDamage: 0 } } });
    expect(r.timedOut).toBe(true);
    expect(r.rounds).toBe(cfg.combat.maxRounds);
    expect(r.winner).toBe('d'); // 平手守方勝
  });

  it('護甲與格擋會降低傷害', () => {
    const noArmor = fighter(5);
    const armored = fighter(5, { armor: 200, block: 0.4 });
    const dmg = (def: Combatant) => {
      let total = 0;
      for (let s = 1; s <= 200; s++) {
        const r = runCombat({ seed: s, attacker: noArmor, defender: def, config: cfg });
        total += r.events.filter((e) => e.actor === 'a').reduce((n, e) => n + e.damage, 0) / Math.max(1, r.rounds);
      }
      return total;
    };
    expect(dmg(armored)).toBeLessThan(dmg(noArmor));
  });

  it('可以讓指定的起始生命生效', () => {
    const a = fighter(5);
    a.hp = 1;
    const r = runCombat({ seed: 3, attacker: a, defender: fighter(5), config: cfg });
    expect(r.finalHp.a).toBeLessThanOrEqual(1);
  });
});

describe('裝備產生', () => {
  const tmpl = itemTemplates.find((t) => t.id === 'wpn_liuye')!;

  it('相同種子產生相同裝備,數值已固定', () => {
    const mk = () => generateItem(createRng(7), cfg, affixes, { id: 'a', template: tmpl, itemLevel: 8, rarity: 'rare' });
    const x = mk();
    expect(mk()).toEqual(x);
    expect(JSON.parse(JSON.stringify(x))).toEqual(x);
  });

  it('稀有度決定詞綴數量', () => {
    const count = (rarity: Parameters<typeof generateItem>[3]['rarity']) => {
      const it = generateItem(createRng(1), cfg, affixes, { id: 'a', template: tmpl, itemLevel: 10, rarity });
      return Object.keys(it.attrs).length + (it.crit > 0 ? 1 : 0);
    };
    expect(count('uncommon')).toBeLessThanOrEqual(1);
    expect(count('rare')).toBeLessThanOrEqual(2);
    expect(count('legendary')).toBeLessThanOrEqual(4);
  });

  it('更高稀有度的武器傷害更高', () => {
    const avg = (r: 'common' | 'legendary') => {
      const it = generateItem(createRng(1), cfg, affixes, { id: 'a', template: tmpl, itemLevel: 10, rarity: r });
      return (it.minDamage + it.maxDamage) / 2;
    };
    expect(avg('legendary')).toBeGreaterThan(avg('common'));
  });

  it('forceMods 可以固定詞綴數', () => {
    for (let s = 1; s < 30; s++) {
      const it = generateItem(createRng(s), cfg, affixes, { id: 'a', template: tmpl, itemLevel: 5, rarity: 'legendary', forceMods: 0 });
      expect(it.prefix).toBeNull();
      expect(it.suffix).toBeNull();
      expect(Object.keys(it.attrs)).toHaveLength(0);
    }
  });

  it('戒指與護符至少有一個詞綴', () => {
    const ring = itemTemplates.find((t) => t.slot === 'ring')!;
    for (let s = 1; s < 40; s++) {
      const it = generateItem(createRng(s), cfg, affixes, { id: 'a', template: ring, itemLevel: 5, rarity: 'common' });
      expect(Object.keys(it.attrs).length + (it.crit > 0 ? 1 : 0) + (it.armor > 0 ? 1 : 0)).toBeGreaterThanOrEqual(1);
    }
  });

  it('掉落物品在範本等級範圍內', () => {
    const bandit = enemies.find((e) => e.id === 'bandit')!;
    let drops = 0;
    for (let s = 1; s <= 400; s++) {
      const it = rollLoot(createRng(s), cfg, bandit, 8, itemTemplates, affixes, () => `i${s}`);
      if (it) {
        drops++;
        const t = itemTemplates.find((x) => x.id === it.templateId)!;
        expect(it.itemLevel).toBeGreaterThanOrEqual(t.minLevel);
        expect(it.itemLevel).toBeLessThanOrEqual(t.maxLevel);
      }
    }
    expect(drops).toBeGreaterThan(0);
  });
});

describe('敵人與獎勵', () => {
  it('敵人屬性與生命為正整數', () => {
    for (const e of enemies) {
      for (let lv = e.levelMin; lv <= e.levelMax; lv++) {
        const c = buildEnemyCombatant(e, lv, cfg);
        expect(c.maxHp).toBeGreaterThan(0);
        expect(Number.isInteger(c.maxHp)).toBe(true);
        expect(c.minDamage).toBeGreaterThanOrEqual(1);
        expect(c.maxDamage).toBeGreaterThanOrEqual(c.minDamage);
      }
    }
  });

  it('較高等級的敵人更強', () => {
    const e = enemies.find((x) => x.id === 'bandit')!;
    const lo = buildEnemyCombatant(e, 6, cfg);
    const hi = buildEnemyCombatant(e, 12, cfg);
    expect(hi.maxHp).toBeGreaterThan(lo.maxHp);
    expect(hi.maxDamage).toBeGreaterThan(lo.maxDamage);
  });

  it('獎勵是正整數,打低級敵人獎勵遞減', () => {
    const e = enemies.find((x) => x.id === 'rat')!;
    const same = computeRewards(createRng(1), cfg, e, 2, 2);
    const farm = computeRewards(createRng(1), cfg, e, 2, 20);
    expect(same.exp).toBeGreaterThan(0);
    expect(Number.isInteger(same.gold)).toBe(true);
    expect(farm.exp).toBeLessThan(same.exp);
    expect(farm.gold).toBeLessThan(same.gold);
  });
});

describe('背包格子', () => {
  it('回傳第一個空格,滿了回傳 null', () => {
    expect(firstFreeCell([], cfg)).toEqual({ page: 0, cell: 0 });
    expect(firstFreeCell([{ page: 0, cell: 0 }, { page: 0, cell: 2 }], cfg)).toEqual({ page: 0, cell: 1 });
    const per = cfg.inventory.cols * cfg.inventory.rows;
    const all = Array.from({ length: per * cfg.inventory.pages }, (_, i) => ({ page: Math.floor(i / per), cell: i % per }));
    expect(firstFreeCell(all, cfg)).toBeNull();
  });
});

describe('玩家戰鬥資料', () => {
  it('裝備加成進入戰鬥數值', () => {
    const equipped: Equipped = {
      weapon: makeItem({ minDamage: 10, maxDamage: 20, attrs: { str: 5 } }),
      chest: makeItem({ slot: 'chest', armor: 12, minDamage: 0, maxDamage: 0 }),
    };
    const c = buildPlayerCombatant({ name: 'p', level: 1, trained: zero, equipped }, cfg);
    expect(c.minDamage).toBe(10);
    expect(c.armor).toBe(12);
    expect(c.attrs.str).toBe(15);
  });

  it('沒有武器時使用徒手傷害', () => {
    const c = buildPlayerCombatant({ name: 'p', level: 1, trained: zero, equipped: {} }, cfg);
    expect(c.minDamage).toBe(cfg.unarmed.min);
  });
});
