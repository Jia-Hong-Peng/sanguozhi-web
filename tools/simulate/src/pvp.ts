/**
 * 玩家對玩家(勢力戰)的模擬:兩支組成相同的 5 人戰隊,一邊帶招牌特技與同門連鎖,一邊不帶。
 *
 *   npm run pvp              預設:12 個種子,每格 400 次
 *   npm run pvp -- 24 800
 *
 * 兩邊用同一批貪心玩家的狀態(同等級、同裝備、同職業),所以不帶任何東西時應該接近 50%。
 * 另外量「等級換算」:帶滿的一隊要讓對手高幾級,勝率才回到五成上下。
 * 這個模擬只報告數字,不設驗收門檻。
 */
process.env.MAX_LEVEL ??= '32';
const lib = await import('./lib');
import { applyTraits, buildPlayerCombatant, createRng, mergeFx, runPartyCombat, toPartyUnit, type PartyUnit, type TraitFx } from '@sgz/core';
import { balance as cfg, skillById, traitById } from '@sgz/data';
import type { Snapshot } from './lib';
import { ARCHETYPES, skilledPlayer } from './skilled';

const { growth, mean, pct } = lib;
const SEEDS = Number(process.argv[2] ?? 12);
const TRIALS = Number(process.argv[3] ?? 400);
const LEVELS = [18, 22, 26, 30];

const runs = Array.from({ length: SEEDS }, (_, i) => growth(i + 1));
const atLevel = (L: number) => runs.map((r) => r.find((s) => s.level === L)).filter((s): s is Snapshot => !!s);

interface Kit {
  /** 每名隊員裝的特技 */
  traits?: string[];
  /** 全隊同門的連鎖機率 */
  chain?: number;
  /** 只有前幾名隊員有(預設全隊) */
  members?: number;
  /** 隊內混搭:第 k 名隊員各自裝的特技(有給就蓋過 traits) */
  per?: string[][];
}

function team(L: number, t: number, kit: Kit, side: string): PartyUnit[] | null {
  const snaps = atLevel(L);
  if (snaps.length < 5) return null;
  const fx: TraitFx = mergeFx((kit.traits ?? []).map((id) => traitById.get(id)!.fx));
  return Array.from({ length: 5 }, (_, k) => {
    const s = snaps[(t + k * 3) % snaps.length]!;
    let u = skilledPlayer(toPartyUnit(buildPlayerCombatant({ name: `${side}${k}`, level: L, trained: s.trained, equipped: s.equipped }, cfg), 'dps', 'weakest'), L, ARCHETYPES[k % ARCHETYPES.length]!);
    if (k < (kit.members ?? 5)) {
      u = applyTraits(u, kit.per ? mergeFx((kit.per[k] ?? []).map((id) => traitById.get(id)!.fx)) : fx);
      if (kit.chain) u = { ...u, schools: [{ id: 'sim', chance: kit.chain }] };
    }
    return u;
  });
}

/** A 隊(帶 kit)對 B 隊(不帶,等級高 gap 級)的平均勝率。兩邊輪流當先手方,抵消座位的差別。 */
function winRate(kit: Kit, gap = 0, other: Kit = {}): number {
  const rates: number[] = [];
  for (const L of LEVELS) {
    let wins = 0;
    let n = 0;
    for (let t = 0; t < TRIALS; t++) {
      const a = team(L, t, kit, 'a');
      const b = team(L + gap, t, other, 'b');
      if (!a || !b) continue;
      const seed = createRng(9090 + L * 31 + t * 7 + gap).int(1, 2 ** 31 - 1);
      const swap = t % 2 === 1;
      const r = runPartyCombat({ seed, allies: swap ? b : a, enemies: swap ? a : b, config: cfg, skillTable: skillById });
      if ((r.winner === 'a') !== swap) wins++;
      n++;
    }
    if (n > 0) rates.push(wins / n);
  }
  return mean(rates);
}

