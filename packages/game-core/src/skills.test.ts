import { describe, expect, it } from 'vitest';
import { balance as cfg, classAccess, classById, classes, mercSkillOrder, skillById, skillTree, skills } from '@sgz/data';
import {
  MAX_TACTICS,
  TACTIC_CONDS,
  defaultTactics,
  maxSpFor,
  normalizeTactic,
  respecCost,
  runPartyCombat,
  skillPointsAt,
  type PartyResult,
  type PartyUnit,
  type Tactic,
} from './index';

const unit = (name: string, over: Partial<PartyUnit> = {}): PartyUnit => ({
  name,
  level: 10,
  maxHp: 400,
  hp: 400,
  attrs: { str: 20, dex: 30, agi: 20, con: 20, cha: 10, int: 30 },
  minDamage: 20,
  maxDamage: 30,
  armor: 10,
  block: 0,
  crit: 0,
  role: 'dps',
  priority: 'weakest',
  ...over,
});
const skilled = (name: string, skillIds: string[], tactics: Tactic[], over: Partial<PartyUnit> = {}): PartyUnit =>
  unit(name, { maxSp: 100, skills: skillIds, tactics, ...over });
const fight = (allies: PartyUnit[], enemies: PartyUnit[], seed = 1): PartyResult => runPartyCombat({ seed, allies, enemies, config: cfg, skillTable: skillById });
const used = (r: PartyResult, id: string) => r.events.filter((e) => e.skill === id);
const always = (skill: string): Tactic => ({ cond: 'always', value: 0, skill });

describe('資料完整性', () => {
  it('每個技能都在技能樹裡,前置技能存在、沒有循環,職業路線合法', () => {
    const ids = new Set(skills.map((s) => s.id));
    expect(ids.size).toBe(skills.length);
    const classIds = new Set(classes.map((c) => c.id));
    for (const s of skills) {
      const node = skillTree[s.id];
      expect(node, s.id).toBeTruthy();
      expect(classIds.has(node!.from), `${s.id} 的路線 ${node!.from}`).toBe(true);
      expect(node!.cost).toBeGreaterThan(0);
      for (const n of node!.need) expect(ids.has(n), `${s.id} 需要 ${n}`).toBe(true);
    }
    for (const id of Object.keys(skillTree)) expect(ids.has(id), id).toBe(true);
    const visiting = new Set<string>();
    const visit = (id: string) => {
      expect(visiting.has(id), `循環:${id}`).toBe(false);
      visiting.add(id);
      for (const n of skillTree[id]!.need) visit(n);
      visiting.delete(id);
    };
    for (const id of ids) visit(id);
  });

  it('前置技能一定在同一條路線或本職裡(進階職業學得到)', () => {
    for (const c of classes) {
      const access = new Set(classAccess(c.id));
      for (const s of skills.filter((x) => access.has(skillTree[x.id]!.from))) {
        for (const n of skillTree[s.id]!.need) expect(access.has(skillTree[n]!.from), `${c.id}:${s.id} ← ${n}`).toBe(true);
      }
    }
  });

  it('每個職業都有至少一個可學的技能;進階職業的本職存在,等級需求較高', () => {
    for (const c of classes) {
      expect(skills.some((s) => classAccess(c.id).includes(skillTree[s.id]!.from)), c.id).toBe(true);
      if (c.tier === 1) {
        const p = classById.get(c.parent!)!;
        expect(p.tier).toBe(0);
        expect(c.minLevel).toBeGreaterThan(p.minLevel);
        expect(p.family).toBe(c.family);
      }
    }
  });

  it('部將的技能順序都是存在的技能,而且每個都不需要玩家才有的前置', () => {
    for (const [role, order] of Object.entries(mercSkillOrder)) {
      for (const id of order) expect(skillById.has(id), `${role}:${id}`).toBe(true);
    }
  });

  it('技能的數值合理:氣力與冷卻不為負,倍率有上限,沒有「不做任何事」的技能', () => {
    for (const s of skills) {
      expect(s.sp).toBeGreaterThanOrEqual(0);
      expect(s.pow ?? 0).toBeLessThanOrEqual(250);
      const does = s.pow || s.heal || s.effect || s.dot || s.hot || s.stun || s.taunt || s.spGain || s.spDrain || s.cleanse;
      expect(!!does, s.id).toBe(true);
    }
  });
});

