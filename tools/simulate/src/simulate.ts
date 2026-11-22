/**
 * 戰鬥與成長模擬。固定種子,可重現。
 *
 *   npm run simulate                 預設:24 個種子,每格 100 場
 *   npm run simulate -- 40 200       種子數、每格場數
 *
 * 做法:先用「貪心玩家」跑出真實的成長過程(花錢訓練、挑勝得了的敵人、穿掉落的裝備),
 * 在每個等級截取玩家的狀態,再拿這些狀態去打各種敵人,統計勝率、損血、回合數。
 * 這比用假設的「平均玩家」準得多,因為裝備與屬性的缺口都是真實累積出來的。
 *
 * 假設:每場戰鬥開始時生命回滿(只看打不打得過);生命回復另外用「每小時可打幾場」估算。
 */
import {
  ATTRS,
  addExp,
  buildEnemyCombatant,
  buildPlayerCombatant,
  computeRewards,
  createRng,
  generateItem,
  generateStock,
  itemPrice,
  consumablePrice,
  hpPerHour,
  rollLoot,
  runCombat,
  trainCap,
  trainCost,
  type Attr,
  type AttrRecord,
  type Equipped,
  type EnemyDef,
  type Item,
  type Slot,
} from '@sgz/core';
import { affixes, balance as cfg, enemies, itemTemplates, starterWeaponTemplateId } from '@sgz/data';
import { FUND_SHARE, MAX_LEVEL, POTIONS, POTION_SHARE, SHOP, STATS, growth, mean, median, pct, std, winStats, type Snapshot } from './lib';

const SEEDS = Number(process.argv[2] ?? 24);
const N = Number(process.argv[3] ?? 100);

console.log(`模擬設定:${SEEDS} 個種子的貪心玩家,每格 ${N} 場,滿血開打。`);
const runs = Array.from({ length: SEEDS }, (_, i) => growth(i + 1));

console.log(`商店:${SHOP ? `開(收入的 ${FUND_SHARE * 100}% 存成裝備基金)` : '關'};藥品:${POTIONS ? `開(${POTION_SHARE * 100}% 的損血用藥補)` : '關'}`);
{
  const tot = STATS.reduce((a, b) => ({ gear: a.gear + b.gearSpent, potion: a.potion + b.potionSpent, income: a.income + b.income }), { gear: 0, potion: 0, income: 0 });
  console.log(`收入花費(全部種子合計,不含訓練):出征收入 ${tot.income.toLocaleString()};買裝備 ${tot.gear.toLocaleString()}(${((tot.gear / tot.income) * 100).toFixed(0)}%);買藥 ${tot.potion.toLocaleString()}(${((tot.potion / tot.income) * 100).toFixed(0)}%)`);
}
const atLevel = (L: number) => runs.map((r) => r.find((s) => s.level === L)).filter((s): s is Snapshot => !!s);
const LEVELS = Array.from({ length: MAX_LEVEL }, (_, i) => i + 1);

interface Row { L: number; loLost: number; same: number; lo: number; hi: number; boss: number; hpLost: number; rounds: number; timeouts: number }
const rows: Row[] = [];
const sameByLevel: Array<[number, number]> = [];

for (let L = 1; L <= MAX_LEVEL; L++) {
  const snaps = atLevel(L);
  if (snaps.length === 0) continue;
  const agg = (def: EnemyDef) => {
    const parts = snaps.map((s, i) => winStats(L, s.trained, s.equipped, def, N, 500000 + i * 1000 + L));
    return {
      win: mean(parts.map((p) => p.win)),
      hpLost: mean(parts.map((p) => p.hpLost)),
      rounds: mean(parts.map((p) => p.rounds)),
      timeouts: mean(parts.map((p) => p.timeouts)),
    };
  };
  const same = agg(std(L));
  sameByLevel.push([L, same.win]);
  if (!LEVELS.includes(L)) continue;
  const lo = agg(std(Math.max(1, L - 3)));
  const hi = agg(std(L + 3));
  const boss = agg(std(L, 'boss'));
  rows.push({ L, loLost: lo.hpLost, same: same.win, lo: lo.win, hi: hi.win, boss: boss.win, hpLost: same.hpLost, rounds: same.rounds, timeouts: same.timeouts });
}

