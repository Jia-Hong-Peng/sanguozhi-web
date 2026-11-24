import { describe, expect, it } from 'vitest';
import { balance, classes, figures, figureTrait, traitById, traits } from '@sgz/data';
import { TRAIT_TAG_TEXT, applyTraits, buildEnemyUnit, describeFx, describePartyRounds, mergeFx, runPartyCombat, traitSlotsAt, type PartyUnit, type SkillDef, type TraitFx, type TraitTag } from './index';

const cfg = balance;
const unit = (name: string, role: PartyUnit['role'] = 'dps'): PartyUnit => buildEnemyUnit({ name, role, hp: 1, dmg: 1, armor: 1 }, 30, cfg);
const team = (fx?: TraitFx) => ['甲', '乙', '丙'].map((n, i) => (fx ? applyTraits(unit(n, i === 0 ? 'tank' : 'dps'), fx) : unit(n, i === 0 ? 'tank' : 'dps')));
const fight = (a: PartyUnit[], d: PartyUnit[], seed: number) => runPartyCombat({ seed, allies: a, enemies: d, config: cfg });
const winRate = (fx: TraitFx, n = 300) => {
  let w = 0;
  for (let s = 1; s <= n; s++) if (fight(team(fx), team(), s).winner === 'a') w++;
  return w / n;
};

describe('招牌特技:純函式', () => {
  it('沒有效果時單位原封不動,戰鬥結果也完全相同', () => {
    const u = unit('甲');
    expect(applyTraits(u, {})).toBe(u);
    for (const seed of [1, 7, 99]) {
      expect(fight(team(), team(), seed)).toEqual(fight(team({}), team({}), seed));
    }
  });

  it('合併:一般效果相加、光環取最高、減傷相乘', () => {
    const fx = mergeFx([{ dmg: 0.05, allyDmg: 0.04, taken: 0.1 }, { dmg: 0.1, allyDmg: 0.08, taken: 0.1, stunImmune: true }]);
    expect(fx.dmg).toBeCloseTo(0.15);
    expect(fx.allyDmg).toBe(0.08);
    expect(fx.taken).toBeCloseTo(0.19);
    expect(fx.stunImmune).toBe(true);
  });

  it('常駐數值直接改在單位上', () => {
    const u = { ...unit('甲'), maxSp: 100 };
    const v = applyTraits(u, { dmg: 0.1, armor: 0.2, agi: 0.5, sp: 0.2 });
    expect(v.minDamage).toBe(Math.max(1, Math.round(u.minDamage * 1.1)));
    expect(v.armor).toBe(Math.round(u.armor * 1.2));
    expect(v.attrs.agi).toBe(Math.round(u.attrs.agi * 1.5));
    expect(v.maxSp).toBe(120);
    expect(v.maxHp).toBe(u.maxHp);
  });

  it('特技槽依等級開放', () => {
    const [a, b] = cfg.traits.slotLevels;
    expect(traitSlotsAt(a! - 1, cfg)).toBe(0);
    expect(traitSlotsAt(a!, cfg)).toBe(1);
    expect(traitSlotsAt(b!, cfg)).toBe(2);
  });

  it('說明文字由數值產生', () => {
    expect(describeFx({ dmg: 0.05 }, cfg)).toBe('傷害 +5%');
    expect(describeFx({ openDmg: 0.1 }, cfg)).toContain(`前 ${cfg.traits.openRounds} 回合`);
    for (const t of traits) expect(describeFx(t.fx, cfg).length).toBeGreaterThan(0);
  });
});

