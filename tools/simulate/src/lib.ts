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

export const STATS: Array<{ gearSpent: number; potionSpent: number; income: number; fights: number }> = [];
export const SHOP = process.env.NO_SHOP !== '1';
export const FUND_SHARE = Number(process.env.FUND_SHARE ?? 0.35);
export const POTIONS = process.env.NO_POTIONS !== '1';
export const POTION_SHARE = Number(process.env.POTION_SHARE ?? 0.5);
export const MAX_LEVEL = Number(process.env.MAX_LEVEL ?? 24); // 預設驗到 24 級;關隘校準用 MAX_LEVEL=32

/** 校準用的標準敵人:任何等級都能產生,兵種係數全為 1。 */
export function std(level: number, kind: 'normal' | 'boss' = 'normal'): EnemyDef {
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

export function score(item: Item): number {
  const attrSum = Object.values(item.attrs).reduce((a, b) => a + (b ?? 0), 0);
  return (item.minDamage + item.maxDamage) / 2 + item.armor + attrSum * 2 + item.crit * 200 + item.block * 100;
}

export function starterWeapon(): Item {
  const t = itemTemplates.find((x) => x.id === starterWeaponTemplateId)!;
  return generateItem(createRng(1), cfg, affixes, { id: 'start', template: t, itemLevel: 1, rarity: 'common', forceMods: 0 });
}

export interface Snapshot {
  level: number;
  trained: AttrRecord;
  equipped: Equipped;
  fights: number;
  gold: number;
}

export function winStats(level: number, trained: AttrRecord, equipped: Equipped, def: EnemyDef, n: number, seed0: number) {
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
export function growth(seed: number): Snapshot[] {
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

export const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
export const pct = (v: number) => `${(v * 100).toFixed(0).padStart(3)}%`;
export const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)]! : NaN;
};

