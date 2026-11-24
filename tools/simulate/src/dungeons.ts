/**
 * 關隘(隊伍副本)平衡模擬。固定種子,可重現。
 *
 *   npm run dungeons                 預設:12 個種子,每格 60 次
 *   npm run dungeons -- 24 100       種子數、每格次數
 *
 * 做法:用 simulate.ts 的貪心玩家在各等級的狀態,配上 4 名部將(盾兵、猛將、軍醫、軍師),
 * 照伺服器的規則連打 5 關(生命不回復、倒下的部將以 25% 生命被救起、輸了就結束),統計通關率。
 * 比較三種隊伍:沒有部將(單人)、部將沒穿裝備、部將穿了同等級的良品裝備。
 */
process.env.MAX_LEVEL ??= '44';
// 預設就是遊戲現在的樣子:部將會用技能、玩家有職業。LEGACY=1 可以回到沒有兵法的舊版,SKILLS=<職業 id> 指定玩家職業
if (process.env.LEGACY !== '1') process.env.SKILLS ??= 'mix';
const lib = await import('./lib');
import {
  applyTraits,
  mergeFx,
  buildEnemyUnit,
  buildMercenaryUnit,
  rollGrade, GRADES,
  buildPlayerCombatant,
  createRng,
  generateItem,
  runPartyCombat,
  toPartyUnit,
  type Equipped,
  type Item,
  type Mercenary,
  type PartyUnit,
  type Role,
  type Slot,
} from '@sgz/core';
import { affixes, balance as cfg, dungeons, itemTemplates, skillById, traitById, trialById } from '@sgz/data';
import type { Snapshot } from './lib';
import { ARCHETYPES, skilledMerc, skilledPlayer } from './skilled';

const { growth, mean, pct } = lib;
const SEEDS = Number(process.argv[2] ?? 12);
const TRIALS = Number(process.argv[3] ?? 60);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

type Mode = 'solo' | 'naked' | 'geared';
const ROLES: Role[] = ['tank', 'dps', 'healer', 'support'];

function gear(level: number, rarity: 'common' | 'uncommon', seed: number): Equipped {
  const out: Equipped = {};
  const rng = createRng(seed);
  for (const slot of ['weapon', 'chest', 'helmet', 'shield'] as Slot[]) {
    const pool = itemTemplates.filter((t) => t.slot === slot && !t.unique && level >= t.minLevel && level <= t.maxLevel);
    if (pool.length === 0) continue;
    out[slot] = generateItem(rng, cfg, affixes, { id: `g${slot}${seed}`, template: pool.reduce((m, t) => (t.power > m.power ? t : m)), itemLevel: level, rarity }) as Item;
  }
  return out;
}

/** 兵法模式(環境變數 SKILLS):玩家有職業並依預設戰術用技能,部將依等級學會技能。
 *  SKILLS=<職業 id> 指定職業;SKILLS=mix 輪流用幾種代表性職業。 */
/** GRADEW=55,33,10,2:部將資質照這組權重抽(庸才、良才、英才、奇才),用來比較酒館、自己帶、名師帶 */
const GRADEW = process.env.GRADEW ? process.env.GRADEW.split(',').map(Number) : null;
/** PARTY=dps,dps,healer,support:帶哪四種職位的部將(預設四種各一)。用來看「玩家自己是坦或治療時,改帶別的部將」 */
const PARTY_ROLES = (process.env.PARTY ? process.env.PARTY.split(',') : [...ROLES]) as Array<(typeof ROLES)[number]>;
const TRIAL = process.env.TRIAL ? trialById.get(process.env.TRIAL)! : null;
const ASSIST = process.env.ASSIST ? process.env.ASSIST.split(':') : null;
const classFor = (seed: number) => (process.env.SKILLS === 'mix' ? ARCHETYPES[seed % ARCHETYPES.length]! : process.env.SKILLS!);

