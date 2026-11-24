import type { BalanceConfig } from './config';
import { critChance, doubleChance, armorReduction, resolveAttack } from './combat';
import { buildEnemyCombatant } from './enemies';
import { createRng, type Rng } from './rng';
import type { BuffStat, SkillDef, SkillTable, Tactic } from './skills';
import type { TraitFx } from './traits';
import type { Combatant, Role, TargetPriority } from './types';

/** 隊伍戰鬥的單位。hp 是目前生命(可以從上一場帶過來)。 */
export interface PartyUnit extends Combatant {
  hp: number;
  role: Role;
  priority: TargetPriority;
  /** 首領技能 */
  ability?: 'cleave' | 'enrage';
  /** 兵法:有 tactics 的單位用技能與戰術行動;沒有的維持原本依職位的行為 */
  maxSp?: number;
  skills?: readonly string[];
  tactics?: readonly Tactic[];
  /** 招牌特技合併後的效果。沒有的單位行為完全不變 */
  fx?: TraitFx;
  /** 帶的特技名稱(只給戰報顯示用,不影響戰鬥) */
  traitNames?: readonly string[];
  /** 師門:出自哪幾位名師(人物 id),以及和這個師門的同門連鎖的機率。沒有的單位不會連鎖 */
  schools?: ReadonlyArray<{ id: string; chance: number }>;
}

export interface UnitRef {
  side: 'a' | 'd';
  idx: number;
}

export interface PartyEvent {
  round: number;
  actor: UnitRef;
  target: UnitRef | null;
  kind: 'hit' | 'miss' | 'dodge' | 'heal' | 'buff' | 'cleave' | 'debuff' | 'dot' | 'stun' | 'drain';
  damage: number;
  heal: number;
  blocked: boolean;
  crit: boolean;
  double: boolean;
  /** 事件發生後,目標(治療則是被治療者)的生命 */
  targetHp: number;
  /** 這個事件是用哪個技能造成的 */
  skill?: string;
  /** 連鎖:這一下是接在哪位同門的招式後面 */
  chainOf?: UnitRef;
  /** 這個事件裡發動的特技效果(只有帶特技的單位才會有) */
  traits?: TraitTag[];
}

/** 特技效果的種類:開戰加傷、殘血加傷、追擊殘敵(以上是出手的人)、減傷(挨打的人)、每回合回復、不受震懾 */
export type TraitTag = 'open' | 'low' | 'execute' | 'guard' | 'regen' | 'immune';

export interface PartyResult {
  winner: 'a' | 'd';
  rounds: number;
  timedOut: boolean;
  events: PartyEvent[];
  finalHp: { a: number[]; d: number[] };
}

export interface PartyInput {
  seed: number;
  allies: readonly PartyUnit[];
  enemies: readonly PartyUnit[];
  config: BalanceConfig;
  /** 技能表。單位有技能時才需要 */
  skillTable?: SkillTable;
}

interface Timed {
  pct: number;
  until: number;
}
interface Status {
  buffs: Record<BuffStat, Timed[]>;
  debuffs: Record<BuffStat, Timed[]>;
  dots: Timed[];
  hots: Timed[];
  stunUntil: number;
  /** 這一回合已經被技能治療過(同一回合再被治療會打折) */
  healedRound: number;
  tauntUntil: number;
}

interface Live extends PartyUnit {
  ref: UnitRef;
  sp: number;
  cds: Record<string, number>;
  st: Status;
}

const alive = (u: Live) => u.hp > 0;
const newStatus = (): Status => ({
  buffs: { dmg: [], armor: [], agi: [] },
  debuffs: { dmg: [], armor: [], agi: [] },
  dots: [],
  hots: [],
  stunUntil: 0,
  healedRound: 0,
  tauntUntil: 0,
});

/**
 * 隊伍自動戰鬥。純函式:相同的輸入與種子永遠得到相同的結果。
 * 單挑是它的特例(各一個單位)。沒有技能的單位行為與階段 3 完全相同。
 */
