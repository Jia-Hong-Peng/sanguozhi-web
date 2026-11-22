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

const STATS: Array<{ gearSpent: number; potionSpent: number; income: number; fights: number }> = [];
const SHOP = process.env.NO_SHOP !== '1';
const FUND_SHARE = Number(process.env.FUND_SHARE ?? 0.35);
const POTIONS = process.env.NO_POTIONS !== '1';
const POTION_SHARE = Number(process.env.POTION_SHARE ?? 0.5);
const SEEDS = Number(process.argv[2] ?? 24);
const N = Number(process.argv[3] ?? 100);
const MAX_LEVEL = 24; // 裝備範本到 25 級

/** 校準用的標準敵人:任何等級都能產生,兵種係數全為 1。 */
function std(level: number, kind: 'normal' | 'boss' = 'normal'): EnemyDef {
  const boss = kind === 'boss';
  return {
    id: boss ? 'std_boss' : 'std',
    name: boss ? '標準首領' : '標準敵人',
    description: '',
    regionId: 'sim',
    levelMin: level,
    levelMax: level,
    unlockLevel: 1,
    tag: '標準',
    mods: boss ? { hp: 1.3, dmg: 1.1, armor: 1.05 } : { hp: 1, dmg: 1, armor: 1 },
    expMult: boss ? 2.5 : 1,
    goldMult: boss ? 3 : 1,
    dropMult: boss ? 2.5 : 1,
    lootBonus: boss ? 2 : 0,
    fame: 1,
    art: 'bandit',
  };
}

function score(item: Item): number {
  const attrSum = Object.values(item.attrs).reduce((a, b) => a + (b ?? 0), 0);
  return (item.minDamage + item.maxDamage) / 2 + item.armor + attrSum * 2 + item.crit * 200 + item.block * 100;
}

function starterWeapon(): Item {
  const t = itemTemplates.find((x) => x.id === starterWeaponTemplateId)!;
  return generateItem(createRng(1), cfg, affixes, { id: 'start', template: t, itemLevel: 1, rarity: 'common', forceMods: 0 });
}

interface Snapshot {
  level: number;
  trained: AttrRecord;
  equipped: Equipped;
  fights: number;
  gold: number;
}

function winStats(level: number, trained: AttrRecord, equipped: Equipped, def: EnemyDef, n: number, seed0: number) {
  const player = buildPlayerCombatant({ name: 'p', level, trained, equipped }, cfg);
  const enemy = buildEnemyCombatant(def, def.levelMin, cfg);
  let wins = 0;
  let lost = 0;
  let rounds = 0;
  let timeouts = 0;
  for (let i = 0; i < n; i++) {
    const r = runCombat({ seed: seed0 + i, attacker: player, defender: enemy, config: cfg });
    if (r.winner === 'a') wins++;
    if (r.timedOut) timeouts++;
    lost += (player.maxHp - r.finalHp.a) / player.maxHp;
    rounds += r.rounds;
  }
  return { win: wins / n, hpLost: lost / n, rounds: rounds / n, timeouts: timeouts / n };
}

const SHOPS: Array<{ slots: Slot[]; size: number }> = [
  { slots: ['weapon'], size: cfg.shop.stockSize.weaponsmith },
  { slots: ['helmet', 'chest', 'gloves', 'boots', 'shield'], size: cfg.shop.stockSize.armorsmith },
  { slots: ['ring', 'amulet'], size: cfg.shop.stockSize.general },
];

/** 逛商店:最多花掉一半的錢,買「提升最多 ÷ 價格」的裝備,舊的賣掉。 */
function visitShops(level: number, gold: number, equipped: Equipped, rng: ReturnType<typeof createRng>, ids: { n: number }) {
  let stock: Item[] = [];
  for (const sh of SHOPS) {
    stock = stock.concat(
      generateStock(rng, cfg, itemTemplates, affixes, { playerLevel: level, levelBonus: 0, slots: sh.slots, size: sh.size }, () => `s${ids.n++}`),
    );
  }
  let spent = 0;
  for (;;) {
    let best: { item: Item; ratio: number } | null = null;
    for (const it of stock) {
      if (it.levelReq > level) continue;
      const cur = equipped[it.slot as Slot];
      const gain = score(it) - (cur ? score(cur) : 0);
      const price = itemPrice(it, cfg);
      if (gain <= 0 || price > gold * 0.5) continue;
      const ratio = gain / price;
      if (!best || ratio > best.ratio) best = { item: it, ratio };
    }
    if (!best) break;
    const price = itemPrice(best.item, cfg);
    gold -= price;
    spent += price;
    const old = equipped[best.item.slot as Slot];
    if (old) gold += old.sellValue;
    equipped[best.item.slot as Slot] = best.item;
    stock = stock.filter((x) => x.id !== best!.item.id);
  }
  return { gold, spent };
}