console.log('\n=== 校準表:玩家等級 L 的貪心玩家 vs 標準敵人 ===');
console.log('等級 | 同級勝率 | 低3級 | 高3級 | 同級首領 | 同級損血 | 回合 | 超時');
for (const r of rows) {
  console.log(
    `${String(r.L).padStart(4)} | ${pct(r.same)}     | ${pct(r.lo)} | ${pct(r.hi)} | ${pct(r.boss)}     | ${pct(r.hpLost)}     | ${r.rounds.toFixed(1).padStart(4)} | ${pct(r.timeouts)}`,
  );
}

console.log('\n=== 數值對照:貪心玩家(中位數) vs 同級標準敵人 ===');
console.log('等級 | 玩家:生命 屬性均值 傷害均值 護甲 | 敵人:生命 屬性均值 傷害均值 護甲');
for (const L of LEVELS) {
  const snaps = atLevel(L);
  if (!snaps.length) continue;
  const ps = snaps.map((s) => buildPlayerCombatant({ name: 'p', level: L, trained: s.trained, equipped: s.equipped }, cfg));
  const m = (f: (c: (typeof ps)[number]) => number) => median(ps.map(f));
  const e = buildEnemyCombatant(std(L), L, cfg);
  const attrMean = (c: { attrs: AttrRecord }) => ATTRS.reduce((t, k) => t + c.attrs[k], 0) / 6;
  console.log(
    `${String(L).padStart(4)} | ${String(m((c) => c.maxHp)).padStart(5)} ${m(attrMean).toFixed(0).padStart(5)} ${m((c) => (c.minDamage + c.maxDamage) / 2).toFixed(0).padStart(5)} ${String(m((c) => c.armor)).padStart(4)}   | ${String(e.maxHp).padStart(5)} ${attrMean(e).toFixed(0).padStart(5)} ${((e.minDamage + e.maxDamage) / 2).toFixed(0).padStart(5)} ${String(e.armor).padStart(4)}`,
  );
}

// 驗收標準
// 只驗 2–20 級:階段 1 的裝備範本只到 25 級,21 級以後玩家裝備跟不上,不代表平衡問題。
// 單一等級受掉落運氣影響,所以「平均值落在目標範圍內」且「至少 70% 的等級落在放寬 12 個百分點的範圍內」才算過。
console.log('\n=== 驗收(2–20 級)===');
const check = (name: string, ok: boolean, detail: string) => console.log(`${ok ? '✓' : '✗'} ${name}:${detail}`);
const band = (name: string, vals: number[], lo: number, hi: number) => {
  const avg = mean(vals);
  const near = vals.filter((v) => v >= lo - 0.12 && v <= hi + 0.12).length;
  const strict = vals.filter((v) => v >= lo && v <= hi).length;
  check(name, avg >= lo && avg <= hi && near / vals.length >= 0.7, `平均 ${pct(avg)},${strict}/${vals.length} 個等級在範圍內,${near}/${vals.length} 在放寬範圍內`);
};
const R = rows.filter((r) => r.L >= 2 && r.L <= 20);
band('同級一般敵人勝率 70–85%', sameByLevel.filter(([L]) => L >= 2 && L <= 20).map(([, w]) => w), 0.7, 0.85);
band('同級首領勝率 40–60%', R.map((r) => r.boss), 0.4, 0.6);
band('低 3 級敵人勝率 ≥90%', R.map((r) => r.lo), 0.9, 1);
band('高 3 級敵人勝率 ≤40%', R.map((r) => r.hi), 0, 0.4);
let maxJump = 0;
let jumpAt = 0;
const sl = sameByLevel.filter(([L]) => L <= 20);
for (let i = 1; i < sl.length; i++) {
  const d = Math.abs(sl[i]![1] - sl[i - 1]![1]);
  if (d > maxJump) { maxJump = d; jumpAt = sl[i]![0]; }
}
check('相鄰等級勝率落差 ≤15 個百分點', maxJump <= 0.15, `最大落差 ${(maxJump * 100).toFixed(0)} 點(在 ${jumpAt} 級)`);
check('平均回合數 5–15', R.every((r) => r.rounds >= 5 && r.rounds <= 15), `${Math.min(...R.map((r) => r.rounds)).toFixed(1)} – ${Math.max(...R.map((r) => r.rounds)).toFixed(1)}`);
const toMax = Math.max(...rows.map((r) => r.timeouts));
check('回合上限觸發率 <1%', toMax < 0.01, `最高 ${(toMax * 100).toFixed(2)}%`);

