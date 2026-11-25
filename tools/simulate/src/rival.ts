/**
 * 宿敵對決的勝率:不同等級的玩家(沒有裝備、屬性照等級練到一半)對上不同等級的人物,
 * 鬥志從 0 累積到上限時各有多少勝算,以及平均要對決幾場才能了結。
 * 用法:npm run rival -w @sgz/simulate
 */
import { ATTRS, buildPlayerCombatant, rivalResolve, runCombat, sparOpponent, type AttrRecord, type Combatant } from '@sgz/core';
import { balance as cfg } from '@sgz/data';

const N = 1500;
const R = cfg.relations.rival;

function player(level: number): Combatant {
  const trained = Object.fromEntries(ATTRS.map((a) => [a, Math.floor(level / 2)])) as AttrRecord;
  return buildPlayerCombatant({ name: '玩家', level, trained, equipped: {}, temporary: {} as AttrRecord }, cfg);
}

function winRate(level: number, figureLevel: number, losses: number): number {
  const base = player(level);
  const res = rivalResolve(losses, cfg);
  const up = (v: number) => Math.max(1, Math.round(v * (1 + res)));
  const mine: Combatant = { ...base, maxHp: up(base.maxHp), hp: up(base.maxHp), minDamage: up(base.minDamage), maxDamage: up(base.maxDamage) };
  const opp = sparOpponent(base, '宿敵', figureLevel, level, cfg).combatant;
  let wins = 0;
  for (let i = 0; i < N; i++) if (runCombat({ seed: 31_000 + i, attacker: mine, defender: opp, config: cfg }).winner === 'a') wins++;
  return wins / N;
}

/** 從零開始,期望要對決幾場才贏滿(用各敗場數的勝率做馬可夫鏈的蒙地卡羅)。 */
function duelsToSettle(rates: number[]): number {
  let total = 0;
  const runs = 4000;
  let s = 12345;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let k = 0; k < runs; k++) {
    let wins = 0;
    let losses = 0;
    let n = 0;
    while (wins < R.winsNeeded && n < 500) {
      n++;
      if (rnd() < rates[Math.min(losses, rates.length - 1)]!) wins++;
      else losses++;
    }
    total += n;
  }
  return total / runs;
}

const maxLosses = Math.ceil(R.resolveMax / R.resolvePerLoss);
console.log(`宿敵對決勝率(每格 ${N} 場;鬥志每敗 +${R.resolvePerLoss * 100}%,上限 +${R.resolveMax * 100}%;贏 ${R.winsNeeded} 場了結)`);
console.log(['玩家等級', '人物等級', '倍率', ...Array.from({ length: maxLosses + 1 }, (_, i) => `敗${i}場`), '平均幾場了結'].join('\t'));
for (const [lv, fl] of [[10, 38], [14, 42], [20, 46], [30, 42], [30, 55], [40, 46], [45, 42]] as Array<[number, number]>) {
  const rates = Array.from({ length: maxLosses + 1 }, (_, i) => winRate(lv, fl, i));
  const ratio = sparOpponent(player(lv), 'x', fl, lv, cfg).ratio;
  console.log([lv, fl, ratio.toFixed(2), ...rates.map((r) => `${Math.round(r * 100)}%`), duelsToSettle(rates).toFixed(1)].join('\t'));
}