export function runPartyCombat(input: PartyInput): PartyResult {
  const cfg = input.config;
  const P = cfg.party;
  const table: SkillTable = input.skillTable ?? new Map();
  const rng = createRng(input.seed);
  const side = (units: readonly PartyUnit[], s: 'a' | 'd'): Live[] =>
    units.map((u, idx) => ({
      ...u,
      hp: Math.min(u.maxHp, Math.max(0, Math.floor(u.hp))),
      ref: { side: s, idx },
      sp: u.maxSp ?? 0,
      cds: {},
      st: newStatus(),
    }));
  const A = side(input.allies, 'a');
  const D = side(input.enemies, 'd');
  const all = [...A, ...D];
  // 招牌特技的全隊光環:同一隊只取最高的一個,開戰時定下來(帶特技的人倒下也不消失)
  const T = cfg.traits;
  const aura = { a: { dmg: 0, armor: 0 }, d: { dmg: 0, armor: 0 } };
  for (const u of all) {
    if (!u.fx) continue;
    aura[u.ref.side].dmg = Math.max(aura[u.ref.side].dmg, u.fx.allyDmg ?? 0);
    aura[u.ref.side].armor = Math.max(aura[u.ref.side].armor, u.fx.allyArmor ?? 0);
  }
  for (const u of all) if (aura[u.ref.side].armor > 0) u.armor = Math.round(u.armor * (1 + aura[u.ref.side].armor));
  /** 對低生命敵人的加成(沒有特技就是 1) */
  const vs = (att: Live, def: Live) => (att.fx?.execute && def.hp / def.maxHp < T.executeBelow ? 1 + att.fx.execute : 1);
  /** 套用受傷減免後的傷害 */
  /** 這一下有哪些特技效果在作用(出手前算,因為殘血與追擊看的是出手當下的生命)。沒有就回傳 undefined,不在事件上留欄位 */
  const tagsOf = (att: Live, def: Live, round: number): TraitTag[] | undefined => {
    const out: TraitTag[] = [];
    if (att.fx?.openDmg && round <= T.openRounds) out.push('open');
    if (att.fx?.lowHpDmg && att.hp / att.maxHp < T.lowHpBelow) out.push('low');
    if (att.fx?.execute && def.hp / def.maxHp < T.executeBelow) out.push('execute');
    return out.length > 0 || def.fx?.taken ? out : undefined;
  };
  const withGuard = (tags: TraitTag[] | undefined, def: Live, damage: number) => {
    if (!tags) return {};
    const all = def.fx?.taken && damage > 0 ? [...tags, 'guard' as const] : tags;
    return all.length > 0 ? { traits: all } : {};
  };
  const hurt = (def: Live, damage: number) => (def.fx?.taken && damage > 0 ? Math.max(1, Math.floor(damage * (1 - def.fx.taken))) : damage);
  // 行動順序:戰鬥開始時決定一次。先攻值 = 敏捷 ×(1 ± initiativeJitter 內的隨機量),高的先動;相同則看同一個亂數。
  // 隨機量和平手用的是同一個亂數,所以不多擲;initiativeJitter 是 0 時就是「敏捷高的一定先動」。
  const tie = new Map(all.map((u) => [u, rng.next()]));
  const J = P.initiativeJitter;
  const init = (u: Live) => u.attrs.agi * (1 + J * (1 - 2 * tie.get(u)!));
  const order = [...all].sort((x, y) => init(y) - init(x) || tie.get(x)! - tie.get(y)!);

  const events: PartyEvent[] = [];
  const buffUntil: Record<'a' | 'd', number> = { a: 0, d: 0 };
  const buffed = (u: Live, round: number) => round <= buffUntil[u.ref.side];

  /** 某項增益/減益目前的倍率(沒有就是 1) */
  const statMult = (u: Live, stat: BuffStat, round: number): number => {
    // 同一種屬性的增益不疊加,只取最強的一個;減益也一樣。(stackBuffs 開著時是舊規則:全部相乘)
    if (P.stackBuffs) {
      let m = 1;
      for (const b of u.st.buffs[stat]) if (b.until >= round) m *= 1 + b.pct;
      for (const d of u.st.debuffs[stat]) if (d.until >= round) m *= 1 - d.pct;
      return Math.max(0.1, m);
    }
    let up = 0;
    let down = 0;
    for (const b of u.st.buffs[stat]) if (b.until >= round && b.pct > up) up = b.pct;
    for (const d of u.st.debuffs[stat]) if (d.until >= round && d.pct > down) down = d.pct;
    return Math.max(0.1, (1 + up) * (1 - down));
  };
  const hasStatus = (u: Live, round: number) =>
    (['dmg', 'armor', 'agi'] as const).some((s) => u.st.buffs[s].some((b) => b.until >= round) || u.st.debuffs[s].some((b) => b.until >= round));
  /** 套用增益減益後的戰鬥資料(護甲與敏捷)。沒有狀態時直接回傳原物件。 */
  const view = (u: Live, round: number, pierce = 0): Live => {
    if (!hasStatus(u, round) && pierce === 0) return u;
    return { ...u, armor: u.armor * statMult(u, 'armor', round) * (1 - pierce), attrs: { ...u.attrs, agi: u.attrs.agi * statMult(u, 'agi', round) } };
  };

  const pickTarget = (att: Live, foes: Live[], round: number): Live => {
    const live = foes.filter(alive);
    const taunters = live.filter((u) => u.st.tauntUntil >= round);
    if (taunters.length > 0) return rng.pick(taunters);
    const tanks = live.filter((u) => u.role === 'tank');
    if (tanks.length > 0 && rng.chance(P.tauntChance)) return rng.pick(tanks);
    switch (att.priority) {
      case 'weakest':
        return live.reduce((m, u) => (u.hp < m.hp ? u : m));
      case 'strongest':
        return live.reduce((m, u) => (u.hp > m.hp ? u : m));
      default:
        return rng.pick(live);
    }
  };

  const dmgMult = (u: Live, round: number) => {
    let m = statMult(u, 'dmg', round);
    if (buffed(u, round)) m *= 1 + P.buffPct;
    if (u.ability === 'enrage' && u.hp / u.maxHp < P.enrageBelow) m *= P.enrageMult;
    if (aura[u.ref.side].dmg > 0) m *= 1 + aura[u.ref.side].dmg;
    if (u.fx) {
      if (u.fx.openDmg && round <= T.openRounds) m *= 1 + u.fx.openDmg;
      if (u.fx.lowHpDmg && u.hp / u.maxHp < T.lowHpBelow) m *= 1 + u.fx.lowHpDmg;
    }
    return m;
  };

  const strike = (att: Live, def: Live, round: number, factor: number, allowDouble: boolean) => {
    const swings = allowDouble && rng.chance(doubleChance(att, cfg)) ? 2 : 1;
    for (let i = 0; i < swings && alive(def); i++) {
      const tags = tagsOf(att, def, round);
      const r = resolveAttack(att, view(def, round), rng, cfg, dmgMult(att, round) * factor * vs(att, def));
      r.damage = hurt(def, r.damage);
      def.hp = Math.max(0, def.hp - r.damage);
      events.push({ round, actor: att.ref, target: def.ref, kind: r.kind, damage: r.damage, heal: 0, blocked: r.blocked, crit: r.crit, double: i === 1, targetHp: def.hp, ...withGuard(tags, def, r.damage) });
    }
  };

  // ---------------------------------------------------------------- 兵法:技能與戰術

  const pctHp = (u: Live) => (u.hp / u.maxHp) * 100;
  const foesOf = (u: Live) => (u.ref.side === 'a' ? D : A);
  const matesOf = (u: Live) => (u.ref.side === 'a' ? A : D);

  const condOk = (u: Live, t: Tactic, round: number): boolean => {
    const mates = matesOf(u).filter(alive);
    const foes = foesOf(u).filter(alive);
    switch (t.cond) {
      case 'always':
        return true;
      case 'self_hp_le':
        return pctHp(u) <= t.value;
      case 'self_hp_ge':
        return pctHp(u) >= t.value;
      case 'ally_low_le':
        return mates.some((m) => pctHp(m) <= t.value);
      case 'ally_avg_le':
        return mates.length > 0 && mates.reduce((s, m) => s + pctHp(m), 0) / mates.length <= t.value;
      case 'sp_ge':
        return !!u.maxSp && (u.sp / u.maxSp) * 100 >= t.value;
      case 'sp_le':
        return !!u.maxSp && (u.sp / u.maxSp) * 100 <= t.value;
      case 'foes_ge':
        return foes.length >= t.value;
      case 'foes_le':
        return foes.length <= t.value;
      case 'allies_le':
        return mates.length <= t.value;
      case 'foe_low_le':
        return foes.some((f) => pctHp(f) <= t.value);
      case 'round_le':
        return round <= t.value;
      case 'round_ge':
        return round >= t.value;
      case 'round_every':
        return t.value >= 1 && round % t.value === 0;
      case 'chance':
        return rng.chance(t.value / 100);
    }
  };

  const hasBuff = (u: Live, stat: BuffStat, round: number) => u.st.buffs[stat].some((b) => b.until >= round);
  const hasDebuff = (u: Live, stat: BuffStat, round: number) => u.st.debuffs[stat].some((b) => b.until >= round);
  const dotted = (u: Live, round: number) => u.st.dots.some((d) => d.until >= round);

  /** 技能的目標。沒有合適的目標就回傳空陣列(代表這招現在不該用)。 */
  const targetsFor = (u: Live, sk: SkillDef, round: number): Live[] => {
    const foes = foesOf(u).filter(alive);
    const mates = matesOf(u).filter(alive);
    switch (sk.target) {
      case 'enemy':
        return foes.length ? [pickTarget(u, foes, round)] : [];
      case 'lowest_enemy':
        return foes.length ? [foes.reduce((m, x) => (x.hp < m.hp ? x : m))] : [];
      case 'enemies_n': {
        const pool = [...foes];
        const out: Live[] = [];
        for (let i = 0; i < (sk.n ?? 1) && pool.length > 0; i++) out.push(pool.splice(Math.floor(rng.next() * pool.length), 1)[0]!);
        return out;
      }
      case 'all_enemies':
        return foes;
      case 'self':
        return [u];
      case 'ally': {
        if (sk.heal) {
          const hurt = mates.filter((m) => m.hp / m.maxHp < 0.95);
          return hurt.length ? [hurt.reduce((m, x) => (x.hp / x.maxHp < m.hp / m.maxHp ? x : m))] : [];
        }
        const need = mates.filter((m) => !(sk.effect && hasBuff(m, sk.effect.stat, round)));
        if (sk.cleanse) {
          const sick = mates.filter((m) => dotted(m, round));
          return sick.length ? [sick[0]!] : [];
        }
        return need.length ? [need.reduce((m, x) => (x.hp < m.hp ? x : m))] : [];
      }
      case 'allies': {
        if (sk.heal) return mates.some((m) => m.hp / m.maxHp < 0.95) ? mates : [];
        if (sk.cleanse) return mates.some((m) => dotted(m, round)) ? mates.filter((m) => dotted(m, round)) : [];
        if (sk.effect && mates.every((m) => hasBuff(m, sk.effect!.stat, round))) return [];
        if (sk.hot && mates.every((m) => m.st.hots.some((h) => h.until >= round))) return [];
        return mates;
      }
    }
  };

  const usable = (u: Live, sk: SkillDef, round: number): Live[] | null => {
    if ((u.cds[sk.id] ?? 0) > 0) return null;
    if (u.sp < sk.sp) return null;
    if (sk.selfHpCost && u.hp <= Math.ceil(u.maxHp * sk.selfHpCost) + 1) return null;
    if (sk.target === 'self') {
      if (sk.heal && u.hp / u.maxHp >= 0.95) return null;
      if (sk.effect && hasBuff(u, sk.effect.stat, round) && !sk.pow) return null;
      if (sk.taunt && u.st.tauntUntil >= round) return null;
      if (sk.spGain && u.maxSp && u.sp / u.maxSp > 0.7) return null;
    }
    const ts = targetsFor(u, sk, round);
    if (ts.length === 0) return null;
    // 純減益與純持續傷害:已經有的目標就不要再浪費
    let filtered = ts;
    const hostile = sk.target === 'enemy' || sk.target === 'lowest_enemy' || sk.target === 'enemies_n' || sk.target === 'all_enemies';
    if (hostile && !sk.pow) {
      if (sk.effect) filtered = filtered.filter((t) => !hasDebuff(t, sk.effect!.stat, round));
      if (sk.dot) filtered = filtered.filter((t) => !dotted(t, round));
    }
    return filtered.length ? filtered : null;
  };

  const healAmount = (u: Live, t: Live, pct: number) => Math.max(1, Math.round((P.healPerInt * u.attrs.int + pct * t.maxHp) * (1 + (u.fx?.heal ?? 0))));

  /** 一次技能傷害(物理走一般攻擊公式;兵法法術不會落空、不能格擋,且只吃一半護甲)。 */
  const skillHit = (u: Live, t: Live, sk: SkillDef, round: number) => {
    const mult = ((dmgMult(u, round) * (sk.pow ?? 100)) / 100) * vs(u, t);
    if (sk.school === 'phys') return resolveAttack(u, view(t, round, sk.pierce ?? 0), rng, cfg, mult);
    const c = cfg.combat;
    let raw = rng.int(u.minDamage, Math.max(u.minDamage, u.maxDamage)) * (1 + c.strDamage * u.attrs.int) * mult;
    raw *= 1 - armorReduction(view(t, round).armor, u.level, cfg) * cfg.skills.magicArmor * (1 - (sk.pierce ?? 0));
    const crit = rng.chance(critChance(u, cfg));
    if (crit) raw *= c.critMult;
    return { kind: 'hit' as const, damage: Math.max(c.minDamage, Math.floor(raw)), blocked: false, crit };
  };

  const push = (e: Omit<PartyEvent, 'damage' | 'heal' | 'blocked' | 'crit' | 'double'> & Partial<PartyEvent>) =>
    events.push({ damage: 0, heal: 0, blocked: false, crit: false, double: false, ...e });

  const cast = (u: Live, sk: SkillDef, targets: Live[], round: number) => {
    u.sp -= sk.sp;
    if (sk.cd) u.cds[sk.id] = sk.cd + 1; // 回合結束時會減 1,所以多加 1 才是「隔 cd 回合」
    if (sk.selfHpCost) u.hp = Math.max(1, u.hp - Math.ceil(u.maxHp * sk.selfHpCost));
    if (sk.spGain && u.maxSp) {
      const g = Math.min(u.maxSp - u.sp, Math.round(u.maxSp * sk.spGain));
      u.sp += g;
      push({ round, actor: u.ref, target: u.ref, kind: 'buff', targetHp: u.hp, skill: sk.id });
    }
    if (sk.taunt) {
      u.st.tauntUntil = round + sk.taunt;
      push({ round, actor: u.ref, target: null, kind: 'buff', targetHp: u.hp, skill: sk.id });
    }
    if (sk.selfEffect) {
      u.st.buffs[sk.selfEffect.stat].push({ pct: sk.selfEffect.pct, until: round + sk.selfEffect.rounds });
    }
    const friendly = sk.target === 'self' || sk.target === 'ally' || sk.target === 'allies';
    if (friendly) {
      if (sk.heal) {
        for (const t of targets) {
          // 同一回合第二次以後的技能治療打折:兩個治療同時補同一個人,不會是兩倍的效果
          const again = t.st.healedRound === round && u.ref !== t.ref ? P.healRepeat : 1;
          const healed = Math.min(Math.max(1, Math.round(healAmount(u, t, sk.heal.pct) * again)), t.maxHp - t.hp);
          t.hp += healed;
          t.st.healedRound = round;
          push({ round, actor: u.ref, target: t.ref, kind: 'heal', heal: healed, targetHp: t.hp, skill: sk.id });
        }
      }
      if (sk.effect) {
        for (const t of targets) t.st.buffs[sk.effect.stat].push({ pct: sk.effect.pct, until: round + sk.effect.rounds });
        push({ round, actor: u.ref, target: targets.length === 1 ? targets[0]!.ref : null, kind: 'buff', targetHp: u.hp, skill: sk.id });
      }
      if (sk.hot) {
        for (const t of targets) t.st.hots.push({ pct: sk.hot.pct, until: round + sk.hot.rounds });
        push({ round, actor: u.ref, target: targets.length === 1 ? targets[0]!.ref : null, kind: 'buff', targetHp: u.hp, skill: sk.id });
      }
      if (sk.cleanse) {
        for (const t of targets) t.st.dots = [];
        push({ round, actor: u.ref, target: targets.length === 1 ? targets[0]!.ref : null, kind: 'buff', targetHp: u.hp, skill: sk.id });
      }
      return;
    }
    // 攻擊類
    for (const t of targets) {
      if (!alive(t)) continue;
      for (let h = 0; h < (sk.hits ?? 1) && alive(t); h++) {
        if (sk.pow) {
          const tags = tagsOf(u, t, round);
          const r = skillHit(u, t, sk, round);
          r.damage = hurt(t, r.damage);
          t.hp = Math.max(0, t.hp - r.damage);
          push({ round, actor: u.ref, target: t.ref, kind: r.kind, damage: r.damage, blocked: r.blocked, crit: r.crit, targetHp: t.hp, skill: sk.id, ...withGuard(tags, t, r.damage) });
        }
      }
      if (!alive(t)) continue;
      if (sk.effect) {
        t.st.debuffs[sk.effect.stat].push({ pct: sk.effect.pct, until: round + sk.effect.rounds });
        push({ round, actor: u.ref, target: t.ref, kind: 'debuff', targetHp: t.hp, skill: sk.id });
      }
      if (sk.dot) {
        t.st.dots.push({ pct: sk.dot.pct, until: round + sk.dot.rounds });
        push({ round, actor: u.ref, target: t.ref, kind: 'debuff', targetHp: t.hp, skill: sk.id });
      }
      if (sk.stun && rng.chance(sk.stun.chance)) {
        if (t.fx?.stunImmune) push({ round, actor: t.ref, target: null, kind: 'buff', targetHp: t.hp, traits: ['immune'] });
        else {
          t.st.stunUntil = Math.max(t.st.stunUntil, round + sk.stun.rounds);
          push({ round, actor: u.ref, target: t.ref, kind: 'stun', targetHp: t.hp, skill: sk.id });
        }
      }
      if (sk.spDrain && t.maxSp) {
        const d = Math.min(t.sp, Math.round(t.maxSp * sk.spDrain));
        t.sp -= d;
        push({ round, actor: u.ref, target: t.ref, kind: 'drain', damage: d, targetHp: t.hp, skill: sk.id });
      }
    }
  };

  /**
   * 連鎖:u 用了一招之後,一名同門隊友有機會接一下(威力打折、不耗氣力、不會連擊)。
   * 沒有同門在場就不擲亂數,所以沒有師門的隊伍結果完全不變。一次行動最多接 1 人。
   */
  const chain = (u: Live, round: number) => {
    if (!u.schools || u.schools.length === 0 || cfg.chain.power <= 0) return;
    const foes = foesOf(u).filter(alive);
    if (foes.length === 0) return;
    let best = 0;
    const mates: Live[] = [];
    for (const m of matesOf(u)) {
      if (m === u || !alive(m) || !m.schools || m.st.stunUntil >= round) continue;
      let p = 0;
      for (const a of u.schools) for (const b of m.schools) if (a.id === b.id) p = Math.max(p, Math.min(a.chance, b.chance));
      if (p <= 0) continue;
      mates.push(m);
      best = Math.max(best, p);
    }
    if (mates.length === 0 || !rng.chance(best)) return;
    const m = rng.pick(mates);
    const before = events.length;
    strike(m, pickTarget(m, foes, round), round, cfg.chain.power, false);
    for (let i = before; i < events.length; i++) events[i]!.chainOf = u.ref;
  };

  /** 依戰術挑一招來用。回傳是否用掉了這回合。 */
  const actWithTactics = (u: Live, round: number): boolean => {
    for (const t of u.tactics ?? []) {
      if (!u.skills?.includes(t.skill)) continue;
      const sk = table.get(t.skill);
      if (!sk) continue;
      if (!condOk(u, t, round)) continue;
      const targets = usable(u, sk, round);
      if (!targets) continue;
      cast(u, sk, targets, round);
      chain(u, round);
      return true;
    }
    return false;
  };

  /** 回合開始:持續傷害與持續治療。回傳是否因此倒下。 */
  const upkeep = (u: Live, round: number): void => {
    for (const d of u.st.dots) {
      if (d.until < round || !alive(u)) continue;
      const dmg = Math.max(1, Math.round(d.pct * u.maxHp));
      u.hp = Math.max(0, u.hp - dmg);
      push({ round, actor: u.ref, target: u.ref, kind: 'dot', damage: dmg, targetHp: u.hp });
    }
    for (const h of u.st.hots) {
      if (h.until < round || !alive(u)) continue;
      const amount = Math.min(Math.max(1, Math.round(h.pct * u.maxHp)), u.maxHp - u.hp);
      if (amount > 0) {
        u.hp += amount;
        push({ round, actor: u.ref, target: u.ref, kind: 'heal', heal: amount, targetHp: u.hp });
      }
    }
  };

  let round = 0;
  const done = () => !A.some(alive) || !D.some(alive);
  while (round < P.maxRounds && !done()) {
    round += 1;
    for (const u of order) {
      if (!alive(u) || done()) continue;
      const mates = u.ref.side === 'a' ? A : D;
      const foes = u.ref.side === 'a' ? D : A;

      if (u.st.dots.length > 0 || u.st.hots.length > 0) upkeep(u, round);
      if (!alive(u) || done()) continue;
      if (u.fx?.regen && u.hp < u.maxHp) {
        const amount = Math.min(Math.max(1, Math.round(u.fx.regen * u.maxHp)), u.maxHp - u.hp);
        u.hp += amount;
        push({ round, actor: u.ref, target: u.ref, kind: 'heal', heal: amount, targetHp: u.hp, traits: ['regen'] });
      }
      if (u.st.stunUntil >= round) {
        push({ round, actor: u.ref, target: null, kind: 'stun', targetHp: u.hp });
        continue;
      }
      for (const id of Object.keys(u.cds)) if (u.cds[id]! > 0) u.cds[id]!--;

      if (u.tactics) {
        // 兵法單位:先看戰術,沒有合適的招式就普通攻擊
        const acted = actWithTactics(u, round);
        if (!acted) strike(u, pickTarget(u, foes, round), round, 1, true);
        if (u.maxSp) u.sp = Math.min(u.maxSp, u.sp + Math.round(u.maxSp * (P.spRegen + (u.fx?.spRegen ?? 0))));
        continue;
      }

      if (u.role === 'healer') {
        const hurt = mates.filter((m) => alive(m) && m.hp / m.maxHp < P.healThreshold);
        if (hurt.length > 0) {
          const t = hurt.reduce((m, x) => (x.hp / x.maxHp < m.hp / m.maxHp ? x : m));
          const amount = Math.max(1, Math.round(P.healPerInt * u.attrs.int + P.healPct * t.maxHp));
          const healed = Math.min(amount, t.maxHp - t.hp);
          t.hp += healed;
          events.push({ round, actor: u.ref, target: t.ref, kind: 'heal', damage: 0, heal: healed, blocked: false, crit: false, double: false, targetHp: t.hp });
          continue;
        }
      }
      if (u.role === 'support' && (round - 1) % P.buffEvery === 0 && round > buffUntil[u.ref.side]) {
        buffUntil[u.ref.side] = round + P.buffRounds - 1;
        events.push({ round, actor: u.ref, target: null, kind: 'buff', damage: 0, heal: 0, blocked: false, crit: false, double: false, targetHp: u.hp });
        continue;
      }
      if (u.ability === 'cleave' && round % P.cleaveEvery === 0) {
        for (const f of foes.filter(alive)) {
          const tags = tagsOf(u, f, round);
          const r = resolveAttack(u, view(f, round), rng, cfg, dmgMult(u, round) * P.cleaveFactor * vs(u, f));
          r.damage = hurt(f, r.damage);
          f.hp = Math.max(0, f.hp - r.damage);
          events.push({ round, actor: u.ref, target: f.ref, kind: 'cleave', damage: r.damage, heal: 0, blocked: r.blocked, crit: r.crit, double: false, targetHp: f.hp, ...withGuard(tags, f, r.damage) });
        }
        continue;
      }
      strike(u, pickTarget(u, foes, round), round, 1, true);
    }
  }

  let winner: 'a' | 'd';
  let timedOut = false;
  const aAlive = A.some(alive);
  const dAlive = D.some(alive);
  if (aAlive && !dAlive) winner = 'a';
  else if (!aAlive) winner = 'd';
  else {
    timedOut = true;
    const pct = (xs: Live[]) => xs.reduce((s, u) => s + u.hp, 0) / xs.reduce((s, u) => s + u.maxHp, 0);
    winner = pct(A) > pct(D) ? 'a' : 'd';
  }
  return { winner, rounds: round, timedOut, events, finalHp: { a: A.map((u) => u.hp), d: D.map((u) => u.hp) } };
}

