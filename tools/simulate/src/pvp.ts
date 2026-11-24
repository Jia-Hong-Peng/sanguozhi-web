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
}

function team(L: number, t: number, kit: Kit, side: string): PartyUnit[] | null {
  const snaps = atLevel(L);
  if (snaps.length < 5) return null;
  const fx: TraitFx = mergeFx((kit.traits ?? []).map((id) => traitById.get(id)!.fx));
  return Array.from({ length: 5 }, (_, k) => {
    const s = snaps[(t + k * 3) % snaps.length]!;
    let u = skilledPlayer(toPartyUnit(buildPlayerCombatant({ name: `${side}${k}`, level: L, trained: s.trained, equipped: s.equipped }, cfg), 'dps', 'weakest'), L, ARCHETYPES[k % ARCHETYPES.length]!);
    if (k < (kit.members ?? 5)) {
      u = applyTraits(u, fx);
      if (kit.chain) u = { ...u, schools: [{ id: 'sim', chance: kit.chain }] };
    }
    return u;
  });
}

/** A 隊(帶 kit)對 B 隊(不帶,等級高 gap 級)的平均勝率。兩邊輪流當先手方,抵消座位的差別。 */
function winRate(kit: Kit, gap = 0): number {
  const rates: number[] = [];
  for (const L of LEVELS) {
    let wins = 0;
    let n = 0;
    for (let t = 0; t < TRIALS; t++) {
      const a = team(L, t, kit, 'a');
      const b = team(L + gap, t, {}, 'b');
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
  ['5 人裡只有 2 人全疊', { traits: ['tr_wall', 'tr_charge'], chain: 0.2, members: 2 }],
  ['5 人裡只有 1 人帶兩個特技', { traits: ['tr_wall', 'tr_charge'], members: 1 }],
];

console.log(`玩家對玩家模擬:兩支組成相同的 5 人戰隊,等級 ${LEVELS.join('、')},每格 ${TRIALS} 次`);
console.log('\nA 隊帶的東西 | A 隊勝率(對同等級、什麼都不帶的 B 隊)');
for (const [name, kit] of KITS) console.log(`${name} | ${pct(winRate(kit))}`);

console.log('\n等級換算:A 隊全疊,B 隊什麼都不帶但等級比較高');
const full: Kit = { traits: ['tr_wall', 'tr_charge'], chain: 0.2 };
for (const gap of [0, 1, 2, 3]) console.log(`B 隊高 ${gap} 級 | A 隊勝率 ${pct(winRate(full, gap))}`);
console.log('\n對照:兩隊都不帶,B 隊等級比較高');
for (const gap of [1, 2]) console.log(`B 隊高 ${gap} 級 | A 隊勝率 ${pct(winRate({}, gap))}`);