const KITS: Array<[string, Kit]> = [
  ['什麼都不帶(對照)', {}],
  ['每人一個特技(驍銳)', { traits: ['tr_keen'] }],
  ['每人兩個最強的特技(堅壁、陷陣)', { traits: ['tr_wall', 'tr_charge'] }],
  ['只有連鎖 15%', { chain: 0.15 }],
  ['只有連鎖 20%', { chain: 0.2 }],
  ['每人一個特技 + 連鎖 15%', { traits: ['tr_keen'], chain: 0.15 }],
  ['每人兩個最強的特技 + 連鎖 20%(全疊)', { traits: ['tr_wall', 'tr_charge'], chain: 0.2 }],
  ['每人一個特技(輕捷)', { traits: ['tr_swift'] }],
  ['每人兩個特技(輕捷、陷陣)', { traits: ['tr_swift', 'tr_charge'] }],
  ['每人兩個特技(輕捷、陷陣)+ 連鎖 20%', { traits: ['tr_swift', 'tr_charge'], chain: 0.2 }],
  ['5 人裡只有 2 人全疊', { traits: ['tr_wall', 'tr_charge'], chain: 0.2, members: 2 }],
  ['5 人裡只有 1 人帶兩個特技', { traits: ['tr_wall', 'tr_charge'], members: 1 }],
];

/** 流派:全隊每人裝同樣的兩個可傳授特技。用來量「兩隊都有特技但選的不同」。 */
const BUILDS: Array<[string, string[]]> = [
  ['全攻(陷陣、驍銳)', ['tr_charge', 'tr_keen']],
  ['全守(堅壁、持重)', ['tr_wall', 'tr_steady']],
  ['攻守(堅壁、陷陣)', ['tr_wall', 'tr_charge']],
  ['收割(破竹、死戰)', ['tr_pursue', 'tr_stand']],
  ['快攻(輕捷、陷陣)', ['tr_swift', 'tr_charge']],
  ['續戰(調息、岐黃)', ['tr_breath', 'tr_medic']],
  ['光環(鼓行、撫循)', ['tr_drum', 'tr_soothe']],
  ['謀略(運籌、養銳)', ['tr_plan', 'tr_rest']],
];

const MODE = process.argv[4] ?? 'all';
console.log(`玩家對玩家模擬:兩支組成相同的 5 人戰隊,等級 ${LEVELS.join('、')},每格 ${TRIALS} 次`);

if (MODE === 'all' || MODE === 'base') {
  console.log('\nA 隊帶的東西 | A 隊勝率(對同等級、什麼都不帶的 B 隊)');
  for (const [name, kit] of KITS) console.log(`${name} | ${pct(winRate(kit))}`);

  console.log('\n等級換算:A 隊全疊,B 隊什麼都不帶但等級比較高');
  const full: Kit = { traits: ['tr_wall', 'tr_charge'], chain: 0.2 };
  for (const gap of [0, 1, 2, 3]) console.log(`B 隊高 ${gap} 級 | A 隊勝率 ${pct(winRate(full, gap))}`);
  console.log('\n對照:兩隊都不帶,B 隊等級比較高');
  for (const gap of [1, 2]) console.log(`B 隊高 ${gap} 級 | A 隊勝率 ${pct(winRate({}, gap))}`);
}

if (MODE === 'all' || MODE === 'mix') {
  // 只算上三角與對角線;下三角用 1 − x(兩邊輪流先手,所以近似對稱)。對角線是同流派對打,應該接近 50%。
  const n = BUILDS.length;
  const m: number[][] = Array.from({ length: n }, () => Array<number>(n).fill(0));
  for (let i = 0; i < n; i++)
    for (let j = i; j < n; j++) {
      m[i]![j] = winRate({ traits: BUILDS[i]![1] }, 0, { traits: BUILDS[j]![1] });
      if (j > i) m[j]![i] = 1 - m[i]![j]!;
    }
  console.log('\n流派對流派(同等級,不含連鎖):列是 A 隊,欄是 B 隊,數字是 A 隊勝率');
  console.log(`A \\ B | ${BUILDS.map(([name]) => name.slice(0, 2)).join(' | ')} | 對其他流派平均 | 對不帶的`);
  for (let i = 0; i < n; i++) {
    const others = m[i]!.filter((_, j) => j !== i);
    console.log(`${BUILDS[i]![0]} | ${m[i]!.map(pct).join(' | ')} | ${pct(mean(others))} | ${pct(winRate({ traits: BUILDS[i]![1] }))}`);
  }
}

