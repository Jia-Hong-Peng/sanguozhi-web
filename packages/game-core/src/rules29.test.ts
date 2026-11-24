import { describe, expect, it } from 'vitest';
import { balance } from '@sgz/data';
import { buildEnemyUnit, runPartyCombat, type BalanceConfig, type PartyUnit, type SkillDef } from './index';

const withParty = (over: Partial<BalanceConfig['party']>): BalanceConfig => ({ ...balance, party: { ...balance.party, ...over } });
const unit = (name: string, agi?: number): PartyUnit => {
  const u = buildEnemyUnit({ name, role: 'dps', hp: 1, dmg: 1, armor: 1 }, 30, balance);
  return agi === undefined ? u : { ...u, attrs: { ...u.attrs, agi } };
};

describe('先攻的隨機量', () => {
  const base = unit('甲').attrs.agi;
  // 我方敏捷比對方高一成:誰先出手,看第一個事件是哪一邊
  const firstSide = (cfg: BalanceConfig, seed: number) => runPartyCombat({ seed, allies: [unit('甲', base * 1.1)], enemies: [unit('乙', base)], config: cfg }).events[0]!.actor.side;
  const share = (cfg: BalanceConfig) => {
    let a = 0;
    for (let seed = 1; seed <= 300; seed++) if (firstSide(cfg, seed) === 'a') a++;
    return a / 300;
  };

  it('隨機量是 0 時,敏捷高的一定先動', () => {
    expect(share(withParty({ initiativeJitter: 0 }))).toBe(1);
  });

  it('有隨機量時,敏捷高的比較常先動,但不是每次', () => {
    const s = share(withParty({ initiativeJitter: 0.2 }));
    expect(s).toBeGreaterThan(0.55);
    expect(s).toBeLessThan(0.95);
  });

  it('敏捷差距遠大於隨機量時,仍然一定先動', () => {
    const cfg = withParty({ initiativeJitter: 0.2 });
    for (let seed = 1; seed <= 100; seed++) {
      expect(runPartyCombat({ seed, allies: [unit('甲', base * 2)], enemies: [unit('乙', base)], config: cfg }).events[0]!.actor.side).toBe('a');
    }
  });

  it('設定的值:目前是 ±20%', () => {
    expect(balance.party.initiativeJitter).toBe(0.2);
  });
});

describe('同一種屬性的增益只取最強的一個', () => {
  const table = new Map<string, SkillDef>([
    ['self', { id: 'self', name: '自強', desc: '', sp: 0, school: 'phys', target: 'self', effect: { stat: 'dmg', pct: 0.2, rounds: 9 } }],
    ['team', { id: 'team', name: '全隊強', desc: '', sp: 0, school: 'magic', target: 'allies', effect: { stat: 'dmg', pct: 0.5, rounds: 9 } }],
  ]);
  const hitter = (): PartyUnit => ({ ...unit('甲'), maxSp: 10, skills: ['self'], tactics: [{ cond: 'always', value: 0, skill: 'self' }] });
  const buffer = (): PartyUnit => ({ ...unit('乙'), maxSp: 10, skills: ['team'], tactics: [{ cond: 'always', value: 0, skill: 'team' }] });
  // 甲先給自己 +20%,乙再給全隊 +50%;量甲之後每一下的平均傷害
  const avgHit = (cfg: BalanceConfig) => {
    let sum = 0;
    let n = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const r = runPartyCombat({ seed, allies: [hitter(), buffer()], enemies: [{ ...unit('靶'), maxHp: 999999, hp: 999999 }], config: cfg, skillTable: table });
      for (const e of r.events) {
        if (e.actor.side === 'a' && e.actor.idx === 0 && e.kind === 'hit' && e.round >= 4 && !e.crit && !e.blocked) {
          sum += e.damage;
          n++;
        }
      }
    }
    return sum / n;
  };

  it('不疊加時,傷害明顯比舊規則(相乘)低', () => {
    const now = avgHit(withParty({ stackBuffs: false, initiativeJitter: 0 }));
    const old = avgHit(withParty({ stackBuffs: true, initiativeJitter: 0 }));
    expect(old / now).toBeGreaterThan(1.05);
    expect(old / now).toBeLessThan(1.28);
  });

  it('設定的值:目前不疊加', () => {
    expect(balance.party.stackBuffs).toBe(false);
  });
});
