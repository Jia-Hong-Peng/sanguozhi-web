/**
 * 公會戰平衡模擬:一支由貪心玩家組成的 5 人戰隊,對上同等級的 NPC 公會替身。
 *
 *   npm run guildwar              預設:12 個種子,每格 60 次
 *   npm run guildwar -- 24 100
 *
 * 目標:同等級的 5 人戰隊,對 4 人 NPC 替身的平均勝率落在 40–75%(練手但不躺贏);每一格在 15–95%。
 * 沒有 GEAR 時用 balance.guildWar.npcGear,也可以 GEAR=hp,dmg,armor 試別的係數。
 */
process.env.MAX_LEVEL ??= '32';
const lib = await import('./lib');
import { applyTraits, mergeFx, buildMercenaryUnit, buildPlayerCombatant, createRng, runPartyCombat, toPartyUnit, type Equipped, type Mercenary, type PartyUnit, type Role } from '@sgz/core';
import { balance as cfg, skillById, traitById } from '@sgz/data';
import type { Snapshot } from './lib';
import { ARCHETYPES, skilledMerc, skilledPlayer } from './skilled';

const { growth, mean, pct } = lib;
const SEEDS = Number(process.argv[2] ?? 12);
const TRIALS = Number(process.argv[3] ?? 60);
const NPC_ROLES: Role[] = ['tank', 'dps', 'healer', 'dps', 'support'];
const [gh, gd, ga] = (process.env.GEAR ?? '').split(',').map(Number);
const G = process.env.GEAR ? { hp: gh!, dmg: gd!, armor: ga! } : cfg.guildWar.npcGear;

function npcTeam(level: number, size: number): PartyUnit[] {
  return NPC_ROLES.slice(0, size).map((role, i) => {
    const m: Mercenary = { id: `n${i}`, name: `NPC${i}`, role, level, exp: 0, priority: 'weakest', grade: 'A' };
    const b = buildMercenaryUnit(m, {} as Equipped, cfg);
    return skilledMerc({ ...b, maxHp: Math.round(b.maxHp * G.hp), hp: Math.round(b.maxHp * G.hp), minDamage: Math.round(b.minDamage * G.dmg), maxDamage: Math.round(b.maxDamage * G.dmg), armor: Math.round(b.armor * G.armor) }, role);
  });
}

const runs = Array.from({ length: SEEDS }, (_, i) => growth(i + 1));
const atLevel = (L: number) => runs.map((r) => r.find((s) => s.level === L)).filter((s): s is Snapshot => !!s);

console.log(`公會戰模擬:5 人玩家戰隊(依預設戰術用技能)對 ${'NPC 替身(4 人)'},每格 ${TRIALS} 次`);
console.log('等級 | 勝率(對 4 人替身) | 勝率(對 5 人替身)');
const rates: number[] = [];
for (const L of [10, 14, 18, 22, 26, 30]) {
  const snaps = atLevel(L);
  if (snaps.length < 5) continue;
  const row: number[] = [];
  for (const size of [4, 5]) {
    const wins: number[] = [];
    for (let t = 0; t < TRIALS; t++) {
      const rng = createRng(777 + L * 31 + t * 7 + size);
      const picks = Array.from({ length: 5 }, (_, k) => snaps[(t + k * 3) % snaps.length]!);
      const team = picks.map((s, k) => skilledPlayer(toPartyUnit(buildPlayerCombatant({ name: `p${k}`, level: L, trained: s.trained, equipped: s.equipped }, cfg), 'dps', 'weakest'), L, ARCHETYPES[k % ARCHETYPES.length]!));
      // PTRAITS=<特技 id,…>:每名玩家都裝這些招牌特技
      if (process.env.PTRAITS) for (let k = 0; k < team.length; k++) team[k] = applyTraits(team[k]!, mergeFx(process.env.PTRAITS.split(',').map((id) => traitById.get(id)!.fx)));
      // CHAIN=<機率>:全隊同門,用來量連鎖對勝率的影響
      if (process.env.CHAIN) for (let k = 0; k < team.length; k++) team[k] = { ...team[k]!, schools: [{ id: 'sim', chance: Number(process.env.CHAIN) }] };
      const r = runPartyCombat({ seed: rng.int(1, 2 ** 31 - 1), allies: team, enemies: npcTeam(L, size), config: cfg, skillTable: skillById });
      wins.push(r.winner === 'a' ? 1 : 0);
    }
    row.push(mean(wins));
  }
  rates.push(row[0]!); // 驗收只看 4 人替身(NPC 公會實際上就是 4 人),5 人只當對照
  console.log(`${String(L).padStart(3)} | ${pct(row[0]!)} | ${pct(row[1]!)}`);
}

console.log('\n=== 驗收 ===');
const avg = mean(rates);
const ok = rates.every((r) => r >= 0.15 && r <= 0.95) && avg >= 0.4 && avg <= 0.75;
console.log(`${ok ? '✓' : '✗'} 平均勝率 40–75%、每一格在 15–95%:平均 ${pct(avg)}`);
