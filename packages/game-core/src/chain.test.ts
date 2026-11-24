import { describe, expect, it } from 'vitest';
import { balance } from '@sgz/data';
import { GRADES, buildEnemyUnit, chainChance, createRng, describePartyRounds, inheritChance, mentorKind, rollProspectGrade, runPartyCombat, type BalanceConfig, type PartyUnit, type SkillDef } from './index';

const cfg = balance;
const table = new Map<string, SkillDef>([['hit', { id: 'hit', name: '試招', desc: '', sp: 0, school: 'phys', target: 'enemy', pow: 100 }]]);
const unit = (name: string, schools?: PartyUnit['schools']): PartyUnit => ({
  ...buildEnemyUnit({ name, role: 'dps', hp: 1, dmg: 1, armor: 1 }, 30, cfg),
  maxSp: 10,
  skills: ['hit'],
  tactics: [{ cond: 'always', value: 0, skill: 'hit' }],
  schools,
});
const S = (id: string, chance = 1) => [{ id, chance }];
const fight = (a: PartyUnit[], seed = 7, c: BalanceConfig = cfg) => runPartyCombat({ seed, allies: a, enemies: [unit('敵一'), unit('敵二'), unit('敵三')], config: c, skillTable: table });
const chains = (r: ReturnType<typeof fight>) => r.events.filter((e) => e.chainOf);

describe('同門連鎖', () => {
  it('沒有師門的隊伍結果完全不變(不多擲亂數)', () => {
    for (const seed of [1, 7, 99]) {
      const plain = fight([unit('甲'), unit('乙'), unit('丙')], seed);
      const lone = fight([unit('甲', S('luzhi')), unit('乙'), unit('丙')], seed);
      expect(lone).toEqual(plain);
      expect(chains(plain)).toHaveLength(0);
    }
  });

  it('不同師門不會連鎖;同門才會,而且是別人接、不是自己', () => {
    expect(chains(fight([unit('甲', S('luzhi')), unit('乙', S('caoren'))]))).toHaveLength(0);
    const r = fight([unit('甲', S('luzhi')), unit('乙', S('luzhi')), unit('丙')]);
    const cs = chains(r);
    expect(cs.length).toBeGreaterThan(0);
    for (const e of cs) {
      expect(e.actor.side).toBe('a');
      expect([0, 1]).toContain(e.actor.idx);
      expect(e.chainOf).not.toEqual(e.actor);
      expect(e.chainOf!.side).toBe('a');
      expect(e.skill).toBeUndefined();
      expect(e.double).toBe(false);
    }
  });

  it('一次行動最多接一人;威力打折', () => {
    const r = fight([unit('甲', S('x')), unit('乙', S('x')), unit('丙', S('x'))]);
    const casts = r.events.filter((e) => e.skill === 'hit' && e.actor.side === 'a').length;
    expect(chains(r).length).toBeLessThanOrEqual(casts);
    const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
    let chainDmg: number[] = [];
    let skillDmg: number[] = [];
    for (let seed = 1; seed <= 30; seed++) {
      const x = fight([unit('甲', S('x')), unit('乙', S('x'))], seed);
      chainDmg = chainDmg.concat(chains(x).filter((e) => e.damage > 0 && !e.crit).map((e) => e.damage));
      skillDmg = skillDmg.concat(x.events.filter((e) => e.skill === 'hit' && e.actor.side === 'a' && e.damage > 0 && !e.crit).map((e) => e.damage));
    }
    const ratio = avg(chainDmg) / avg(skillDmg);
    expect(ratio).toBeGreaterThan(cfg.chain.power - 0.15);
    expect(ratio).toBeLessThan(cfg.chain.power + 0.15);
  });

  it('機率取兩人之中較低的;機率或威力是 0 就不會發生', () => {
    expect(chains(fight([unit('甲', S('x', 1)), unit('乙', S('x', 0))]))).toHaveLength(0);
    const off = { ...cfg, chain: { ...cfg.chain, power: 0 } };
    expect(chains(fight([unit('甲', S('x')), unit('乙', S('x'))], 7, off))).toHaveLength(0);
  });

  it('戰報寫出誰接了誰', () => {
    const r = fight([unit('甲', S('x')), unit('乙', S('x'))]);
    const lines = describePartyRounds(r, { a: ['甲', '乙'], d: ['敵一', '敵二', '敵三'] }, table).flatMap((x) => x.lines);
    expect(lines.some((l) => /^接著(甲|乙)的招式,(甲|乙)/.test(l))).toBe(true);
  });

  it('連鎖讓同等級的隊伍變強,但不會壓倒性(鏡像對戰勝率在 50–80% 之間)', () => {
    let w = 0;
    const n = 300;
    for (let seed = 1; seed <= n; seed++) {
      const a = [unit('甲', S('x', cfg.chain.closeChance)), unit('乙', S('x', cfg.chain.closeChance)), unit('丙', S('x', cfg.chain.closeChance))];
      if (fight(a, seed).winner === 'a') w++;
    }
    expect(w / n).toBeGreaterThan(0.5);
    expect(w / n).toBeLessThan(0.8);
  });
});

describe('拔擢的機率', () => {
  it('名師的種類', () => {
    expect(mentorKind(null)).toBe('self');
    expect(mentorKind('C')).toBe('low');
    expect(mentorKind('B')).toBe('low');
    expect(mentorKind('A')).toBe('high');
    expect(mentorKind('S')).toBe('high');
  });

  it('資質分布符合設定(每種名師抽 20,000 次,誤差 1.5 個百分點內)', () => {
    for (const kind of ['self', 'low', 'high'] as const) {
      const w = cfg.prospects.grades[kind];
      const sum = w.reduce((a, b) => a + b, 0);
      const rng = createRng(1234 + kind.length);
      const count: Record<string, number> = { C: 0, B: 0, A: 0, S: 0 };
      const N = 20000;
      for (let i = 0; i < N; i++) count[rollProspectGrade(rng, kind, cfg)]!++;
      GRADES.forEach((g, i) => expect(Math.abs(count[g]! / N - w[i]! / sum), `${kind} ${g}`).toBeLessThan(0.015));
    }
  });

  it('名師越好,英才以上的機率越高', () => {
    const top = (k: 'self' | 'low' | 'high') => cfg.prospects.grades[k][2]! + cfg.prospects.grades[k][3]!;
    expect(top('low')).toBeGreaterThan(top('self'));
    expect(top('high')).toBeGreaterThan(top('low'));
  });

  it('師承與連鎖的機率:知交比較高,而且不超過 1', () => {
    const I = cfg.prospects.inherit;
    expect(inheritChance(true, false, cfg)).toBe(I.teachable);
    expect(inheritChance(false, false, cfg)).toBe(I.signature);
    expect(inheritChance(true, true, cfg)).toBeCloseTo(I.teachable * I.closeMult);
    expect(inheritChance(true, true, { ...cfg, prospects: { ...cfg.prospects, inherit: { ...I, closeMult: 9 } } })).toBe(1);
    expect(chainChance(false, cfg)).toBe(cfg.chain.chance);
    expect(chainChance(true, cfg)).toBe(cfg.chain.closeChance);
    expect(cfg.chain.closeChance).toBeGreaterThan(cfg.chain.chance);
  });
});
