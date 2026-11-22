/**
 * 戰鬥與成長模擬。固定種子,可重現。
 *   npm run simulate              → 勝率表 + 成長曲線
 *   npm run simulate -- 5000      → 指定每格場數
 *
 * 假設:每場戰鬥開始時生命回滿(忽略生命回復的限制),
 * 只檢查「打得過嗎」與「升級要打幾場」。生命限制由遊戲內的計時器處理。
 */
import {
  addExp,
  buildEnemyCombatant,
  buildPlayerCombatant,
  computeRewards,
  createRng,
  generateItem,
  rollLoot,
  runCombat,
  trainCost,
  trainCap,
  ATTRS,
  type Attr,
  type AttrRecord,
  type Equipped,
  type Item,
  type Slot,
} from '@sgz/core';
import { affixes, balance as cfg, enemies, itemTemplates, starterWeaponTemplateId } from '@sgz/data';

const N = Number(process.argv[2] ?? 1000);

function score(item: Item): number {
  const attrSum = Object.values(item.attrs).reduce((a, b) => a + (b ?? 0), 0);
  return (item.minDamage + item.maxDamage) / 2 + item.armor + attrSum * 2 + item.crit * 200 + item.block * 100;
}

function starterWeapon(): Item {
  const t = itemTemplates.find((x) => x.id === starterWeaponTemplateId)!;
  return generateItem(createRng(1), cfg, affixes, { id: 'start', template: t, itemLevel: 1, rarity: 'common', forceMods: 0 });
}

function winRate(
  level: number,
  trained: AttrRecord,
  equipped: Equipped,
  enemyId: string,
  enemyLevel: number,
  n: number,
  seed0: number,
) {
  const def = enemies.find((e) => e.id === enemyId)!;
  const player = buildPlayerCombatant({ name: 'p', level, trained, equipped }, cfg);
  const enemy = buildEnemyCombatant(def, enemyLevel, cfg);
  let wins = 0;
  let lost = 0;
  let rounds = 0;
  for (let i = 0; i < n; i++) {
    const r = runCombat({ seed: seed0 + i, attacker: player, defender: enemy, config: cfg });
    if (r.winner === 'a') wins++;
    lost += (player.maxHp - r.finalHp.a) / player.maxHp;
    rounds += r.rounds;
  }
  return { win: wins / n, hpLost: lost / n, rounds: rounds / n };
}

function progression(maxLevel: number, minWin: number, seed: number) {
  const rng = createRng(seed);
  let level = 1;
  let exp = 0;
  let gold = cfg.start.gold;
  const trained: AttrRecord = { str: 0, dex: 0, agi: 0, con: 0, cha: 0, int: 0 };
  const equipped: Equipped = { weapon: starterWeapon() };
  let fights = 0;
  let fightsAtLevel = 0;
  let idc = 0;
  const log: Array<{ level: number; fights: number; gold: number; trainedSum: number }> = [];

  while (level < maxLevel && fights < 20000) {
    // 先把錢花在訓練:一直買到買不起為止,永遠買最便宜的一項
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

    // 挑勝率夠高的最強敵人
    const unlocked = enemies.filter((e) => level >= e.unlockLevel);
    let best: { id: string; lv: number } | null = null;
    for (const e of unlocked) {
      const lv = Math.min(e.levelMax, Math.max(e.levelMin, level));
      const wr = winRate(level, trained, equipped, e.id, lv, 60, 1000 + fights);
      if (wr.win >= minWin) best = { id: e.id, lv };
    }
    if (!best) best = { id: unlocked[0]!.id, lv: unlocked[0]!.levelMin };
    const def = enemies.find((e) => e.id === best!.id)!;
    const enemyLevel = rng.int(def.levelMin, def.levelMax);

    const player = buildPlayerCombatant({ name: 'p', level, trained, equipped }, cfg);
    const enemy = buildEnemyCombatant(def, enemyLevel, cfg);
    const res = runCombat({ seed: rng.int(1, 2 ** 31), attacker: player, defender: enemy, config: cfg });
    fights++;
    fightsAtLevel++;
    if (res.winner === 'a') {
      const rw = computeRewards(rng, cfg, def, enemyLevel, level);
      gold += rw.gold;
      const g = addExp(level, exp, rw.exp, cfg);
      level = g.level;
      exp = g.exp;
      const drop = rollLoot(rng, cfg, def, enemyLevel, itemTemplates, affixes, () => `d${idc++}`);
      if (drop && level >= drop.levelReq) {
        const cur = equipped[drop.slot as Slot];
        if (!cur || score(drop) > score(cur)) equipped[drop.slot as Slot] = drop;
        else gold += drop.sellValue;
      } else if (drop) gold += drop.sellValue;
      if (g.levelsGained > 0) {
        log.push({ level, fights: fightsAtLevel, gold, trainedSum: ATTRS.reduce((s, a) => s + trained[a], 0) });
        fightsAtLevel = 0;
      }
    }
  }
  return { log, fights, level };
}

console.log(`=== 勝率表(每格 ${N} 場,固定種子)===`);
console.log('玩家六項屬性各訓練 1.4 × 等級 點,穿同等級的凡品武器、胸甲、頭盔、盾牌。');
const rows: string[] = [];
for (const lv of [1, 3, 5, 7, 9, 12]) {
  const trained: AttrRecord = { str: 0, dex: 0, agi: 0, con: 0, cha: 0, int: 0 };
  const per = Math.floor(lv * 1.4);
  for (const a of ATTRS) trained[a] = per;
  const equipped: Equipped = {};
  const wpn = itemTemplates.filter((t) => t.slot === 'weapon' && lv >= t.minLevel && lv <= t.maxLevel)[0]!;
  equipped.weapon = generateItem(createRng(lv), cfg, affixes, { id: 'w', template: wpn, itemLevel: lv, rarity: 'common', forceMods: 0 });
  for (const slot of ['chest', 'helmet', 'shield'] as const) {
    const t = itemTemplates.filter((x) => x.slot === slot && lv >= x.minLevel && lv <= x.maxLevel)[0];
    if (t) equipped[slot] = generateItem(createRng(lv + 7), cfg, affixes, { id: slot, template: t, itemLevel: lv, rarity: 'common', forceMods: 0 });
  }
  for (const e of enemies) {
    if (lv < e.unlockLevel - 1) continue;
    const elv = Math.min(e.levelMax, Math.max(e.levelMin, lv));
    const r = winRate(lv, trained, equipped, e.id, elv, N, 5000);
    rows.push(`玩家 ${String(lv).padStart(2)} 級 vs ${e.name}(${String(elv).padStart(2)} 級)  勝率 ${(r.win * 100).toFixed(0).padStart(3)}%  平均損血 ${(r.hpLost * 100).toFixed(0).padStart(3)}%  回合 ${r.rounds.toFixed(1)}`);
  }
}
console.log(rows.join('\n'));

console.log('\n=== 成長曲線(貪心策略:先訓練、挑勝率 ≥70% 的最強敵人)===');
const p = progression(15, 0.7, 42);
console.log(`到 ${p.level} 級共 ${p.fights} 場`);
for (const l of p.log) console.log(`升到 ${String(l.level).padStart(2)} 級:本級打了 ${String(l.fights).padStart(3)} 場,持有金 ${String(l.gold).padStart(5)},已訓練總點數 ${l.trainedSum}`);