function runDungeon(dIdx: number, playerLevel: number, snap: Snapshot, mode: Mode, seed: number) {
  const d = dungeons[dIdx]!;
  const rng = createRng(seed);
  const runLevel = clamp(playerLevel, d.minLevel, d.minLevel + cfg.dungeon.levelSpan);
  const mercs: Mercenary[] = mode === 'solo' ? [] : PARTY_ROLES.map((role, n) => ({ id: `${role}${n}`, name: role, role, level: Math.max(1, playerLevel - 1), exp: 0, priority: role === 'dps' ? 'weakest' : 'random', ...(GRADEW ? { grade: createRng(seed * 31 + role.length).weighted(GRADES, (g) => GRADEW[GRADES.indexOf(g)]!) } : process.env.GRADES ? { grade: rollGrade(createRng(seed * 31 + role.length)) } : {}) }));
  const eq = (m: Mercenary): Equipped => (mode === 'geared' ? gear(m.level, 'uncommon', seed + m.role.length) : {});
  const player = buildPlayerCombatant({ name: 'p', level: playerLevel, trained: snap.trained, equipped: snap.equipped }, cfg);
  let playerHp = player.maxHp;
  let mercHp = mercs.map((m) => buildMercenaryUnit(m, eq(m), cfg).maxHp);
  let cleared = 0;
  let bossWon = false;
  for (let i = 0; i < d.stages.length; i++) {
    const stage = d.stages[i]!;
    const lv = runLevel + stage.levelOffset;
    const SK = !!process.env.SKILLS;
    const allies: PartyUnit[] = [SK && process.env.NO_PLAYER_SK !== '1' ? skilledPlayer(toPartyUnit(player, 'dps', 'weakest', playerHp), playerLevel, classFor(seed)) : toPartyUnit(player, 'dps', 'weakest', playerHp)];
    mercs.forEach((m, k) => {
      // ASSIST=<職位>[:<資質>[:<特技 id>]]:把這個職位的部將換成助陣的名將——等級和玩家相同、沒有裝備但乘上 assist.gear、帶指定的特技
      if (ASSIST && ASSIST[0] === m.role) {
        const fig: Mercenary = { ...m, level: playerLevel, grade: (ASSIST[1] ?? 'S') as Mercenary['grade'] };
        const b = buildMercenaryUnit(fig, {}, cfg);
        const G = cfg.assist.gear;
        const maxHp = Math.round(b.maxHp * G.hp);
        if (i === 0) mercHp[k] = maxHp;
        let u: PartyUnit = { ...b, maxHp, hp: Math.min(maxHp, mercHp[k]!), minDamage: Math.round(b.minDamage * G.dmg), maxDamage: Math.round(b.maxDamage * G.dmg), armor: Math.round(b.armor * G.armor) };
        u = SK ? skilledMerc(u, m.role) : u;
        const t = ASSIST[2] ? traitById.get(ASSIST[2]) : undefined;
        allies.push(t ? applyTraits(u, t.fx) : u);
        return;
      }
      const u = buildMercenaryUnit(m, eq(m), cfg, mercHp[k]);
      allies.push(SK && process.env.NO_MERC_SK !== '1' && process.env.NO_ROLE !== m.role ? skilledMerc(u, m.role) : u);
    });
    const baseEnemies = stage.enemies.map((x) => buildEnemyUnit({ name: x.name, role: x.role, hp: x.hp, dmg: x.dmg, armor: x.armor, attrs: x.attrs, ability: x.ability, priority: x.priority }, lv, cfg, d.power * (cfg.dungeon.tiers[Number(process.env.TIER ?? 0)]?.power ?? 1)));
    // TRIAL=<試煉 id>:敵人套上每週試煉的倍率
    const enemies = TRIAL ? baseEnemies.map((u) => ({ ...u, maxHp: Math.round(u.maxHp * TRIAL.hp), hp: Math.round(u.maxHp * TRIAL.hp), minDamage: Math.max(1, Math.round(u.minDamage * TRIAL.dmg)), maxDamage: Math.max(1, Math.round(u.maxDamage * TRIAL.dmg)) })) : baseEnemies;
    // PTRAITS=<特技 id,…>:玩家裝這些招牌特技;MTRAITS=<id,…>:部將依序各帶一個(- 代表沒有,不夠就輪流)
    if (process.env.PTRAITS) allies[0] = applyTraits(allies[0]!, mergeFx(process.env.PTRAITS.split(',').map((id) => traitById.get(id)!.fx)));
    if (process.env.MTRAITS) {
      const ids = process.env.MTRAITS.split(',');
      for (let k = 1; k < allies.length; k++) {
        const t = traitById.get(ids[(k - 1) % ids.length]!);
        if (t) allies[k] = applyTraits(allies[k]!, t.fx);
      }
    }
    // CHAIN=<機率>:全隊同門(最有利於連鎖的情況),用來量連鎖對通關率的影響
    if (process.env.CHAIN) for (let k = 0; k < allies.length; k++) allies[k] = { ...allies[k]!, schools: [{ id: 'sim', chance: Number(process.env.CHAIN) }] };
    const res = runPartyCombat({ seed: rng.int(1, 2 ** 31 - 1), allies, enemies, config: cfg, skillTable: skillById });
    if (res.winner !== 'a') break;
    cleared++;
    if (stage.boss) bossWon = true;
    playerHp = Math.max(1, res.finalHp.a[0]!);
    mercHp = mercs.map((_, k) => {
      const after = res.finalHp.a[k + 1]!;
      return after > 0 ? after : Math.max(1, Math.floor(allies[k + 1]!.maxHp * cfg.dungeon.reviveHpPct));
    });
  }
  return { cleared, bossWon, total: d.stages.length };
}

