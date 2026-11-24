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
import { balance as baseCfg, skillById, traitById } from '@sgz/data';

/** MAGIC_ARMOR=0.8:試別的「法術吃多少護甲」 */
const cfg = {
  ...baseCfg,
  skills: { ...baseCfg.skills, magicArmor: Number(process.env.MAGIC_ARMOR ?? baseCfg.skills.magicArmor) },
  // INIT_JITTER=0.15:試別的先攻隨機量
  party: { ...baseCfg.party, initiativeJitter: Number(process.env.INIT_JITTER ?? baseCfg.party.initiativeJitter) },
};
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
  /** 隊內混搭:第 k 名隊員各自裝的特技(有給就蓋過 traits)。可以直接給效果,用來試還沒定案的數值 */
  per?: Array<Array<string | TraitFx>>;
  /** 第 k 名隊員的職業(預設是五種代表職業) */
  comp?: string[];
  /** 禁用的技能(找出是哪個技能造成差距用) */
  ban?: string[];
}

const fxOf = (x: string | TraitFx): TraitFx => (typeof x === 'string' ? traitById.get(x)!.fx : x);

function team(L: number, t: number, kit: Kit, side: string): PartyUnit[] | null {
  const snaps = atLevel(L);
  if (snaps.length < 5) return null;
  const fx: TraitFx = mergeFx((kit.traits ?? []).map((id) => traitById.get(id)!.fx));
  return Array.from({ length: 5 }, (_, k) => {
    const s = snaps[(t + k * 3) % snaps.length]!;
    let u = skilledPlayer(toPartyUnit(buildPlayerCombatant({ name: `${side}${k}`, level: L, trained: s.trained, equipped: s.equipped }, cfg), 'dps', 'weakest'), L, (kit.comp ?? ARCHETYPES)[k % 5]!);
    if (kit.ban) u = { ...u, skills: (u.skills ?? []).filter((x) => !kit.ban!.includes(x)), tactics: (u.tactics ?? []).filter((x) => !kit.ban!.includes(x.skill)) };
    if (k < (kit.members ?? 5)) {
      u = applyTraits(u, kit.per ? mergeFx((kit.per[k] ?? []).map(fxOf)) : fx);
      if (kit.chain) u = { ...u, schools: [{ id: 'sim', chance: kit.chain }] };
    }
    return u;
  });
}