if (MODE === 'all' || MODE === 'team') {
  // 隊員順序:武(虎)、武(先)、防、弓、醫。
  const FAST = ['tr_swift', 'tr_charge'];
  const BOTH = ['tr_wall', 'tr_charge'];
  const HOLD = ['tr_wall', 'tr_steady'];
  const LAST = ['tr_breath', 'tr_medic'];
  const AURA = ['tr_drum', 'tr_soothe'];
  const pure = (b: string[]): Kit => ({ traits: b });
  const row = (name: string, kit: Kit) => console.log(`${name} | ${pct(winRate(kit))} | ${pct(winRate(kit, 0, pure(BOTH)))} | ${pct(winRate(kit, 0, pure(FAST)))}`);
  const head = '隊伍 | 對不帶的 | 對純攻守 | 對純快攻';

  console.log('\n隊內混搭一:幾個人帶快攻(其餘帶攻守)');
  console.log(head);
  for (let n = 0; n <= 5; n++) row(`${n} 人快攻、${5 - n} 人攻守`, { per: Array.from({ length: 5 }, (_, k) => (k < n ? FAST : BOTH)) });

  console.log('\n隊內混搭二:只有一個人帶快攻(其餘攻守),誰帶最有用');
  console.log(head);
  ['武(第一名)', '武(第二名)', '防', '弓', '醫'].forEach((who, i) => row(`只有${who}帶快攻`, { per: Array.from({ length: 5 }, (_, k) => (k === i ? FAST : BOTH)) }));

  console.log('\n隊內混搭三:光環只讓一個人帶');
  console.log(head);
  row('五人快攻(對照)', pure(FAST));
  row('四人快攻,醫帶光環', { per: [FAST, FAST, FAST, FAST, AURA] });
  row('四人快攻,防帶光環', { per: [FAST, FAST, AURA, FAST, FAST] });
  row('四人快攻,醫帶鼓行、輕捷', { per: [FAST, FAST, FAST, FAST, ['tr_drum', 'tr_swift']] });
  row('五人攻守(對照)', pure(BOTH));
  row('四人攻守,醫帶光環', { per: [BOTH, BOTH, BOTH, BOTH, AURA] });
  row('五人光環(對照)', pure(AURA));

  console.log('\n隊內混搭四:按職責分配');
  console.log(head);
  row('武武弓快攻,防全守,醫續戰', { per: [FAST, FAST, HOLD, FAST, LAST] });
  row('武武弓快攻,防全守,醫光環', { per: [FAST, FAST, HOLD, FAST, AURA] });
  row('武武弓攻守,防全守,醫續戰', { per: [BOTH, BOTH, HOLD, BOTH, LAST] });
  row('武武快攻,防弓全守,醫光環', { per: [FAST, FAST, HOLD, HOLD, AURA] });
  row('五人各帶不同(快攻、全攻、全守、收割、續戰)', { per: [FAST, ['tr_charge', 'tr_keen'], HOLD, ['tr_pursue', 'tr_stand'], LAST] });

  const best: Kit = { per: [FAST, FAST, FAST, FAST, AURA], chain: 0.2 };
  console.log('\n目前找到最強的混搭(四人快攻、醫帶光環)加上連鎖 20%');
  console.log(head);
  row('四人快攻,醫帶光環,連鎖 20%', best);
  for (const gap of [1, 2]) console.log(`對不帶但高 ${gap} 級的 | ${pct(winRate(best, gap))}`);
}