// 升級速度
console.log('\n=== 升級速度(貪心玩家,中位數)===');
const fightsPerLevel: Array<[number, number]> = [];
for (let L = 2; L <= MAX_LEVEL; L++) {
  const xs = runs.map((r) => {
    const a = r.find((s) => s.level === L - 1);
    const b = r.find((s) => s.level === L);
    return a && b ? b.fights - a.fights : NaN;
  }).filter((x) => !Number.isNaN(x));
  if (xs.length) fightsPerLevel.push([L, median(xs)]);
}
console.log(fightsPerLevel.map(([L, f]) => `${L}級:${f}場`).join('  '));

// 生命經濟:一小時能打幾場同級敵人
console.log('\n=== 生命經濟(同級敵人)===');
console.log('等級 | 同級損血 | 低3級損血 | 每小時回復 | 同級每小時可打 | 低3級每小時可打 | 滿血可連打(同級/低3級)');
for (const r of rows.filter((x) => [3, 7, 12, 18, 24].includes(x.L))) {
  const s = atLevel(r.L)[0]!;
  const p = buildPlayerCombatant({ name: 'p', level: r.L, trained: s.trained, equipped: s.equipped }, cfg);
  const perHour = hpPerHour(p.maxHp, p.attrs.int, cfg) / p.maxHp;
  console.log(`${String(r.L).padStart(4)} | ${pct(r.hpLost)}     | ${pct(r.loLost)}      | ${pct(perHour)}       | ${(perHour / Math.max(0.01, r.hpLost)).toFixed(1).padStart(6)}         | ${(perHour / Math.max(0.01, r.loLost)).toFixed(1).padStart(6)}          | ${(1 / Math.max(0.01, r.hpLost)).toFixed(1)} / ${(1 / Math.max(0.01, r.loLost)).toFixed(1)} 場`);
}
console.log(`出征點數每小時回復 ${(60 / cfg.points.expedition.regenMinutes * cfg.gameSpeed).toFixed(0)} 點。`);

// 真實敵人
console.log('\n=== 真實敵人(玩家為「剛解鎖該敵人時」與「解鎖後 3 級」的貪心玩家,滿血)===');
for (const e of enemies) {
  for (const L of [e.unlockLevel, e.unlockLevel + 3]) {
    const snaps = atLevel(L);
    if (!snaps.length) continue;
    const lv = Math.min(e.levelMax, Math.max(e.levelMin, L));
    const d = { ...e, levelMin: lv, levelMax: lv };
    const parts = snaps.map((s, i) => winStats(L, s.trained, s.equipped, d, N, 900000 + i * 1000));
    console.log(`${e.name.padEnd(5, '　')} Lv.${String(lv).padStart(2)} vs 玩家 ${String(L).padStart(2)} 級:勝率 ${pct(mean(parts.map((p) => p.win)))}  損血 ${pct(mean(parts.map((p) => p.hpLost)))}  回合 ${mean(parts.map((p) => p.rounds)).toFixed(1)}`);
  }
}