/** A 隊(帶 kit)對 B 隊(不帶,等級高 gap 級)的平均勝率。兩邊輪流當先手方,抵消座位的差別。 */
function winRate(kit: Kit, gap = 0, other: Kit = {}, levels: number[] = LEVELS): number {
  const rates: number[] = [];
  for (const L of levels) {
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

// 隊員順序(五種代表職業):虎衛(坦)、先登(近戰輸出)、陰陽師(法術輸出)、神射(遠程輸出)、太醫(治療)。
const WHO = ['虎衛', '先登', '陰陽師', '神射', '太醫'];
const FAST = ['tr_swift', 'tr_charge'];
const BOTH = ['tr_wall', 'tr_charge'];
const HOLD = ['tr_wall', 'tr_steady'];
const LAST = ['tr_breath', 'tr_medic'];
const AURA = ['tr_drum', 'tr_soothe'];
const pure = (b: string[]): Kit => ({ traits: b });
const BEST: Kit = { per: [FAST, FAST, FAST, FAST, AURA] };
const head = '隊伍 | 對不帶的 | 對純攻守 | 對純快攻';
const row = (name: string, kit: Kit) => console.log(`${name} | ${pct(winRate(kit))} | ${pct(winRate(kit, 0, pure(BOTH)))} | ${pct(winRate(kit, 0, pure(FAST)))}`);

if (MODE === 'all' || MODE === 'team') {
  console.log('\n隊內混搭一:幾個人帶快攻(其餘帶攻守)');
  console.log(head);
  for (let n = 0; n <= 5; n++) row(`${n} 人快攻、${5 - n} 人攻守`, { per: Array.from({ length: 5 }, (_, k) => (k < n ? FAST : BOTH)) });

  console.log('\n隊內混搭二:只有一個人帶快攻(其餘攻守),誰帶最有用');
  console.log(head);
  WHO.forEach((who, i) => row(`只有${who}帶快攻`, { per: Array.from({ length: 5 }, (_, k) => (k === i ? FAST : BOTH)) }));

  console.log('\n隊內混搭三:光環只讓一個人帶(其餘四人快攻)');
  console.log(head);
  row('五人快攻(對照)', pure(FAST));
  WHO.forEach((who, i) => row(`${who}帶光環`, { per: Array.from({ length: 5 }, (_, k) => (k === i ? AURA : FAST)) }));
  row('太醫帶鼓行、輕捷', { per: [FAST, FAST, FAST, FAST, ['tr_drum', 'tr_swift']] });
  row('太醫帶撫循、輕捷', { per: [FAST, FAST, FAST, FAST, ['tr_soothe', 'tr_swift']] });
  row('五人攻守(對照)', pure(BOTH));
  row('四人攻守,太醫帶光環', { per: [BOTH, BOTH, BOTH, BOTH, AURA] });
  row('五人光環(對照)', pure(AURA));

  console.log('\n隊內混搭四:按職責分配');
  console.log(head);
  row('虎衛全守,三名輸出快攻,太醫續戰', { per: [HOLD, FAST, FAST, FAST, LAST] });
  row('虎衛全守,三名輸出快攻,太醫光環', { per: [HOLD, FAST, FAST, FAST, AURA] });
  row('虎衛全守,三名輸出攻守,太醫續戰', { per: [HOLD, BOTH, BOTH, BOTH, LAST] });
  row('虎衛全守,先登神射快攻,陰陽師謀略,太醫光環', { per: [HOLD, FAST, ['tr_plan', 'tr_rest'], FAST, AURA] });
  row('五人各帶不同(全守、快攻、全攻、收割、續戰)', { per: [HOLD, FAST, ['tr_charge', 'tr_keen'], ['tr_pursue', 'tr_stand'], LAST] });

  const best: Kit = { ...BEST, chain: 0.2 };
  console.log('\n目前找到最強的混搭(四人快攻、太醫帶光環)加上連鎖 20%');
  console.log(head);
  row('四人快攻,太醫帶光環,連鎖 20%', best);
  for (const gap of [1, 2]) console.log(`對不帶但高 ${gap} 級的 | ${pct(winRate(best, gap))}`);
}

if (MODE === 'all' || MODE === 'more') {
  console.log('\n補量一:撫循的護甲光環改成別的數值(四人快攻,太醫帶鼓行與撫循)');
  console.log(head);
  for (const v of [0.12, 0.1, 0.08, 0.06, 0]) row(`撫循 ${Math.round(v * 100)}%`, { per: [FAST, FAST, FAST, FAST, ['tr_drum', { allyArmor: v }]] });
  console.log('鼓行的傷害光環改成別的數值(撫循維持 12%)');
  for (const v of [0.04, 0.02, 0]) row(`鼓行 ${Math.round(v * 100)}%`, { per: [FAST, FAST, FAST, FAST, [{ allyDmg: v }, 'tr_soothe']] });

  const top: Array<[string, Kit]> = [['快攻', pure(FAST)], ['攻守', pure(BOTH)], ['全攻', pure(['tr_charge', 'tr_keen'])], ['續戰', pure(LAST)], ['全守', pure(HOLD)], ['最強混搭', BEST]];
  console.log('\n補量二:各等級分開看(對同等級、不帶的)');
  console.log(`流派 | ${LEVELS.map((L) => `Lv.${L}`).join(' | ')}`);
  for (const [name, kit] of top) console.log(`${name} | ${LEVELS.map((L) => pct(winRate(kit, 0, {}, [L]))).join(' | ')}`);
  console.log('對照:兩隊都不帶');
  console.log(`對照 | ${LEVELS.map((L) => pct(winRate({}, 0, {}, [L]))).join(' | ')}`);

  console.log('\n補量三:對手高 1 級時,流派的排名');
  console.log('流派 | 對高 1 級、不帶的 | 對高 1 級、純攻守 | 對高 1 級、純快攻');
  for (const [name, kit] of top) console.log(`${name} | ${pct(winRate(kit, 1))} | ${pct(winRate(kit, 1, pure(BOTH)))} | ${pct(winRate(kit, 1, pure(FAST)))}`);

  console.log('\n補量四:兩隊都是混搭(A 隊對 B 隊)');
  const mixes: Array<[string, Kit]> = [
    ['四人快攻,太醫光環', BEST],
    ['四人攻守,太醫光環', { per: [BOTH, BOTH, BOTH, BOTH, AURA] }],
    ['虎衛全守,三名輸出快攻,太醫光環', { per: [HOLD, FAST, FAST, FAST, AURA] }],
    ['虎衛全守,三名輸出快攻,太醫續戰', { per: [HOLD, FAST, FAST, FAST, LAST] }],
    ['四人全攻,太醫光環', { per: [['tr_charge', 'tr_keen'], ['tr_charge', 'tr_keen'], ['tr_charge', 'tr_keen'], ['tr_charge', 'tr_keen'], AURA] }],
  ];
  console.log(`A \\ B | ${mixes.map((_, i) => `(${i + 1})`).join(' | ')}`);
  mixes.forEach(([name, a], i) => console.log(`(${i + 1}) ${name} | ${mixes.map(([, b]) => pct(winRate(a, 0, b))).join(' | ')}`));

  console.log('\n補量五:職業組成不同(兩隊組成相同)');
  console.log('組成 | 兩隊都不帶 | 五人快攻對不帶 | 四人快攻加最後一人光環,對不帶 | 同上,對五人快攻 | 五人攻守對五人快攻');
  const comps: Array<[string, string[]]> = [
    ['代表組成(虎衛、先登、陰陽師、神射、太醫)', ARCHETYPES],
    ['沒有治療(虎衛、先登、陰陽師、神射、刺客)', ['wu_hu', 'wu_xian', 'fang_yin', 'gong_shen', 'gong_ci']],
    ['兩名治療(虎衛、先登、神射、五斗米道、太醫)', ['wu_hu', 'wu_xian', 'gong_shen', 'yi_dao', 'yi_tai']],
    ['沒有坦(破陣、先登、陰陽師、神射、太醫)', ['wu_po', 'wu_xian', 'fang_yin', 'gong_shen', 'yi_tai']],
    ['全輸出(破陣、先登、巫蠱、遊俠、刺客)', ['wu_po', 'wu_xian', 'fang_gu', 'gong_xia', 'gong_ci']],
    ['輔助多(虎衛、陰陽師、道士、五斗米道、太醫)', ['wu_hu', 'fang_yin', 'fang_dao', 'yi_dao', 'yi_tai']],
  ];
  for (const [name, comp] of comps) {
    const c = (k: Kit): Kit => ({ ...k, comp });
    console.log(`${name} | ${pct(winRate(c({}), 0, c({})))} | ${pct(winRate(c(pure(FAST)), 0, c({})))} | ${pct(winRate(c(BEST), 0, c({})))} | ${pct(winRate(c(BEST), 0, c(pure(FAST))))} | ${pct(winRate(c(pure(BOTH)), 0, c(pure(FAST))))}`);
  }

  console.log('\n補量六:兩隊職業組成不同(列是 A 隊,欄是 B 隊)');
  for (const [title, kit] of [['兩隊都不帶特技', {} as Kit], ['兩隊都是四人快攻、最後一人光環', BEST]] as Array<[string, Kit]>) {
    console.log(title);
    console.log(`A \ B | ${comps.map((_, i) => `(${i + 1})`).join(' | ')} | 對其他組成平均`);
    const m = comps.map(([, ca], i) => comps.map(([, cb], j) => (j < i ? NaN : winRate({ ...kit, comp: ca }, 0, { ...kit, comp: cb }))));
    for (let i = 0; i < comps.length; i++) for (let j = 0; j < i; j++) m[i]![j] = 1 - m[j]![i]!;
    comps.forEach(([name], i) => console.log(`(${i + 1}) ${name.split('(')[0]} | ${m[i]!.map(pct).join(' | ')} | ${pct(mean(m[i]!.filter((_, j) => j !== i)))}`));
  }
}

if (MODE === 'class') {
  // 職業的相對價值:固定四人(虎衛、先登、神射、太醫),第五人換成各職業,對上「第五人是先登」的隊伍。
  const ALL = ['wu_hu', 'wu_xian', 'wu_po', 'fang_yin', 'fang_dao', 'fang_gu', 'yi_tai', 'yi_dao', 'gong_shen', 'gong_xia', 'gong_ci'];
  const core = ['wu_hu', 'wu_xian', 'gong_shen', 'yi_tai'];
  const ref = [...core, 'wu_xian'];
  console.log('\n職業的相對價值:虎衛、先登、神射、太醫 + 第五人,對上第五人是先登的隊伍(兩隊都不帶特技)');
  console.log(`第五人 | ${LEVELS.map((L) => `Lv.${L}`).join(' | ')} | 平均`);
  for (const c of ALL) {
    const per = LEVELS.map((L) => winRate({ comp: [...core, c] }, 0, { comp: ref }, [L]));
    console.log(`${c} | ${per.map(pct).join(' | ')} | ${pct(mean(per))}`);
  }

  console.log('\n是哪個技能:第五人是陰陽師或道士,禁掉一個技能後對「第五人是先登」的勝率');
  const bans: Array<[string, string[]]> = [['不禁', []], ['火計', ['f1']], ['烈焰', ['f2']], ['冰錐', ['f3']], ['雷擊', ['f4']], ['回氣', ['f5']], ['天火', ['y1']], ['連環雷', ['y2']], ['火計+烈焰+連環雷(所有範圍法術)', ['f1', 'f2', 'y2']], ['靈符', ['d1']], ['護身符', ['d2']], ['靈符+護身符', ['d1', 'd2']]];
  console.log('禁用 | 陰陽師 | 道士');
  for (const [name, ban] of bans) console.log(`${name} | ${pct(winRate({ comp: [...core, 'fang_yin'], ban }, 0, { comp: ref }))} | ${pct(winRate({ comp: [...core, 'fang_dao'], ban }, 0, { comp: ref }))}`);
  console.log('道士各等級:' + bans.filter(([n]) => ['不禁', '靈符', '靈符+護身符', '回氣'].includes(n)).map(([n, ban]) => `${n} ${LEVELS.map((L) => pct(winRate({ comp: [...core, 'fang_dao'], ban }, 0, { comp: ref }, [L]))).join('/')}`).join(';'));
}