export interface PartyNames {
  a: readonly string[];
  d: readonly string[];
}

export interface PartyReportRound {
  round: number;
  lines: string[];
}

export function describePartyRounds(result: PartyResult, names: PartyNames, skillTable?: SkillTable): PartyReportRound[] {
  const nm = (r: UnitRef) => (r.side === 'a' ? names.a[r.idx] : names.d[r.idx]) ?? '?';
  const out: PartyReportRound[] = [];
  for (const e of result.events) {
    let r = out[out.length - 1];
    if (!r || r.round !== e.round) {
      r = { round: e.round, lines: [] };
      out.push(r);
    }
    const who = nm(e.actor);
    const t = e.target ? nm(e.target) : '';
    const pre = e.chainOf ? `接著${nm(e.chainOf)}的招式,` : e.double ? '趁勢再攻,' : '';
    const sk = e.skill ? skillTable?.get(e.skill) : undefined;
    const via = sk ? `使出「${sk.name}」,` : '';
    let line: string;
    if (e.traits?.includes('immune')) {
      r.lines.push(`${who}不為所動,沒有被震懾(特技)。`);
      continue;
    }
    if (e.traits?.includes('regen')) {
      r.lines.push(`${who}調勻氣息,回復了 ${e.heal} 點生命(特技)。`);
      continue;
    }
    switch (e.kind) {
      case 'heal':
        line = sk ? `${who}使出「${sk.name}」,${t}回復 ${e.heal} 點生命。` : e.actor.idx === e.target?.idx && e.actor.side === e.target?.side ? `${who}回復了 ${e.heal} 點生命。` : `${who}為${t}療傷,回復 ${e.heal} 點生命。`;
        break;
      case 'buff':
        line = sk ? `${who}使出「${sk.name}」${sk.effect || t ? `,${t || '全隊'}` : ''}${sk.effect ? `的${statName(sk.effect.stat)}提高了` : sk.taunt ? ',吸引了敵人的注意' : ''}。` : `${who}鼓舞全軍士氣,傷害提高!`;
        break;
      case 'debuff':
        line = sk ? `${who}使出「${sk.name}」,${t}${sk.dot ? '身上開始持續受傷' : sk.effect ? `的${statName(sk.effect.stat)}下降了` : '受到影響'}。` : `${who}削弱了${t}。`;
        break;
      case 'dot':
        line = `${who}受到持續傷害,損失 ${e.damage} 點生命${e.targetHp <= 0 ? ',倒下了' : ''}。`;
        break;
      case 'stun':
        line = e.skill ? `${t}被「${sk?.name ?? '技能'}」震懾,動彈不得。` : `${who}動彈不得,這回合沒有行動。`;
        break;
      case 'drain':
        line = `${who}奪走了${t} ${e.damage} 點氣力。`;
        break;
      case 'miss':
        line = `${pre}${who}${via}攻擊${t},落空了。`;
        break;
      case 'dodge':
        line = `${pre}${who}${via}攻擊${t},被迴避。`;
        break;
      case 'cleave':
        line = `${who}橫掃全場,${t}受到 ${e.damage} 點傷害${e.blocked ? '(格擋)' : ''}${e.targetHp <= 0 ? ',倒下了' : ''}。`;
        break;
      default:
        line = e.crit ? `${pre}${who}${via}打出致命一擊,對${t}造成 ${e.damage} 點傷害` : `${pre}${who}${via}攻擊${t},造成 ${e.damage} 點傷害`;
        if (e.blocked) line += '(被格擋)';
        line += e.targetHp <= 0 ? ',' + t + '倒下了。' : '。';
    }
    // 特技:只在真的打中時寫(落空與迴避沒有傷害可言)
    if (e.traits && e.damage > 0) {
      const mine = e.traits.filter((x) => x !== 'guard').map((x) => TRAIT_TAG_TEXT[x]);
      const notes = [...(mine.length > 0 ? [`${who}的特技:${mine.join('、')}`] : []), ...(e.traits.includes('guard') ? [`${t}的特技:${TRAIT_TAG_TEXT.guard}`] : [])];
      if (notes.length > 0) line += `〔${notes.join(';')}〕`;
    }
    r.lines.push(line);
  }
  return out;
}