console.log(`關隘模擬:${SEEDS} 個種子的貪心玩家,每格 ${TRIALS} 次,5 關連打。`);
const runs = Array.from({ length: SEEDS }, (_, i) => growth(i + 1));
const atLevel = (L: number) => runs.map((r) => r.find((s) => s.level === L)).filter((s): s is Snapshot => !!s);

const results: Array<{ dungeon: string; rel: number; mode: Mode; clear: number; stages: number }> = [];
for (let di = 0; di < dungeons.length; di++) {
  const d = dungeons[di]!;
  console.log(`\n=== ${d.name}(最低 ${d.minLevel} 級)===`);
  console.log('玩家等級 | 單人通關 | 部將裸裝 通關 / 平均關數 | 部將穿裝 通關 / 平均關數');
  for (let rel = 0; rel <= 8; rel += 2) {
    const L = d.minLevel + rel;
    const snaps = atLevel(L);
    if (snaps.length === 0) continue;
    const row: Record<Mode, { clear: number; stages: number }> = { solo: { clear: 0, stages: 0 }, naked: { clear: 0, stages: 0 }, geared: { clear: 0, stages: 0 } };
    for (const mode of ['solo', 'naked', 'geared'] as Mode[]) {
      const cl: number[] = [];
      const st: number[] = [];
      snaps.forEach((s, si) => {
        for (let t = 0; t < TRIALS; t++) {
          const r = runDungeon(di, L, s, mode, 100000 + si * 997 + t * 13 + L);
          cl.push(r.cleared === r.total ? 1 : 0);
          st.push(r.cleared);
        }
      });
      row[mode] = { clear: mean(cl), stages: mean(st) };
      results.push({ dungeon: d.id, rel, mode, clear: row[mode].clear, stages: row[mode].stages });
    }
    console.log(
      `${String(L).padStart(4)}(+${rel}) |  ${pct(row.solo.clear)}   |  ${pct(row.naked.clear)} / ${row.naked.stages.toFixed(1)}   |  ${pct(row.geared.clear)} / ${row.geared.stages.toFixed(1)}`,
    );
  }
}

console.log('\n=== 驗收 ===');
const check = (name: string, ok: boolean, detail: string) => console.log(`${ok ? '✓' : '✗'} ${name}:${detail}`);
const at = (rel: number, mode: Mode) => results.filter((r) => r.rel === rel && r.mode === mode);
const avg = (xs: number[]) => (xs.length ? mean(xs) : NaN);
const geared0 = avg(at(0, 'geared').map((r) => r.clear));
const naked0 = avg(at(0, 'naked').map((r) => r.clear));
const solo0 = avg(at(0, 'solo').map((r) => r.clear));
const geared4 = avg(at(4, 'geared').map((r) => r.clear));
const geared8 = avg(at(8, 'geared').map((r) => r.clear));
check('剛達最低等級、部將穿裝:通關率 45–75%', geared0 >= 0.45 && geared0 <= 0.75, pct(geared0));
check('剛達最低等級、部將沒穿裝備:通關率 <20%(部將一定要裝備)', naked0 < 0.2, pct(naked0));
check('剛達最低等級、單人:通關率 <15%', solo0 < 0.15, pct(solo0));
check('高 4 級、部將穿裝:通關率 ≥85%(超過關隘等級上限後,敵人不再變強)', geared4 >= 0.85, pct(geared4));
check('高 8 級、部將穿裝:通關率 ≥85%', geared8 >= 0.85, pct(geared8));
const mono = ['cao_tomb', 'turban_altar', 'mang_tomb'].every((id) => {
  const xs = [0, 2, 4, 6, 8].map((rel) => results.find((r) => r.dungeon === id && r.rel === rel && r.mode === 'geared')?.clear).filter((x): x is number => x !== undefined);
  return xs.every((x, i) => i === 0 || x >= xs[i - 1]! - 0.15);
});
check('等級越高通關率不明顯下降(容許 15 點誤差)', mono, '');
