/**
 * 招牌特技平衡模擬:同一支 5 人戰隊,帶特技與不帶特技,對同等級 NPC 替身的勝率差多少。
 *
 *   npm run traits              預設:12 個種子,每格 200 次
 *   npm run traits -- 24 400
 *
 * 目標(可傳授的特技,玩家 35 級後最多裝 2 個):
 * - 全隊每人各裝同一個特技:平均勝率的提升不超過 12 個百分點。
 * - 全隊每人各裝最強的兩個:不超過 20 個百分點。
 * 獨門特技只列出來參考(玩家學不到,第三期才會經由門生進入隊伍)。
 */
process.env.MAX_LEVEL ??= '32';
const lib = await import('./lib');
import { applyTraits, buildMercenaryUnit, buildPlayerCombatant, createRng, mergeFx, runPartyCombat, toPartyUnit, type Equipped, type Mercenary, type PartyUnit, type Role, type TraitFx } from '@sgz/core';
import { balance as cfg, skillById, traits } from '@sgz/data';
import type { Snapshot } from './lib';
import { ARCHETYPES, skilledMerc, skilledPlayer } from './skilled';

const { growth, mean, pct } = lib;
const SEEDS = Number(process.argv[2] ?? 12);
const TRIALS = Number(process.argv[3] ?? 200);
const LEVELS = [18, 22, 26, 30];
const NPC_ROLES: Role[] = ['tank', 'dps', 'healer', 'dps', 'support'];
const G = { hp: 1.05, dmg: 1.05, armor: 1.2 };

function npcTeam(level: number): PartyUnit[] {
  return NPC_ROLES.slice(0, 4).map((role, i) => {
    const m: Mercenary = { id: `n${i}`, name: `NPC${i}`, role, level, exp: 0, priority: 'weakest', grade: 'A' };
    const b = buildMercenaryUnit(m, {} as Equipped, cfg);
    return skilledMerc({ ...b, maxHp: Math.round(b.maxHp * G.hp), hp: Math.round(b.maxHp * G.hp), minDamage: Math.round(b.minDamage * G.dmg), maxDamage: Math.round(b.maxDamage * G.dmg), armor: Math.round(b.armor * G.armor) }, role);
  });
}

const runs = Array.from({ length: SEEDS }, (_, i) => growth(i + 1));
const atLevel = (L: number) => runs.map((r) => r.find((s) => s.level === L)).filter((s): s is Snapshot => !!s);

/** 對 4 人替身(勢力戰裡 NPC 小隊的實際人數)的平均勝率。 */
function winRate(fx: TraitFx): number {
  const rates: number[] = [];
  for (const L of LEVELS) {
    const snaps = atLevel(L);
    if (snaps.length < 5) continue;
    let wins = 0;
    for (let t = 0; t < TRIALS; t++) {
      const rng = createRng(4242 + L * 31 + t * 7);
      const picks = Array.from({ length: 5 }, (_, k) => snaps[(t + k * 3) % snaps.length]!);
      const team = picks.map((s, k) =>
        applyTraits(skilledPlayer(toPartyUnit(buildPlayerCombatant({ name: `p${k}`, level: L, trained: s.trained, equipped: s.equipped }, cfg), 'dps', 'weakest'), L, ARCHETYPES[k % ARCHETYPES.length]!), fx),
      );
      if (runPartyCombat({ seed: rng.int(1, 2 ** 31 - 1), allies: team, enemies: npcTeam(L), config: cfg, skillTable: skillById }).winner === 'a') wins++;
    }
    rates.push(wins / TRIALS);
  }
  return mean(rates);
}

const base = winRate({});
console.log(`招牌特技模擬:5 人玩家戰隊對 4 人 NPC 替身,等級 ${LEVELS.join('、')},每格 ${TRIALS} 次`);
console.log(`不帶特技的平均勝率:${pct(base)}\n`);
const pp = (v: number) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}`;

console.log('特技 | 類型 | 勝率 | 差距(百分點)');
const single: Array<{ id: string; name: string; delta: number; fx: TraitFx; teachable: boolean }> = [];
for (const t of traits) {
  const r = winRate(t.fx);
  single.push({ id: t.id, name: t.name, delta: r - base, fx: t.fx, teachable: t.teachable });
  console.log(`${t.name.padEnd(6, ' ')} | ${t.teachable ? '可傳授' : '獨門  '} | ${pct(r)} | ${pp(r - base)}`);
}

const teach = single.filter((s) => s.teachable).sort((a, b) => b.delta - a.delta);
const top = teach.slice(0, 4);
let worstPair = { names: '', delta: -1 };
for (let i = 0; i < top.length; i++) {
  for (let j = i + 1; j < top.length; j++) {
    const d = winRate(mergeFx([top[i]!.fx, top[j]!.fx])) - base;
    console.log(`${top[i]!.name} + ${top[j]!.name}:${pp(d)}`);
    if (d > worstPair.delta) worstPair = { names: `${top[i]!.name} + ${top[j]!.name}`, delta: d };
  }
}

console.log('\n=== 驗收 ===');
const maxSingle = teach[0]!;
const ok1 = maxSingle.delta <= 0.12;
const ok2 = worstPair.delta <= 0.2;
const ok3 = teach.every((s) => s.delta >= -0.02);
console.log(`${ok1 ? '✓' : '✗'} 單一可傳授特技的提升 ≤ 12 點:最高是「${maxSingle.name}」${pp(maxSingle.delta)}`);
console.log(`${ok2 ? '✓' : '✗'} 兩個可傳授特技的提升 ≤ 20 點:最高是「${worstPair.names}」${pp(worstPair.delta)}`);
console.log(`${ok3 ? '✓' : '✗'} 沒有特技讓隊伍變弱(差距 ≥ −2 點)`);
if (!(ok1 && ok2 && ok3)) process.exitCode = 1;