/** 戰報裡特技效果的說法。特技是合併後才進戰鬥的,所以寫的是效果,不是特技的名字。 */
export const TRAIT_TAG_TEXT: Record<TraitTag, string> = { open: '開戰銳氣', low: '背水死戰', execute: '追擊殘敵', guard: '減輕傷害', regen: '調息回復', immune: '不受震懾' };

const statName = (s: BuffStat) => ({ dmg: '傷害', armor: '護甲', agi: '敏捷' })[s];

export type { Rng };

export interface EnemySpec {
  name: string;
  role: Role;
  hp: number;
  dmg: number;
  armor: number;
  attrs?: Partial<Record<'str' | 'dex' | 'agi' | 'con' | 'cha' | 'int', number>>;
  ability?: 'cleave' | 'enrage';
  priority?: TargetPriority;
}

/** 依倍率產生關隘敵人單位。能力曲線與一般敵人完全相同。 */
/** dungeonPower:關隘自己的強度倍率(1 = 標準)。不給就是一般敵人,不套用關隘倍率。 */
export function buildEnemyUnit(spec: EnemySpec, level: number, cfg: BalanceConfig, dungeonPower?: number): PartyUnit {
  const hpMult = dungeonPower === undefined ? 1 : cfg.dungeon.hpMult * dungeonPower;
  const dmgMult = dungeonPower === undefined ? 1 : cfg.dungeon.dmgMult * dungeonPower;
  const c = buildEnemyCombatant(
    {
      id: spec.name,
      name: spec.name,
      description: '',
      regionId: 'dungeon',
      levelMin: level,
      levelMax: level,
      unlockLevel: 1,
      tag: '',
      mods: { hp: spec.hp * hpMult, dmg: spec.dmg * dmgMult, armor: spec.armor, attrs: spec.attrs },
      expMult: 1,
      goldMult: 1,
      dropMult: 0,
      lootBonus: 0,
      fame: 0,
      art: '',
    },
    level,
    cfg,
  );
  return { ...c, hp: c.maxHp, role: spec.role, priority: spec.priority ?? 'random', ability: spec.ability };
}

/** 把玩家(或任何單挑用的戰鬥資料)放進隊伍。 */
export function toPartyUnit(c: Combatant, role: Role, priority: TargetPriority, hp?: number): PartyUnit {
  return { ...c, hp: hp === undefined ? (c.hp ?? c.maxHp) : hp, role, priority };
}
