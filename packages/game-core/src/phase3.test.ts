import { describe, expect, it } from 'vitest';
import { affixes, balance as cfg, itemTemplates, recipes, dungeons } from '@sgz/data';
import {
  addMercExp,
  applyRefine,
  buildEnemyUnit,
  buildMercenaryUnit,
  createRng,
  describePartyRounds,
  dismantleYield,
  generateItem,
  hops,
  itemAvailableAt,
  mercenaryBase,
  recipeCost,
  refineChance,
  refineCost,
  rollMaterialDrop,
  runPartyCombat,
  runCombat,
  maxHp,
  type Item,
  type PartyUnit,
  type Role,
} from './index';

const unit = (role: Role, level = 10, over: Partial<PartyUnit> = {}): PartyUnit => {
  const m = buildMercenaryUnit({ id: role, name: role, role, level, exp: 0, priority: 'weakest' }, {}, cfg);
  return { ...m, ...over };
};

const sword = (over: Partial<Item> = {}): Item => ({
  id: 'w', templateId: 't', name: '劍', slot: 'weapon', rarity: 'rare', itemLevel: 10, levelReq: 10,
  minDamage: 20, maxDamage: 30, armor: 5, block: 0, attrs: { str: 3 }, crit: 0, prefix: null, suffix: null, sellValue: 50, ...over,
});

