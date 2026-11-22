import type { BalanceConfig } from './config';
import { doubleChance, resolveAttack } from './combat';
import { buildEnemyCombatant } from './enemies';
import { createRng, type Rng } from './rng';
import type { Combatant, Role, TargetPriority } from './types';

/** 隊伍戰鬥的單位。hp 是目前生命(可以從上一場帶過來)。 */
export interface PartyUnit extends Combatant {
  hp: number;
  role: Role;
  priority: TargetPriority;
  /** 首領技能 */
  ability?: 'cleave' | 'enrage';
}

export interface UnitRef {
  side: 'a' | 'd';
  idx: number;
}

export interface PartyEvent {
  round: number;
  actor: UnitRef;
  target: UnitRef | null;
  kind: 'hit' | 'miss' | 'dodge' | 'heal' | 'buff' | 'cleave';
  damage: number;
  heal: number;
  blocked: boolean;
  crit: boolean;
  double: boolean;
  /** 事件發生後,目標(治療則是被治療者)的生命 */
  targetHp: number;
}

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
}

interface Live extends PartyUnit {
  ref: UnitRef;
}

const alive = (u: Live) => u.hp > 0;

/**
 * 隊伍自動戰鬥。純函式:相同的輸入與種子永遠得到相同的結果。
 * 單挑是它的特例(各一個單位)。
 */
export function runPartyCombat(input: PartyInput): PartyResult {
  const cfg = input.config;
  const P = cfg.party;
  const rng = createRng(input.seed);
  const side = (units: readonly PartyUnit[], s: 'a' | 'd'): Live[] =>
    units.map((u, idx) => ({ ...u, hp: Math.min(u.maxHp, Math.max(0, Math.floor(u.hp))), ref: { side: s, idx } }));
  const A = side(input.allies, 'a');
  const D = side(input.enemies, 'd');
  const all = [...A, ...D];
  // 行動順序:敏捷高的先動;相同則在戰鬥開始時隨機決定一次
  const tie = new Map(all.map((u) => [u, rng.next()]));
  const order = [...all].sort((x, y) => y.attrs.agi - x.attrs.agi || tie.get(x)! - tie.get(y)!);

  const events: PartyEvent[] = [];
  const buffUntil: Record<'a' | 'd', number> = { a: 0, d: 0 };
  const buffed = (u: Live, round: number) => round <= buffUntil[u.ref.side];

  const pickTarget = (att: Live, foes: Live[]): Live => {
    const live = foes.filter(alive);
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
    let m = 1;
    if (buffed(u, round)) m *= 1 + P.buffPct;
    if (u.ability === 'enrage' && u.hp / u.maxHp < P.enrageBelow) m *= P.enrageMult;
    return m;
  };

  const strike = (att: Live, def: Live, round: number, factor: number, allowDouble: boolean) => {
    const swings = allowDouble && rng.chance(doubleChance(att, cfg)) ? 2 : 1;
    for (let i = 0; i < swings && alive(def); i++) {
      const r = resolveAttack(att, def, rng, cfg, dmgMult(att, round) * factor);
      def.hp = Math.max(0, def.hp - r.damage);
      events.push({ round, actor: att.ref, target: def.ref, kind: r.kind, damage: r.damage, heal: 0, blocked: r.blocked, crit: r.crit, double: i === 1, targetHp: def.hp });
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
          const r = resolveAttack(u, f, rng, cfg, dmgMult(u, round) * P.cleaveFactor);
          f.hp = Math.max(0, f.hp - r.damage);
          events.push({ round, actor: u.ref, target: f.ref, kind: 'cleave', damage: r.damage, heal: 0, blocked: r.blocked, crit: r.crit, double: false, targetHp: f.hp });
        }
        continue;
      }
      strike(u, pickTarget(u, foes), round, 1, true);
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

export function describePartyRounds(result: PartyResult, names: PartyNames): PartyReportRound[] {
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
    const pre = e.double ? '趁勢再攻,' : '';
    let line: string;
    switch (e.kind) {
      case 'heal':
        line = `${who}為${t}療傷,回復 ${e.heal} 點生命。`;
        break;
      case 'buff':
        line = `${who}鼓舞全軍士氣,傷害提高!`;
        break;
      case 'miss':
        line = `${pre}${who}攻擊${t},落空了。`;
        break;
      case 'dodge':
        line = `${pre}${who}攻擊${t},被迴避。`;
        break;
      case 'cleave':
        line = `${who}橫掃全場,${t}受到 ${e.damage} 點傷害${e.blocked ? '(格擋)' : ''}${e.targetHp <= 0 ? ',倒下了' : ''}。`;
        break;
      default:
        line = e.crit ? `${pre}${who}打出致命一擊,對${t}造成 ${e.damage} 點傷害` : `${pre}${who}攻擊${t},造成 ${e.damage} 點傷害`;
        if (e.blocked) line += '(被格擋)';
        line += e.targetHp <= 0 ? ',' + t + '倒下了。' : '。';
    }
    r.lines.push(line);
  }
  return out;
}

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