/** 貪心玩家的成長過程。回傳每個等級開始時的狀態。 */
function growth(seed: number): Snapshot[] {
  const rng = createRng(seed * 7919 + 13);
  let level = 1;
  let exp = 0;
  let gold = cfg.start.gold;
  const trained: AttrRecord = { str: 0, dex: 0, agi: 0, con: 0, cha: 0, int: 0 };
  const equipped: Equipped = { weapon: starterWeapon() };
  let fights = 0;
  let idc = 0;
  const ids = { n: 0 };
  let lastShop = -1;
  let fund = 0; // 裝備基金:每場收入的一部分存起來專門買裝備
  let gearSpent = 0;
  let potionSpent = 0;
  let income = 0;
  const snaps: Snapshot[] = [];
  let lastSnap = 0;

  while (level <= MAX_LEVEL && fights < 6000) {
    // 每升一級、或每 12 場(商店 4 小時進一次貨)逛一次商店
    if (SHOP && (level !== lastShop || fights % 12 === 0)) {
      const v = visitShops(level, fund, equipped, rng, ids);
      fund = v.gold;
      gearSpent += v.spent;
      lastShop = level;
    }
    for (;;) {
      const options = (ATTRS as readonly Attr[])
        .filter((a) => trained[a] < trainCap(level, cfg))
        .sort((a, b) => trained[a] - trained[b]);
      const pick = options[0];
      if (!pick) break;
      const cost = trainCost(trained[pick], cfg);
      if (gold < cost) break;
      gold -= cost;
      trained[pick] += 1;
    }
    if (level !== lastSnap) {
      snaps.push({ level, trained: { ...trained }, equipped: { ...equipped }, fights, gold });
      lastSnap = level;
    }
    if (level >= MAX_LEVEL) break;

    // 挑「打得贏」(≥70%)的最高等級標準敵人,從高到低找
    let chosen = std(Math.max(1, level - 4));
    for (let lv = level + 1; lv >= Math.max(1, level - 4); lv--) {
      const def = std(lv);
      const w = winStats(level, trained, equipped, def, 40, 100000 + fights * 7);
      if (w.win >= 0.7) {
        chosen = def;
        break;
      }
    }
    const lv = chosen.levelMin;
    const player = buildPlayerCombatant({ name: 'p', level, trained, equipped }, cfg);
    const enemy = buildEnemyCombatant(chosen, lv, cfg);
    const res = runCombat({ seed: rng.int(1, 2 ** 31 - 1), attacker: player, defender: enemy, config: cfg });
    fights++;
    // 生命:假設一半靠時間回復、一半靠中型回復藥補(藥回復 60%)
    if (POTIONS) {
      const lostFrac = (player.maxHp - res.finalHp.a) / player.maxHp;
      const price = consumablePrice({ kind: 'heal_medium', name: '', description: '', type: 'heal', size: 'medium' }, level, cfg);
      const cost = Math.min(gold, Math.round((POTION_SHARE * lostFrac / cfg.consumables.heal.medium.pct) * price));
      gold -= cost;
      potionSpent += cost;
    }
    if (res.winner === 'a') {
      const rw = computeRewards(rng, cfg, chosen, lv, level);
      const toFund = SHOP ? Math.round(rw.gold * FUND_SHARE) : 0;
      fund += toFund;
      gold += rw.gold - toFund;
      income += rw.gold;
      const g = addExp(level, exp, rw.exp, cfg);
      level = g.level;
      exp = g.exp;
      const drop = rollLoot(rng, cfg, chosen, lv, itemTemplates, affixes, () => `d${idc++}`);
      if (drop) {
        const cur = equipped[drop.slot as Slot];
        if (level >= drop.levelReq && (!cur || score(drop) > score(cur))) equipped[drop.slot as Slot] = drop;
        else gold += drop.sellValue;
      }
    }
  }
  STATS.push({ gearSpent, potionSpent, income, fights });
  return snaps;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const pct = (v: number) => `${(v * 100).toFixed(0).padStart(3)}%`;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)]! : NaN;
};

console.log(`模擬設定:${SEEDS} 個種子的貪心玩家,每格 ${N} 場,滿血開打。`);
const runs = Array.from({ length: SEEDS }, (_, i) => growth(i + 1));

console.log(`商店:${SHOP ? `開(收入的 ${FUND_SHARE * 100}% 存成裝備基金)` : '關'};藥品:${POTIONS ? `開(${POTION_SHARE * 100}% 的損血用藥補)` : '關'}`);
{
  const tot = STATS.reduce((a, b) => ({ gear: a.gear + b.gearSpent, potion: a.potion + b.potionSpent, income: a.income + b.income }), { gear: 0, potion: 0, income: 0 });
  console.log(`收入花費(全部種子合計,不含訓練):出征收入 ${tot.income.toLocaleString()};買裝備 ${tot.gear.toLocaleString()}(${((tot.gear / tot.income) * 100).toFixed(0)}%);買藥 ${tot.potion.toLocaleString()}(${((tot.potion / tot.income) * 100).toFixed(0)}%)`);
}
const atLevel = (L: number) => runs.map((r) => r.find((s) => s.level === L)).filter((s): s is Snapshot => !!s);
const LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 24];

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