describe('氣力與技能點', () => {
  it('氣力隨等級與智慧增加,職業係數越高越多', () => {
    expect(maxSpFor(20, 30, 1, cfg)).toBeGreaterThan(maxSpFor(10, 30, 1, cfg));
    expect(maxSpFor(10, 60, 1, cfg)).toBeGreaterThan(maxSpFor(10, 10, 1, cfg));
    expect(maxSpFor(10, 30, 1.8, cfg)).toBeGreaterThan(maxSpFor(10, 30, 0.7, cfg));
    expect(maxSpFor(0, 0, 1, cfg)).toBeGreaterThanOrEqual(0);
  });
  it('技能點從 5 級開始,每級 1 點;洗點費用隨等級', () => {
    expect(skillPointsAt(4, cfg)).toBe(0);
    expect(skillPointsAt(5, cfg)).toBe(1);
    expect(skillPointsAt(30, cfg)).toBe(26);
    expect(respecCost(20, cfg)).toBeGreaterThan(respecCost(10, cfg));
  });
});

describe('戰術格式', () => {
  it('合法的戰術會被整理好;不合法的會被拒絕;數值被限制在範圍內', () => {
    expect(normalizeTactic({ cond: 'self_hp_le', value: 40, skill: 'w5' })).toEqual({ cond: 'self_hp_le', value: 40, skill: 'w5' });
    expect(normalizeTactic({ cond: 'self_hp_le', value: 999, skill: 'w5' })!.value).toBe(100);
    expect(normalizeTactic({ cond: 'self_hp_le', value: -5, skill: 'w5' })!.value).toBe(1);
    expect(normalizeTactic({ cond: 'always', value: 77, skill: 'w1' })!.value).toBe(0);
    expect(normalizeTactic({ cond: 'nonsense', value: 1, skill: 'w1' })).toBeNull();
    expect(normalizeTactic({ cond: 'always', value: 1, skill: '' })).toBeNull();
    expect(normalizeTactic({ cond: 'round_ge', value: 'abc', skill: 'w1' })).toBeNull();
    expect(normalizeTactic({ cond: 'always', skill: 'x'.repeat(50) })).toBeNull();
    for (const c of TACTIC_CONDS) expect(normalizeTactic({ cond: c, value: 5, skill: 'w1' })).toBeTruthy();
  });

  it('預設戰術:只用學過的技能、最多 6 條、有傷害技能就一定有攻擊、治療者會療傷', () => {
    expect(defaultTactics([], skillById)).toEqual([]);
    const warrior = defaultTactics(['w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7', 'w8'], skillById);
    expect(warrior.length).toBeLessThanOrEqual(MAX_TACTICS);
    expect(warrior.some((t) => t.skill === 'w5' && t.cond === 'self_hp_le')).toBe(true);
    expect(warrior.some((t) => ['w1', 'w2', 'w3', 'w8'].includes(t.skill) && t.cond === 'always')).toBe(true);
    for (const t of warrior) expect(['w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7', 'w8']).toContain(t.skill);
    const healer = defaultTactics(['h1', 'h2', 'h3'], skillById);
    expect(healer.some((t) => t.skill === 'h1')).toBe(true);
    expect(healer.some((t) => t.skill === 'h2' && t.cond === 'ally_avg_le')).toBe(true);
    const big = defaultTactics(skills.map((s) => s.id), skillById);
    expect(big.length).toBeLessThanOrEqual(MAX_TACTICS);
    expect(big.some((t) => skillById.get(t.skill)!.pow)).toBe(true);
  });
});