describe('招牌特技:戰鬥中的效果', () => {
  it('每一種效果都讓鏡像對戰的勝率高於五成', () => {
    const cases: TraitFx[] = [{ dmg: 0.15 }, { armor: 0.5 }, { taken: 0.15 }, { openDmg: 0.4 }, { lowHpDmg: 0.6 }, { execute: 0.6 }, { regen: 0.05 }, { allyDmg: 0.15 }, { allyArmor: 0.5 }];
    for (const fx of cases) expect(winRate(fx), JSON.stringify(fx)).toBeGreaterThan(0.55);
  });

  it('受傷減免:每一下打在身上的平均傷害比較少', () => {
    const perHit = (fx?: TraitFx) => {
      let sum = 0;
      let n = 0;
      for (let s = 1; s <= 40; s++) {
        for (const e of fight(team(fx), team(), s).events) {
          if (e.actor.side === 'd' && e.target?.side === 'a' && e.damage > 0) {
            sum += e.damage;
            n++;
          }
        }
      }
      return sum / n;
    };
    expect(perHit({ taken: 0.3 })).toBeLessThan(perHit() * 0.8);
  });

  it('全隊光環只取最高的一個,不會因為多人帶而疊加', () => {
    const one = [applyTraits(unit('甲', 'tank'), { allyDmg: 0.2 }), unit('乙'), unit('丙')];
    const all = team({ allyDmg: 0.2 });
    for (const seed of [3, 11, 42]) expect(fight(all, team(), seed).events).toEqual(fight(one, team(), seed).events);
  });

  it('回復:每次輪到自己時補血,不會超過上限', () => {
    const r = fight(team({ regen: 0.05 }), team(), 5);
    const heals = r.events.filter((e) => e.kind === 'heal' && e.actor.side === 'a');
    expect(heals.length).toBeGreaterThan(0);
    const max = unit('甲').maxHp;
    for (const e of heals) expect(e.targetHp).toBeLessThanOrEqual(max);
  });

  it('不會被震懾', () => {
    const table = new Map([['stun', { id: 'stun', name: '震', desc: '', sp: 0, school: 'phys' as const, target: 'enemy' as const, pow: 50, stun: { chance: 1, rounds: 2 } }]]);
    const caster = (): PartyUnit => ({ ...unit('敵'), maxSp: 10, skills: ['stun'], tactics: [{ cond: 'always', value: 0, skill: 'stun' }] });
    const run = (fx?: TraitFx) => runPartyCombat({ seed: 9, allies: [fx ? applyTraits(unit('甲'), fx) : unit('甲')], enemies: [caster()], config: cfg, skillTable: table });
    expect(run().events.some((e) => e.kind === 'stun' && e.target?.side === 'a')).toBe(true);
    expect(run({ stunImmune: true }).events.some((e) => e.kind === 'stun')).toBe(false);
  });
});

describe('招牌特技:資料', () => {
  it('每位歷史人物都有一個存在的招牌特技;奇才是獨門,其餘可傳授', () => {
    for (const f of figures) {
      const t = traitById.get(figureTrait[f.id] ?? '');
      expect(t, f.name).toBeTruthy();
      expect(t!.teachable, f.name).toBe(f.grade !== 'S');
    }
    expect(Object.keys(figureTrait).length).toBe(figures.length);
  });

  it('可傳授的都有條件、獨門的沒有;代號與名稱不重複;每個特技都有人教', () => {
    expect(new Set(traits.map((t) => t.id)).size).toBe(traits.length);
    expect(new Set(traits.map((t) => t.name)).size).toBe(traits.length);
    const used = new Set(Object.values(figureTrait));
    for (const t of traits) {
      expect(!!t.need, t.name).toBe(t.teachable);
      expect(used.has(t.id), t.name).toBe(true);
      if (t.need) expect(t.need.count).toBeGreaterThan(0);
    }
  });
});