describe('隊伍戰鬥引擎', () => {
  const allies = [unit('tank'), unit('dps'), unit('healer'), unit('support')];
  const enemies = [buildEnemyUnit({ name: '甲', role: 'dps', hp: 1, dmg: 1, armor: 1 }, 10, cfg), buildEnemyUnit({ name: '乙', role: 'tank', hp: 1, dmg: 1, armor: 1 }, 10, cfg)];

  it('固定種子必須得到完全相同的結果', () => {
    const a = runPartyCombat({ seed: 42, allies, enemies, config: cfg });
    const b = runPartyCombat({ seed: 42, allies, enemies, config: cfg });
    expect(a).toEqual(b);
  });

  it('不同種子結果不同', () => {
    const set = new Set<string>();
    for (let s = 1; s <= 15; s++) set.add(JSON.stringify(runPartyCombat({ seed: s, allies, enemies, config: cfg }).events));
    expect(set.size).toBeGreaterThan(1);
  });

  it('在回合上限內結束,生命永遠在 0 與最大生命之間', () => {
    for (let s = 1; s <= 200; s++) {
      const r = runPartyCombat({ seed: s, allies, enemies, config: cfg });
      expect(r.rounds).toBeLessThanOrEqual(cfg.party.maxRounds);
      r.finalHp.a.forEach((hp, i) => {
        expect(hp).toBeGreaterThanOrEqual(0);
        expect(hp).toBeLessThanOrEqual(allies[i]!.maxHp);
      });
      r.finalHp.d.forEach((hp, i) => {
        expect(hp).toBeGreaterThanOrEqual(0);
        expect(hp).toBeLessThanOrEqual(enemies[i]!.maxHp);
      });
      for (const e of r.events) {
        expect(Number.isFinite(e.damage)).toBe(true);
        expect(e.damage).toBeGreaterThanOrEqual(0);
        expect(e.heal).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('勝負判定:一方全滅就輸', () => {
    const weak = [unit('dps', 1, { hp: 5, maxHp: 5, minDamage: 1, maxDamage: 1 })];
    const strong = [unit('dps', 30, { minDamage: 500, maxDamage: 500 })];
    const r = runPartyCombat({ seed: 1, allies: strong, enemies: weak, config: cfg });
    expect(r.winner).toBe('a');
    expect(r.finalHp.d.every((h) => h === 0)).toBe(true);
    const r2 = runPartyCombat({ seed: 1, allies: weak, enemies: strong, config: cfg });
    expect(r2.winner).toBe('d');
  });

  it('可以帶著上一場剩下的生命進場', () => {
    const hurt = allies.map((u) => ({ ...u, hp: Math.ceil(u.maxHp * 0.3) }));
    const r = runPartyCombat({ seed: 3, allies: hurt, enemies, config: cfg });
    for (const e of r.events.slice(0, 1)) expect(e.targetHp).toBeLessThanOrEqual(allies[0]!.maxHp);
    expect(r.finalHp.a.every((h, i) => h <= allies[i]!.maxHp)).toBe(true);
  });

  it('軍醫會治療最需要的隊友,且不會治過最大生命', () => {
    const tank = unit('tank', 10, { hp: 10 });
    const healer = unit('healer', 10);
    const foe = buildEnemyUnit({ name: '木樁', role: 'dps', hp: 5, dmg: 0.001, armor: 5 }, 10, cfg);
    const r = runPartyCombat({ seed: 9, allies: [tank, healer], enemies: [foe], config: cfg });
    const heals = r.events.filter((e) => e.kind === 'heal');
    expect(heals.length).toBeGreaterThan(0);
    expect(heals[0]!.target).toEqual({ side: 'a', idx: 0 });
    for (const h of heals) expect(h.targetHp).toBeLessThanOrEqual(tank.maxHp);
  });

  it('軍師的鼓舞會提高全隊傷害', () => {
    const mk = (withSupport: boolean) => {
      const dps = unit('dps', 15);
      const team = withSupport ? [dps, unit('support', 15, { minDamage: 0, maxDamage: 0 })] : [dps];
      const foe = buildEnemyUnit({ name: '沙包', role: 'tank', hp: 30, dmg: 0.0001, armor: 0.1 }, 15, cfg);
      let total = 0;
      for (let s = 1; s <= 80; s++) {
        const r = runPartyCombat({ seed: s, allies: team, enemies: [foe], config: cfg });
        total += r.events.filter((e) => e.actor.side === 'a' && e.actor.idx === 0).reduce((n, e) => n + e.damage, 0) / Math.max(1, r.rounds);
      }
      return total;
    };
    expect(mk(true)).toBeGreaterThan(mk(false) * 1.05);
  });

  it('盾兵會吸引攻擊', () => {
    const tank = unit('tank', 10);
    const dps = unit('dps', 10);
    const foe = buildEnemyUnit({ name: '攻擊者', role: 'dps', hp: 3, dmg: 1, armor: 1, priority: 'weakest' }, 10, cfg);
    let tankHits = 0;
    let dpsHits = 0;
    for (let s = 1; s <= 60; s++) {
      const r = runPartyCombat({ seed: s, allies: [tank, dps], enemies: [foe], config: cfg });
      for (const e of r.events) {
        if (e.actor.side !== 'd' || e.kind !== 'hit') continue;
        if (e.target?.idx === 0) tankHits++;
        else dpsHits++;
      }
    }
    expect(tankHits).toBeGreaterThan(0);
    expect(dpsHits).toBeGreaterThan(0);
  });

  it('首領橫掃:每隔幾回合打到所有人', () => {
    const boss = buildEnemyUnit({ name: '首領', role: 'tank', hp: 5, dmg: 1, armor: 1, ability: 'cleave' }, 10, cfg);
    const r = runPartyCombat({ seed: 5, allies, enemies: [boss], config: cfg });
    const cleaves = r.events.filter((e) => e.kind === 'cleave');
    expect(cleaves.length).toBeGreaterThan(0);
    const firstRound = cleaves[0]!.round;
    expect(firstRound % cfg.party.cleaveEvery).toBe(0);
    expect(new Set(cleaves.filter((e) => e.round === firstRound).map((e) => e.target!.idx)).size).toBeGreaterThanOrEqual(2);
  });

  it('單挑是隊伍戰鬥的特例:雙方各一人時能正常結算', () => {
    const a = unit('dps', 10);
    const d = buildEnemyUnit({ name: '對手', role: 'dps', hp: 1, dmg: 1, armor: 1 }, 10, cfg);
    const r = runPartyCombat({ seed: 11, allies: [a], enemies: [d], config: cfg });
    expect(['a', 'd']).toContain(r.winner);
    const duel = runCombat({ seed: 11, attacker: a, defender: d, config: cfg });
    expect(['a', 'd']).toContain(duel.winner);
  });

  it('戰報文字涵蓋命中、治療、鼓舞', () => {
    const r = runPartyCombat({ seed: 2, allies, enemies, config: cfg });
    const text = describePartyRounds(r, { a: allies.map((u) => u.name), d: enemies.map((u) => u.name) });
    expect(text.length).toBe(Math.max(...r.events.map((e) => e.round)));
    expect(text.flatMap((x) => x.lines).some((l) => l.includes('傷害'))).toBe(true);
    expect(text.flatMap((x) => x.lines).every((l) => !l.includes('undefined') && !l.includes('?'))).toBe(true);
  });
});

describe('部將', () => {
  it('職位決定專長:盾兵生命與護甲高,猛將傷害高,軍醫智慧高', () => {
    const [tank, dps, healer, support] = (['tank', 'dps', 'healer', 'support'] as const).map((r) => unit(r, 20));
    expect(tank!.maxHp).toBeGreaterThan(dps!.maxHp);
    expect(tank!.armor).toBeGreaterThan(dps!.armor);
    expect(dps!.maxDamage).toBeGreaterThan(tank!.maxDamage);
    expect(healer!.attrs.int).toBeGreaterThan(dps!.attrs.int);
    expect(support!.attrs.cha).toBeGreaterThan(tank!.attrs.cha);
  });

  it('等級越高越強', () => {
    const lo = mercenaryBase('dps', 10, cfg);
    const hi = mercenaryBase('dps', 20, cfg);
    expect(hi.weapon).toBeGreaterThan(lo.weapon);
    expect(hi.attrs.str).toBeGreaterThan(lo.attrs.str);
  });

  it('裝備是加成:武器、護甲、屬性都會疊上去', () => {
    const base = buildMercenaryUnit({ id: 'x', name: 'x', role: 'dps', level: 12, exp: 0, priority: 'random' }, {}, cfg);
    const geared = buildMercenaryUnit(
      { id: 'x', name: 'x', role: 'dps', level: 12, exp: 0, priority: 'random' },
      { weapon: sword(), chest: sword({ slot: 'chest', minDamage: 0, maxDamage: 0, armor: 30, attrs: { con: 5 } }) },
      cfg,
    );
    expect(geared.minDamage).toBe(base.minDamage + 20);
    expect(geared.maxDamage).toBe(base.maxDamage + 30);
    expect(geared.armor).toBe(base.armor + 35);
    expect(geared.attrs.str).toBe(base.attrs.str + 3);
    expect(geared.maxHp).toBeGreaterThan(base.maxHp);
  });

  it('部將經驗:升級、不能超過玩家等級', () => {
    const a = addMercExp(10, 0, 100000, 12, cfg);
    expect(a.level).toBe(12);
    const b = addMercExp(10, 0, 1, 12, cfg);
    expect(b.level).toBe(10);
  });
});

describe('鍛造', () => {
  const gen = (rarity: Item['rarity'], slot: Item['slot'] = 'weapon', lvl = 10) => {
    const t = itemTemplates.find((x) => x.slot === slot && itemAvailableAt(x, lvl))!;
    return generateItem(createRng(4), cfg, affixes, { id: 'i', template: t, itemLevel: lvl, rarity });
  };

  it('拆解:稀有度越高材料越多,精品以上有精華', () => {
    const c = dismantleYield(gen('common'), cfg);
    const r = dismantleYield(gen('rare'), cfg);
    const l = dismantleYield(gen('legendary'), cfg);
    expect(c.iron).toBeGreaterThanOrEqual(1);
    expect(c.essence).toBe(0);
    expect(r.essence).toBe(cfg.crafting.essenceYield.rare);
    expect(l.iron).toBeGreaterThan(c.iron);
    expect(l.essence).toBeGreaterThan(r.essence);
  });

  it('拆解:戒指給玉屑,武器給鐵礦,胸甲主要給皮革', () => {
    expect(dismantleYield(gen('uncommon', 'ring'), cfg).jade).toBeGreaterThan(0);
    expect(dismantleYield(gen('uncommon', 'weapon'), cfg).iron).toBeGreaterThan(0);
    const ch = dismantleYield(gen('uncommon', 'chest', 20), cfg);
    expect(ch.leather).toBeGreaterThan(ch.iron);
  });

  it('配方成本隨等級與階層增加', () => {
    const normal = recipes.find((r) => r.id === 'normal_weapon')!;
    const master = recipes.find((r) => r.id === 'master_weapon')!;
    expect(recipeCost(normal, 20, cfg).iron).toBeGreaterThan(recipeCost(normal, 5, cfg).iron);
    expect(recipeCost(master, 20, cfg).iron).toBeGreaterThan(recipeCost(normal, 20, cfg).iron);
    expect(recipeCost(master, 20, cfg).essence).toBeGreaterThan(recipeCost(normal, 20, cfg).essence);
    expect(recipeCost(normal, 20, cfg).gold).toBeGreaterThan(0);
  });

  it('每個部位都有三階配方,另有六張神兵譜', () => {
    expect(recipes.filter((r) => !r.uniqueTemplateId)).toHaveLength(24);
    expect(recipes.filter((r) => r.uniqueTemplateId)).toHaveLength(6);
  });

  it('精煉:數值隨等級提高,上限內成功率遞減', () => {
    let it = gen('rare');
    const base = { min: it.minDamage, max: it.maxDamage, armor: it.armor, sell: it.sellValue };
    for (let i = 0; i < cfg.crafting.refine.max; i++) {
      const next = applyRefine(it, cfg);
      expect(next.refine).toBe((it.refine ?? 0) + 1);
      expect(next.minDamage).toBeGreaterThan(it.minDamage);
      expect(next.maxDamage).toBeGreaterThanOrEqual(next.minDamage);
      expect(next.armor).toBeGreaterThanOrEqual(it.armor);
      expect(refineChance(next.refine!, cfg)).toBeLessThanOrEqual(refineChance(it.refine ?? 0, cfg));
      it = next;
    }
    expect(it.minDamage).toBeGreaterThan(base.min);
    expect(it.sellValue).toBeGreaterThan(base.sell);
    expect(() => applyRefine(it, cfg)).toThrow();
  });

  it('精煉不會修改原物件,戒指每級加強屬性', () => {
    const ring = gen('uncommon', 'ring');
    const before = JSON.stringify(ring);
    const r = applyRefine(ring, cfg);
    expect(JSON.stringify(ring)).toBe(before);
    const k = Object.keys(ring.attrs)[0] as keyof Item['attrs'];
    if (k) expect(r.attrs[k]).toBe((ring.attrs[k] ?? 0) + 1);
  });

  it('精煉成本隨精煉等級增加', () => {
    const a = refineCost(gen('rare'), cfg);
    const b = refineCost({ ...gen('rare'), refine: 5 }, cfg);
    expect(b.iron).toBeGreaterThan(a.iron);
    expect(b.gold).toBeGreaterThan(a.gold);
  });

  it('神器不會出現在一般範本池', () => {
    for (const t of itemTemplates.filter((x) => x.unique)) {
      for (let lv = 1; lv <= 60; lv++) expect(itemAvailableAt(t, lv)).toBe(false);
    }
  });

  it('材料掉落:首領機率更高,且一定有精華', () => {
    let normal = 0;
    let boss = 0;
    for (let s = 1; s <= 400; s++) {
      if (rollMaterialDrop(createRng(s), cfg, 10, false)) normal++;
      const b = rollMaterialDrop(createRng(s), cfg, 10, true);
      if (b) {
        boss++;
        expect(b.essence).toBeGreaterThanOrEqual(1);
      }
    }
    expect(boss).toBeGreaterThan(normal);
  });
});

describe('關隘資料', () => {
  it('每個關隘有 5 關、最後一關是首領,首領有技能', () => {
    for (const d of dungeons) {
      expect(d.stages).toHaveLength(5);
      const last = d.stages[d.stages.length - 1]!;
      expect(last.boss).toBe(true);
      expect(last.enemies.some((e) => e.ability)).toBe(true);
      expect(d.stages.slice(0, -1).every((s) => !s.boss)).toBe(true);
    }
  });

  it('神器掉落指向存在的神器範本', () => {
    const ids = new Set(itemTemplates.filter((t) => t.unique).map((t) => t.id));
    for (const d of dungeons) for (const id of d.reward.unique?.templateIds ?? []) expect(ids.has(id)).toBe(true);
  });

  it('關隘最低等級遞增,第一個是 10 級', () => {
    expect(dungeons[0]!.minLevel).toBe(10);
    for (let i = 1; i < dungeons.length; i++) expect(dungeons[i]!.minLevel).toBeGreaterThan(dungeons[i - 1]!.minLevel);
  });

  it('關隘敵人用同一套能力曲線,等級越高越強', () => {
    const spec = dungeons[0]!.stages[0]!.enemies[0]!;
    const lo = buildEnemyUnit(spec, 10, cfg);
    const hi = buildEnemyUnit(spec, 20, cfg);
    expect(hi.maxHp).toBeGreaterThan(lo.maxHp);
    expect(hi.maxDamage).toBeGreaterThan(lo.maxDamage);
    expect(lo.maxHp).toBeGreaterThan(0);
    expect(maxHp(10, 10, cfg)).toBeGreaterThan(0);
  });

  it('BFS 可以算出關隘城池之間的距離(順便驗證 hops 仍然可用)', () => {
    const g = new Map<string, string[]>([['a', ['b']], ['b', ['a', 'c']], ['c', ['b']]]);
    expect(hops('a', 'c', g)).toBe(2);
  });
});

describe('關隘的內容', () => {
  it('五座關隘:最低等級遞增、各五關、最後一關是首領;神器範本都存在而且等級不低於關隘', () => {
    expect(dungeons.map((d) => d.id)).toEqual(['cao_tomb', 'turban_altar', 'mang_tomb', 'hulao_pass', 'chibi_camp']);
    const byId = new Map(itemTemplates.map((t) => [t.id, t]));
    let prev = 0;
    for (const d of dungeons) {
      expect(d.minLevel, d.id).toBeGreaterThan(prev);
      prev = d.minLevel;
      expect(d.stages, d.id).toHaveLength(5);
      expect(d.stages.map((s) => !!s.boss), d.id).toEqual([false, false, false, false, true]);
      for (const s of d.stages) expect(s.enemies.length, `${d.id}:${s.name}`).toBeGreaterThanOrEqual(2);
      expect(d.power, d.id).toBeGreaterThan(0.8);
      expect(d.power, d.id).toBeLessThan(1.3);
      for (const id of d.reward.unique?.templateIds ?? []) expect(byId.get(id)?.unique, `${d.id}:${id}`).toBe(true);
    }
  });
});