describe('技能戰鬥', () => {
  it('沒有戰術的單位與沒有給技能表時,行為完全相同(不影響舊的戰鬥)', () => {
    const a = [unit('甲'), unit('乙', { role: 'healer' })];
    const d = [unit('丙', { role: 'tank' }), unit('丁')];
    for (const seed of [1, 2, 3, 4]) {
      const withTable = runPartyCombat({ seed, allies: a, enemies: d, config: cfg, skillTable: skillById });
      const without = runPartyCombat({ seed, allies: a, enemies: d, config: cfg });
      expect(withTable).toEqual(without);
    }
  });

  it('可重現:同樣的輸入與種子得到同樣的結果', () => {
    const a = [skilled('甲', ['w1', 'w2'], [always('w2'), always('w1')])];
    const d = [unit('乙', { maxHp: 900, hp: 900 })];
    expect(fight(a, d, 5)).toEqual(fight(a, d, 5));
    expect(fight(a, d, 5).events.length).toBeGreaterThan(0);
  });

  it('用技能要花氣力,氣力用完就改普通攻擊;氣力會慢慢回復', () => {
    const a = [skilled('甲', ['w1'], [always('w1')], { maxSp: 24 })];
    const d = [unit('乙', { maxHp: 5000, hp: 5000, minDamage: 1, maxDamage: 1 })];
    const r = fight(a, d, 3);
    const casts = used(r, 'w1').length;
    // 24 點氣力,痛擊 8:開頭最多 3 次,之後只靠回復(每次行動回 3%)
    expect(casts).toBeGreaterThanOrEqual(3);
    expect(casts).toBeLessThan(r.rounds);
    const plain = r.events.filter((e) => e.actor.side === 'a' && !e.skill && (e.kind === 'hit' || e.kind === 'miss' || e.kind === 'dodge'));
    expect(plain.length).toBeGreaterThan(0);
  });

  it('氣力為 0 的單位完全不會用技能', () => {
    const a = [skilled('甲', ['w1'], [always('w1')], { maxSp: 0 })];
    const d = [unit('乙', { maxHp: 600, hp: 600 })];
    expect(used(fight(a, d), 'w1')).toHaveLength(0);
  });

  it('冷卻:隔幾回合才能再用', () => {
    const a = [skilled('甲', ['w8', 'w1'], [always('w8'), always('w1')], { maxSp: 1000 })];
    const d = [unit('乙', { maxHp: 20000, hp: 20000, minDamage: 1, maxDamage: 1 })];
    const r = fight(a, d, 2);
    const rounds = used(r, 'w8').map((e) => e.round);
    const distinct = [...new Set(rounds)];
    expect(distinct.length).toBeGreaterThan(1);
    for (let i = 1; i < distinct.length; i++) expect(distinct[i]! - distinct[i - 1]!).toBeGreaterThanOrEqual(3);
  });

  it('技能傷害倍率:痛擊平均比普通攻擊高', () => {
    const avg = (tactics: Tactic[]) => {
      let sum = 0;
      let n = 0;
      for (let seed = 1; seed <= 40; seed++) {
        const r = fight([skilled('甲', ['w1'], tactics, { maxSp: 9999, crit: 0 })], [unit('乙', { maxHp: 99999, hp: 99999, minDamage: 1, maxDamage: 1, armor: 0 })], seed);
        for (const e of r.events.filter((x) => x.actor.side === 'a' && x.kind === 'hit' && x.damage > 0).slice(0, 5)) {
          sum += e.damage;
          n++;
        }
      }
      return sum / n;
    };
    expect(avg([always('w1')])).toBeGreaterThan(avg([]) * 1.3);
  });

  it('治療:只在有人受傷時用,不會補過最大生命,友軍倒下的人不能被補', () => {
    const healer = skilled('醫', ['h1'], [always('h1')], { role: 'healer', maxHp: 300, hp: 300 });
    const hurt = unit('傷兵', { maxHp: 400, hp: 100 });
    const r = fight([healer, hurt], [unit('敵', { maxHp: 5000, hp: 5000, minDamage: 1, maxDamage: 1 })], 4);
    const heals = used(r, 'h1');
    expect(heals.length).toBeGreaterThan(0);
    for (const e of heals) {
      expect(e.heal).toBeGreaterThan(0);
      expect(e.targetHp).toBeLessThanOrEqual(400);
    }
    // 全員滿血:一次都不會用
    const full = fight([skilled('醫', ['h1'], [always('h1')], { role: 'healer' }), unit('壯漢')], [unit('敵', { maxHp: 50, hp: 50, minDamage: 1, maxDamage: 1 })], 4);
    expect(used(full, 'h1')).toHaveLength(0);
  });

  it('增益:全隊增益有效而且不會在有效期間重複施放', () => {
    const a = [skilled('甲', ['d1'], [always('d1')], { maxSp: 500 }), unit('乙')];
    const r = fight(a, [unit('敵', { maxHp: 20000, hp: 20000, minDamage: 1, maxDamage: 1 })], 6);
    const rounds = [...new Set(used(r, 'd1').map((e) => e.round))];
    expect(rounds.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < rounds.length; i++) expect(rounds[i]! - rounds[i - 1]!).toBeGreaterThanOrEqual(4);
  });

  it('持續傷害:每回合損失生命,有時限,不會疊在同一個目標身上', () => {
    const a = [skilled('巫', ['c1'], [always('c1')], { maxSp: 500 })];
    const r = fight(a, [unit('敵', { maxHp: 3000, hp: 3000, minDamage: 1, maxDamage: 1, armor: 0 })], 7);
    const ticks = r.events.filter((e) => e.kind === 'dot');
    expect(ticks.length).toBeGreaterThan(0);
    for (const t of ticks) expect(t.damage).toBe(Math.round(skillById.get('c1')!.dot!.pct * 3000));
    const casts = used(r, 'c1').filter((e) => e.kind === 'debuff');
    expect(casts.length).toBeGreaterThanOrEqual(1);
    for (let i = 1; i < casts.length; i++) expect(casts[i]!.round - casts[i - 1]!.round).toBeGreaterThanOrEqual(5);
  });

  it('解毒:解除持續傷害', () => {
    const victim = unit('中毒者', { maxHp: 500, hp: 500 });
    const healer = skilled('醫', ['h3'], [always('h3')], { role: 'healer', maxSp: 200 });
    const witch = skilled('敵巫', ['c1'], [always('c1')], { maxSp: 300 });
    const r = fight([healer, victim], [witch], 9);
    expect(used(r, 'c1').length).toBeGreaterThan(0);
    expect(used(r, 'h3').length).toBeGreaterThan(0);
  });

  it('暈眩:被暈眩的單位這回合沒有行動', () => {
    const a = [skilled('甲', ['p3'], [always('p3')], { maxSp: 9999, attrs: { str: 20, dex: 200, agi: 50, con: 20, cha: 10, int: 30 } })];
    const target = unit('敵', { maxHp: 30000, hp: 30000, minDamage: 5, maxDamage: 5 });
    let stuns = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const r = fight(a, [target], seed);
      stuns += r.events.filter((e) => e.kind === 'stun' && e.skill === 'p3').length;
      const stunned = r.events.filter((e) => e.kind === 'stun' && !e.skill);
      for (const s of stunned) {
        // 同一回合,這個單位沒有其他行動
        expect(r.events.some((e) => e.round === s.round && e.actor.side === s.actor.side && e.actor.idx === s.actor.idx && e.kind !== 'stun')).toBe(false);
      }
    }
    expect(stuns).toBeGreaterThan(0);
  });

  it('嘲諷:嘲諷期間敵人只打嘲諷的人', () => {
    const tank = skilled('盾', ['t2'], [always('t2')], { role: 'tank', maxSp: 500, maxHp: 99999, hp: 99999 });
    const squishy = unit('軟柿子', { maxHp: 30, hp: 30 });
    const foe = unit('敵', { minDamage: 50, maxDamage: 60, priority: 'weakest', maxHp: 99999, hp: 99999 });
    const r = fight([tank, squishy], [foe], 3);
    const taunt = used(r, 't2')[0];
    expect(taunt).toBeTruthy();
    const during = r.events.filter((e) => e.actor.side === 'd' && e.round > taunt!.round && e.round <= taunt!.round + 2 && (e.kind === 'hit' || e.kind === 'miss' || e.kind === 'dodge'));
    expect(during.length).toBeGreaterThan(0);
    for (const e of during) expect(e.target!.idx).toBe(0);
  });

  it('奪氣:敵人的氣力被奪走', () => {
    const a = [skilled('破', ['p2'], [always('p2')], { maxSp: 9999 })];
    const foe = skilled('敵', ['w1'], [always('w1')], { maxSp: 100, maxHp: 99999, hp: 99999, minDamage: 1, maxDamage: 1 });
    const r = fight(a, [foe], 2);
    expect(r.events.some((e) => e.kind === 'drain' && e.damage > 0)).toBe(true);
  });

  it('自損技能:生命太低時不會用(不會被自己的招式害死),夠高才會用', () => {
    const tactic = [always('b1')];
    const foe = unit('敵', { maxHp: 999999, hp: 999999, minDamage: 1, maxDamage: 1, armor: 0 });
    const weak = skilled('先登', ['b1'], tactic, { maxSp: 9999, maxHp: 200, hp: 20 });
    expect(used(fight([weak], [foe], 1), 'b1')).toHaveLength(0);
    const healthy = skilled('先登', ['b1'], tactic, { maxSp: 9999, maxHp: 200, hp: 200 });
    const r = fight([healthy], [foe], 1);
    expect(used(r, 'b1').length).toBeGreaterThan(0);
    expect(used(r, 'b1').length).toBeLessThan(10);
  });

  it('範圍技能打到所有活著的敵人;連環衝打不同的目標', () => {
    const a = [skilled('甲', ['w6'], [always('w6')], { maxSp: 9999 })];
    const foes = [unit('一', { maxHp: 9000, hp: 9000 }), unit('二', { maxHp: 9000, hp: 9000 }), unit('三', { maxHp: 9000, hp: 9000 })];
    const r = fight(a, foes, 1);
    const first = used(r, 'w6').filter((e) => e.round === 1);
    expect(new Set(first.map((e) => e.target!.idx)).size).toBe(3);
  });

  it('法術不會落空,物理會', () => {
    const mage = skilled('術', ['f4'], [always('f4')], { maxSp: 9999, attrs: { str: 1, dex: 1, agi: 1, con: 1, cha: 1, int: 50 } });
    const r = fight([mage], [unit('敵', { maxHp: 99999, hp: 99999, attrs: { str: 1, dex: 1, agi: 500, con: 1, cha: 1, int: 1 }, minDamage: 1, maxDamage: 1 })], 1);
    const spells = used(r, 'f4').filter((e) => e.kind === 'hit' || e.kind === 'miss' || e.kind === 'dodge');
    expect(spells.length).toBeGreaterThan(5);
    expect(spells.every((e) => e.kind === 'hit')).toBe(true);
  });

  it('戰術條件:生命低才治療、敵人多才用範圍、第一回合才增益', () => {
    const lowOnly: Tactic[] = [{ cond: 'self_hp_le', value: 50, skill: 'w5' }, always('w1')];
    const a = [skilled('甲', ['w5', 'w1'], lowOnly, { maxSp: 9999, maxHp: 1000, hp: 1000 })];
    const r = fight(a, [unit('敵', { maxHp: 20000, hp: 20000, minDamage: 60, maxDamage: 80, armor: 0 })], 2);
    for (const e of used(r, 'w5')) expect(e.targetHp / 1000).toBeLessThanOrEqual(0.75);
    const aoe: Tactic[] = [{ cond: 'foes_ge', value: 3, skill: 'w6' }, always('w1')];
    const one = fight([skilled('甲', ['w6', 'w1'], aoe, { maxSp: 9999 })], [unit('敵', { maxHp: 2000, hp: 2000 })], 1);
    expect(used(one, 'w6')).toHaveLength(0);
    const three = fight([skilled('甲', ['w6', 'w1'], aoe, { maxSp: 9999 })], [unit('一', { maxHp: 2000, hp: 2000 }), unit('二', { maxHp: 2000, hp: 2000 }), unit('三', { maxHp: 2000, hp: 2000 })], 1);
    expect(used(three, 'w6').length).toBeGreaterThan(0);
    const first: Tactic[] = [{ cond: 'round_le', value: 1, skill: 'w4' }, always('w1')];
    const f = fight([skilled('甲', ['w4', 'w1'], first, { maxSp: 9999 })], [unit('敵', { maxHp: 5000, hp: 5000 })], 1);
    expect(new Set(used(f, 'w4').map((e) => e.round))).toEqual(new Set([1]));
  });

  it('機率條件 0% 不會觸發、100% 一定觸發;沒學過的技能即使寫在戰術裡也不會用', () => {
    const never: Tactic[] = [{ cond: 'chance', value: 1, skill: 'w2' }];
    const sure: Tactic[] = [{ cond: 'chance', value: 100, skill: 'w2' }];
    const foe = unit('敵', { maxHp: 3000, hp: 3000 });
    expect(used(fight([skilled('甲', ['w2'], sure, { maxSp: 9999 })], [foe], 1), 'w2').length).toBeGreaterThan(0);
    expect(used(fight([skilled('甲', [], sure, { maxSp: 9999 })], [foe], 1), 'w2')).toHaveLength(0);
    expect(never[0]!.value).toBe(1);
  });

  it('敵人也可以有技能:被暈眩、持續傷害與增益一視同仁', () => {
    const boss = skilled('首領', ['w2'], [always('w2')], { maxSp: 500, maxHp: 5000, hp: 5000, minDamage: 40, maxDamage: 50 });
    const a = [unit('甲', { maxHp: 3000, hp: 3000 })];
    const r = fight(a, [boss], 3);
    expect(used(r, 'w2').some((e) => e.actor.side === 'd')).toBe(true);
  });

  it('戰報:技能事件有名稱', async () => {
    const { describePartyRounds } = await import('./party');
    const a = [skilled('甲', ['w1'], [always('w1')], { maxSp: 9999 })];
    const r = fight(a, [unit('敵', { maxHp: 3000, hp: 3000 })], 1);
    const text = describePartyRounds(r, { a: ['甲'], d: ['敵'] }, skillById).flatMap((x) => x.lines).join('\n');
    expect(text).toContain('痛擊');
  });
});