describe('戰報寫出特技發動', () => {
  const names = { a: ['甲', '乙', '丙'], d: ['敵一', '敵二', '敵三'] };
  const lines = (r: ReturnType<typeof fight>) => describePartyRounds(r, names).flatMap((x) => x.lines);
  const tagged = (r: ReturnType<typeof fight>, tag: TraitTag) => r.events.filter((e) => e.traits?.includes(tag));

  it('沒有特技的隊伍,事件上沒有 traits 欄位,戰報也沒有特技字樣', () => {
    const r = fight(team(), team(), 7);
    expect(r.events.every((e) => e.traits === undefined)).toBe(true);
    expect(lines(r).some((l) => l.includes('特技'))).toBe(false);
  });

  it('開戰加傷只標在前幾回合、由帶特技的一方出手時', () => {
    const r = fight(team({ openDmg: 0.1 }), team(), 7);
    const es = tagged(r, 'open');
    expect(es.length).toBeGreaterThan(0);
    for (const e of es) {
      expect(e.actor.side).toBe('a');
      expect(e.round).toBeLessThanOrEqual(cfg.traits.openRounds);
    }
    expect(lines(r).some((l) => l.includes(`甲的特技:${TRAIT_TAG_TEXT.open}`) || l.includes(`乙的特技:${TRAIT_TAG_TEXT.open}`) || l.includes(`丙的特技:${TRAIT_TAG_TEXT.open}`))).toBe(true);
  });

  it('減傷標在挨打的一方;追擊、背水、調息各自會出現', () => {
    let guard = 0;
    let exec = 0;
    let low = 0;
    let regen = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const g = fight(team(), team({ taken: 0.05 }), seed);
      for (const e of tagged(g, 'guard')) {
        expect(e.target!.side).toBe('d');
        expect(e.damage).toBeGreaterThan(0);
        guard++;
      }
      exec += tagged(fight(team({ execute: 0.2 }), team(), seed), 'execute').length;
      low += tagged(fight(team({ lowHpDmg: 0.25 }), team(), seed), 'low').length;
      const rg = fight(team({ regen: 0.025 }), team(), seed);
      regen += tagged(rg, 'regen').length;
      for (const e of tagged(rg, 'regen')) expect(e.heal).toBeGreaterThan(0);
    }
    expect(guard).toBeGreaterThan(0);
    expect(exec).toBeGreaterThan(0);
    expect(low).toBeGreaterThan(0);
    expect(regen).toBeGreaterThan(0);
    const any = fight(team({ regen: 0.025 }), team(), 3);
    if (tagged(any, 'regen').length > 0) expect(lines(any).some((l) => l.includes('調勻氣息'))).toBe(true);
  });

  it('不受震懾:該被震懾時改寫一行「不為所動」,而且真的沒有被震懾', () => {
    const table = new Map<string, SkillDef>([['daze', { id: 'daze', name: '試震', desc: '', sp: 0, school: 'phys', target: 'enemy', pow: 50, stun: { chance: 1, rounds: 1 } }]]);
    const caster = (n: string): PartyUnit => ({ ...unit(n), maxSp: 10, skills: ['daze'], tactics: [{ cond: 'always', value: 0, skill: 'daze' }] });
    const r = runPartyCombat({ seed: 5, allies: team({ stunImmune: true }), enemies: ['敵一', '敵二', '敵三'].map(caster), config: cfg, skillTable: table });
    expect(tagged(r, 'immune').length).toBeGreaterThan(0);
    expect(r.events.some((e) => e.kind === 'stun' && (e.target?.side === 'a' || (e.target === null && e.actor.side === 'a')))).toBe(false);
    expect(describePartyRounds(r, names, table).flatMap((x) => x.lines).some((l) => l.includes('不為所動'))).toBe(true);
  });
});

describe('職業被動的減傷和特技合併', () => {
  it('單位本來就有效果時,套特技是合併而不是蓋掉;減傷相乘', () => {
    const base: PartyUnit = { ...unit('甲'), fx: { taken: 0.2 } };
    const u = applyTraits(base, { taken: 0.05, openDmg: 0.1 });
    expect(u.fx!.openDmg).toBe(0.1);
    expect(u.fx!.taken).toBeCloseTo(1 - 0.8 * 0.95);
    // 沒有特技時原封不動,被動的減傷還在
    expect(applyTraits(base, {})).toBe(base);
  });

  it('虎衛有減傷被動,其他職業沒有', () => {
    for (const c of classes) expect(!!c.passive.taken, c.id).toBe(c.id === 'wu_hu');
  });
});
