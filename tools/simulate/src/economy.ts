/**
 * 長期遊玩模擬(行動力、戰功、官階、醫館客棧)。固定種子,可重現。
 *
 *   npm run economy                  預設:60 天,遊戲速度 1,6 個種子
 *   npm run economy -- 90 5 8        天數、遊戲速度、種子數(遊戲速度 5 = 試玩伺服器的設定)
 *
 * 做法:用貪心玩家的成長(simulate.ts 的 growth)算出各等級對標準敵人的勝率與損血,
 * 再用「每小時一步」的時間模擬,讓不同作息(一天上線幾次)與不同取向(出征、關隘、內政、綜合)的玩家
 * 花行動力、回血(自然回復、客棧、醫館)、累積戰功與升級。回答這幾個問題:
 *   1. 行動力、生命誰是瓶頸?客棧(+3 行動力)讓供給多出多少?
 *   2. 各種玩法每點行動力的戰功差多少?升到各官階要幾天?
 *   3. 升級要幾天?金幣淨收入是正是負?
 *
 * 簡化:不模擬裝備與訓練花費(那是 simulate.ts 的範圍)、不模擬部將;關隘用固定的單關勝率;
 * 內政指令每次 1 點行動力、戰功取各指令平均值,忽略金幣與城池資源的限制(所以內政的結果是「上限」)。
 */
import {
  addExp,
  bondGain,
  encounterChance,
  computeRewards,
  createRng,
  expToNext,
  goldPerFight,
  hpPerHour,
  type BalanceConfig,
} from '@sgz/core';
import { balance as base, dungeons as dungeonDefs, encounters as encounterDefs, traits as traitDefs } from '@sgz/data';
import { growth, mean, std, winStats } from './lib';

const DAYS = Number(process.argv[2] ?? 60);
const SPEED = Number(process.argv[3] ?? 1);
const SEEDS = Number(process.argv[4] ?? 6);
const NO_INN = process.env.NO_INN === '1';
const MAXL = Number(process.env.MAX_LEVEL ?? 32);
const MS = Number(process.env.MERIT_SCALE ?? 1); // 戰鬥戰功的倍率(實驗用)
const RS = Number(process.env.RANK_SCALE ?? 1); // 官階門檻的倍率(實驗用)
const CLINIC = Number(process.env.CLINIC ?? base.care.clinicGoldFights);
const mm = base.merit;
const cfg: BalanceConfig = {
  ...base,
  gameSpeed: SPEED,
  care: { ...base.care, clinicGoldFights: CLINIC },
  merit: { ...mm, expeditionWin: mm.expeditionWin * MS, arenaWin: mm.arenaWin * MS, dungeonStageWin: mm.dungeonStageWin * MS, dungeonClear: mm.dungeonClear * MS, bossKill: mm.bossKill * MS, storyQuest: mm.storyQuest * MS },
  strategy: { ...base.strategy, ranks: base.strategy.ranks.map((r) => ({ ...r, contribution: Math.round(r.contribution * RS) })) },
};
const M = cfg.merit;
const rankAt = (c: number) => cfg.strategy.ranks.reduce((n, r, i) => (c >= r.contribution ? i : n), 0);

// ---------------------------------------------------------------- 各等級對標準敵人的勝率與損血(貪心玩家)
const table = new Map<number, { win: number; lost: number }>();
{
  const runs = Array.from({ length: 6 }, (_, i) => growth(i + 1));
  for (let L = 1; L <= MAXL; L++) {
    const snaps = runs.map((r) => r.find((s) => s.level === L)).filter((s) => !!s);
    if (snaps.length === 0) continue;
    const parts = snaps.map((s, i) => winStats(L, s!.trained, s!.equipped, std(L), 60, 700000 + i * 100 + L));
    table.set(L, { win: mean(parts.map((p) => p.win)), lost: mean(parts.map((p) => p.hpLost)) });
  }
}
const fightAt = (L: number) => table.get(Math.min(L, MAXL)) ?? { win: 0.75, lost: 0.4 };

// ---------------------------------------------------------------- 玩家模型
type Style = 'fighter' | 'delver' | 'official' | 'mixed';
interface Habit { name: string; sessions: number }
const HABITS: Habit[] = [
  { name: '輕度(每天 2 次)', sessions: 2 },
  { name: '一般(每天 4 次)', sessions: 4 },
  { name: '重度(每天 8 次)', sessions: 8 },
];
const STYLES: Array<{ id: Style; name: string; share: Record<'exp' | 'dungeon' | 'gov', number> }> = [
  { id: 'fighter', name: '出征為主', share: { exp: 1, dungeon: 0, gov: 0 } },
  { id: 'delver', name: '關隘為主', share: { exp: 0.2, dungeon: 0.8, gov: 0 } },
  { id: 'official', name: '內政為主', share: { exp: 0.2, dungeon: 0, gov: 0.8 } },
  { id: 'mixed', name: '綜合', share: { exp: 0.5, dungeon: 0.25, gov: 0.25 } },
];

const GOV_MERIT = mean(Object.values(cfg.strategy.contribution)); // 各內政指令平均
const DUNGEON_STAGE_WIN = 0.85; // 單關勝率(npm run dungeons 的校準值大致落在這附近)
const DUNGEON_STAGES = 5;
const DUNGEON_STAGE_HP = 0.12; // 每關玩家損失的生命比例(五關共六成)
// 接受試煉時通關的機率相對於平常的比例(BALANCING §32:最低等級 18–26% 對 56%,高 4 級 71–79% 對 91%,取中間)
const TRIAL_CLEAR = 0.6;
// 每次有打仗的上線花在奇策上的玉石:兵書摘要 5 玉石三份、尋寶圖 6 玉石三份,各用一份
const BOON_SESSION_JADE = 5 / 3 + 6 / 3;
const INVITE_JADE = 10; // 催請帖
const CRATE_JADE = 18; // 精華箱
const CRATE_KEEP = 40; // 留這麼多玉石在手上,多的才拿去買精華箱
const CRATE_MAX = 4; // 一週最多買幾箱(再多的精華也用不完)
const DUNGEON_START_HP = 0.8; // 出發前補到這個比例
const DUNGEON_MIN_HP = 0.15; // 低於這個比例就不能再打下一關
const DUNGEON_EXP_MULT = 2.2; // 關隘各關經驗與金幣約為同級出征的倍數(取各關平均)

interface Result {
  levelAt: Record<number, number>;
  rankDay: Array<number | null>;
  merit: number;
  meritPerDay: number;
  apSpent: number;
  apWasted: number;
  apInn: number;
  fights: number;
  fightsBlockedByHp: number;
  goldIn: number;
  goldClinic: number;
  breakdown: { exp: number; arena: number; dungeon: number; gov: number; story: number };
  /** 三國人生的里程碑:第幾天達到(沒達到是 null) */
  mile: Record<string, number | null>;
  /** 累計:勝場、首領、通關關隘、名望、期望發現的可造之材 */
  life: { wins: number; bosses: number; dungeons: number; fame: number; prospects: number };
  /** 玉石收入(整段期間):關隘通關、關隘首次通關、每週試煉、簽到 */
  jade: { clear: number; first: number; trial: number; daily: number; firsts: number; spent: number; invite: number; crate: number };
  /** 交情:各種情況下第幾天到相識、拜師與名師(第 2 階)、知交 */
  bond: Record<string, Array<number | null>>;
}

// ---------------------------------------------------------------- 交情
// 做法:每次上線和目標人物切磋一次(每個遊戲日最多 city.sparDailyMax 次),勝負各半;切磋後有機率遇到見聞(+交情)。
// 用引擎的 bondGain 結算,所以每位人物每個遊戲日的上限、名望門檻都照實際規則。
// 「加行程」是另外每個遊戲日在他所在的城做 4 小時行程(相識之後才有交情),行程結束時也有機率遇到見聞。
// 「劇情任務」是他每 17 天發一個任務(+bonds.story,不受每日上限)。「旅行」是每個遊戲日抵達他所在的城一次:有 encounters.arrive 的機率遇到見聞,其中需要名將的見聞才加交情(用見聞資料裡抵達時的權重比例)。
const BOND_TRACKS: Array<{ key: string; gate: number; activity: boolean; split: number; same?: boolean; story?: boolean; travel?: boolean }> = [
  { key: '良才以下,只切磋', gate: 0, activity: false, split: 1 },
  { key: '良才以下,切磋加行程', gate: 0, activity: true, split: 1 },
  { key: '良才以下,同勢力(×' + base.bonds.sameFactionMult + '),只切磋', gate: 0, activity: false, split: 1, same: true },
  { key: '良才以下,切磋加他發的劇情任務', gate: 0, activity: false, split: 1, story: true },
  { key: '良才以下,只切磋,每個遊戲日旅行到他的城一次(抵達見聞)', gate: 0, activity: false, split: 1, travel: true },
  { key: '良才以下,全部來源(同勢力、行程、劇情任務、抵達見聞)', gate: 0, activity: true, split: 1, same: true, story: true, travel: true },
  { key: '英才(名望 ' + base.bonds.fameGate.A + '),只切磋', gate: base.bonds.fameGate.A, activity: false, split: 1 },
  { key: '奇才(名望 ' + base.bonds.fameGate.S + '),只切磋', gate: base.bonds.fameGate.S, activity: false, split: 1 },
  { key: '同時經營三位(良才以下),只切磋:三位都到', gate: 0, activity: false, split: 3 },
];
const ACTIVITY_HOURS = 4;
// 抵達時的見聞裡,需要名將(會加交情)的佔多少:照見聞資料的權重算
const ARRIVE_POOL = encounterDefs.filter((d) => d.triggers.includes('arrive'));
const ARRIVE_FIGURE_SHARE = ARRIVE_POOL.filter((d) => d.needFigure).reduce((a, d) => a + d.weight, 0) / Math.max(1, ARRIVE_POOL.reduce((a, d) => a + d.weight, 0));

// ---------------------------------------------------------------- 三國人生的里程碑(拜師條件、特技槽、名望門檻、可造之材)
// 簡化:名望只算出征勝(rewards.fameBase)、擂台勝(arena.fameBase)、關隘通關(10 + 5 × 第幾座,取前三座平均 15);
// 首領只算關隘最後一關(野外首領沒有模擬,所以首領數是下限);參戰獲勝沒有模擬,所以可造之材也是下限。
const DUNGEON_FAME = 15;

const MILES: Array<{ key: string; stat: 'wins' | 'bosses' | 'dungeons' | 'fame' | 'level' | 'prospects'; need: number }> = [
  { key: '第一個特技槽', stat: 'level', need: base.traits.slotLevels[0]! },
  { key: '第二個特技槽', stat: 'level', need: base.traits.slotLevels[1]! },
  ...traitDefs.filter((t) => t.teachable && t.need).map((t) => ({ key: `拜師:${t.name}`, stat: t.need!.stat, need: t.need!.count })),
  { key: '結交英才的名望', stat: 'fame' as const, need: base.bonds.fameGate.A },
  { key: '結交奇才的名望', stat: 'fame' as const, need: base.bonds.fameGate.S },
  { key: '第 1 名可造之材(期望值)', stat: 'prospects' as const, need: 1 },
  { key: '第 3 名可造之材(期望值)', stat: 'prospects' as const, need: 3 },
];

function play(habit: Habit, style: (typeof STYLES)[number], seed: number): Result {
  const rng = createRng(seed * 104729 + 7);
  let level = 5;
  let exp = 0;
  let gold = 500;
  let hp = 1; // 比例
  let ap = cfg.points.action.max;
  let merit = 0;
  let enlisted = true; // 玩家一開始就仕官(只看仕官後的戰功)
  let innReadyAt = 0;
  const spent = { exp: 0, dungeon: 0, gov: 0 };
  const res: Result = {
    levelAt: {},
    rankDay: cfg.strategy.ranks.map(() => null),
    merit: 0,
    meritPerDay: 0,
    apSpent: 0,
    apWasted: 0,
    apInn: 0,
    fights: 0,
    fightsBlockedByHp: 0,
    goldIn: 0,
    goldClinic: 0,
    breakdown: { exp: 0, arena: 0, dungeon: 0, gov: 0, story: 0 },
    mile: Object.fromEntries(MILES.map((m) => [m.key, null])),
    life: { wins: 0, bosses: 0, dungeons: 0, fame: 0, prospects: 0 },
    bond: Object.fromEntries(BOND_TRACKS.map((t) => [t.key, [null, null, null]])),
    jade: { clear: 0, first: 0, trial: 0, daily: 0, firsts: 0, spent: 0, invite: 0, crate: 0 },
  };
  const firstCleared = new Set<string>();
  let trialWeek = -1;
  let firstWinDay = -1;
  let firstGovDay = -1;
  const jadeNow = () => res.jade.clear + res.jade.first + res.jade.trial + res.jade.daily + res.jade.firsts - res.jade.spent - res.jade.invite - res.jade.crate;
  let inviteDay = -1;
  let crateWeek = -1;
  const dungeonsBefore = () => life.dungeons;
  const life = res.life;
  const bonds = BOND_TRACKS.map((t) => ({ t, figs: Array.from({ length: t.split }, () => ({ points: 0, day: -1, gain: 0 })), turn: 0 }));
  let sparDay = -1;
  let sparsToday = 0;
  const bondAdd = (f: { points: number; day: number; gain: number }, amount: number, gday: number, same = false, capped = true) => {
    if (f.day !== gday) {
      f.day = gday;
      f.gain = 0;
    }
    const g = bondGain(amount, { sameFaction: same, todayGain: f.gain, points: f.points, capped }, cfg);
    f.points += g;
    if (capped) f.gain += g;
  };
  const apPerHour = (60 / cfg.points.action.regenMinutes) * SPEED;
  const sessionEvery = 24 / habit.sessions;
  const hours = DAYS * 24;
  const innCooldownH = cfg.care.innCooldownMinutes / 60 / SPEED;
  const addMerit = (n: number, kind: keyof Result['breakdown']) => {
    if (!enlisted) return;
    merit += n;
    res.breakdown[kind] += n;
  };
  const reward = (mult: number) => {
    const rw = computeRewards(rng, cfg, std(level), level, level);
    const g = addExp(level, exp, Math.round(rw.exp * mult), cfg);
    level = Math.min(MAXL, g.level);
    exp = g.exp;
    const gg = Math.round(rw.gold * mult);
    gold += gg;
    res.goldIn += gg;
  };
  const discount = () => Math.min(M.discountCap, M.discountPerRank * rankAt(merit));

  for (let h = 0; h < hours; h++) {
    // 時間經過:行動力與生命回復(在「現實一小時」內)
    const before = ap;
    ap = Math.min(cfg.points.action.max, ap + apPerHour);
    res.apWasted += Math.max(0, before + apPerHour - ap);
    hp = Math.min(1, hp + hpPerHour(1, level * 1.5, cfg));

    if (h % Math.max(1, Math.round(sessionEvery)) !== 0) continue;
    // ---- 一次上線
    const winsBefore = life.wins;
    const govBefore = spent.gov;
    const clearsBefore = dungeonsBefore();
    // 簽到的玉石:連續簽到每 jadeEvery 天給一次(假設每天都簽)
    if (h % 24 === 0 && (Math.floor(h / 24) + 1) % cfg.daily.jadeEvery === 0) res.jade.daily += cfg.daily.jadeAmount;
    // 0) 交情:和目標人物切磋一次
    {
      const gday = Math.floor((h * SPEED) / 24);
      if (gday !== sparDay) {
        sparDay = gday;
        sparsToday = 0;
      }
      if (sparsToday < cfg.city.sparDailyMax) {
        sparsToday++;
        const won = rng.chance(0.5);
        const met = rng.chance(encounterChance('spar', 0, cfg));
        const metAct = rng.chance(encounterChance('activity', ACTIVITY_HOURS, cfg));
        const metArrive = sparsToday === 1 && rng.chance(encounterChance('arrive', 0, cfg) * ARRIVE_FIGURE_SHARE);
        for (const b of bonds) {
          if (life.fame < b.t.gate) continue;
          const f = b.figs[b.turn++ % b.figs.length]!;
          bondAdd(f, won ? cfg.bonds.sparWin : cfg.bonds.spar, gday, b.t.same);
          if (met) bondAdd(f, cfg.bonds.encounter, gday, b.t.same);
          if (b.t.travel && metArrive) bondAdd(f, cfg.bonds.encounter, gday, b.t.same);
          if (b.t.activity && f.points >= cfg.bonds.tiers[0]! && sparsToday === 1) {
            bondAdd(f, cfg.bonds.activityPerHour * ACTIVITY_HOURS, gday, b.t.same);
            if (metAct) bondAdd(f, cfg.bonds.encounter, gday, b.t.same);
          }
        }
      }
    }
    // 2) 擂台:每次上線打最多 2 場(70% 勝率),勝利有 1.5 倍獎勵與戰功,敗了冷卻很長就不再打
    for (let k = 0; k < 2; k++) {
      if (hp < 0.4) break;
      const f = fightAt(level);
      const won = rng.chance(Math.min(0.9, f.win - 0.05));
      hp = Math.max(0.05, hp - (won ? f.lost : 0.9));
      if (won) {
        reward(cfg.arena.rewardMult);
        addMerit(M.arenaWin, 'arena');
        life.wins++;
        life.fame += cfg.arena.fameBase;
      } else break;
    }
    const spend = () => {
      let guard = 0;
      while (ap >= 1 && guard++ < 200) {
        const tot = spent.exp + spent.dungeon + spent.gov || 1;
        // 關隘要五關連著打:行動力不夠打完一趟就先不去(留到下次),這次改做別的
        const canDungeon = ap >= cfg.points.dungeonStageCost * DUNGEON_STAGES;
        const want = (['exp', 'dungeon', 'gov'] as const)
          .filter((k) => style.share[k] > 0 && (k !== 'dungeon' || canDungeon || (style.share.exp === 0 && style.share.gov === 0)))
          .sort((a, b) => spent[a] / tot / style.share[a] - spent[b] / tot / style.share[b])[0]!;
        if (want === 'gov') {
          ap -= 1;
          spent.gov += 1;
          res.apSpent += 1;
          addMerit(GOV_MERIT, 'gov');
          continue;
        }
        // 打仗需要生命:不夠就先用醫館補到 60%(要有錢),再不夠就等下次
        if (hp < 0.45) {
          const heal = 0.6 - hp;
          const cost = Math.max(1, Math.round(heal * goldPerFight(level, cfg) * cfg.care.clinicGoldFights * (1 - discount())));
          if (gold >= cost) {
            gold -= cost;
            res.goldClinic += cost;
            hp = 0.6;
          } else {
            res.fightsBlockedByHp++;
            break;
          }
        }
        if (want === 'exp') {
          ap -= 1;
          spent.exp += 1;
          res.apSpent += 1;
          const f = fightAt(level);
          const won = rng.chance(f.win);
          res.fights++;
          hp = Math.max(0.05, hp - (won ? f.lost : 0.9));
          if (won) {
            reward(1);
            addMerit(M.expeditionWin, 'exp');
            life.wins++;
            life.fame += cfg.rewards.fameBase;
          }
        } else {
          // 關隘:每關 3 點行動力,連打到輸或通關。五關要連著打、生命不回復,所以出發前先在醫館補到八成(要有錢)
          if (hp < DUNGEON_START_HP) {
            const cost = Math.max(1, Math.round((DUNGEON_START_HP - hp) * goldPerFight(level, cfg) * cfg.care.clinicGoldFights * (1 - discount())));
            if (gold >= cost) {
              gold -= cost;
              res.goldClinic += cost;
              hp = DUNGEON_START_HP;
            }
          }
          let stage = 0;
          for (; stage < DUNGEON_STAGES; stage++) {
            if (ap < cfg.points.dungeonStageCost) break;
            ap -= cfg.points.dungeonStageCost;
            spent.dungeon += cfg.points.dungeonStageCost;
            res.apSpent += cfg.points.dungeonStageCost;
            // 隊伍戰由部將分擔傷害,玩家每關損血比單挑少;生命太低(約等於遊戲裡的最低生命門檻)就不能再打
            if (hp < DUNGEON_MIN_HP) break;
            hp = Math.max(0.05, hp - DUNGEON_STAGE_HP);
            if (!rng.chance(DUNGEON_STAGE_WIN)) break;
            reward(DUNGEON_EXP_MULT);
            addMerit(M.dungeonStageWin, 'dungeon');
            life.wins++;
            if (stage === DUNGEON_STAGES - 1) {
              // 通關:最後一關是首領
              addMerit(M.dungeonClear + M.bossKill, 'dungeon');
              life.dungeons++;
              life.bosses++;
              // 玉石:打等級到得了的最後一座關隘。每週試煉:這一週還沒過的話,以 TRIAL_CLEAR 的機率算通過(試煉比平常難)
              const open = dungeonDefs.filter((d) => level >= d.minLevel);
              const dd = open.at(-1);
              if (dd) {
                res.jade.clear += dd.reward.jade;
                if (!firstCleared.has(dd.id)) {
                  firstCleared.add(dd.id);
                  res.jade.first += dd.firstClear.jade;
                }
                const wk = Math.floor((h * SPEED) / 24 / cfg.trial.weekDays);
                if (wk !== trialWeek && rng.chance(TRIAL_CLEAR)) {
                  trialWeek = wk;
                  res.jade.trial += cfg.trial.jadeBase + cfg.trial.jadePerDungeon * dungeonDefs.indexOf(dd);
                }
              }
              life.fame += DUNGEON_FAME;
              life.prospects += cfg.prospects.find.dungeon + cfg.prospects.find.boss;
            }
          }
          if (ap < cfg.points.dungeonStageCost && ap >= 1 && style.share.exp === 0 && style.share.gov === 0) break;
        }
      }

    };
    spend();
    // 客棧放在花完行動力之後:家鄉免費、回復 60% 生命與 3 點行動力(冷卻 60 分鐘 ÷ 速度),補到的行動力再花掉
    if (!NO_INN && h >= innReadyAt) {
      hp = Math.min(1, hp + cfg.care.innHealPct);
      const add = Math.min(cfg.care.innApRestore, cfg.points.action.max - ap);
      ap += add;
      res.apInn += add;
      innReadyAt = h + Math.max(1, Math.ceil(innCooldownH));
    }
    spend();
    // 玉石:每個遊戲日的首勝、第一道內政指令
    {
      const gday = Math.floor((h * SPEED) / 24);
      if (life.wins > winsBefore && firstWinDay !== gday) {
        firstWinDay = gday;
        res.jade.firsts += cfg.daily.firstWinJade;
      }
      if (spent.gov > govBefore && firstGovDay !== gday) {
        firstGovDay = gday;
        res.jade.firsts += cfg.daily.firstGovJade;
      }
      // 花玉石:這次上線有打仗,而且手上的玉石夠,就用一份經驗奇策和一份掉寶奇策(各是三份一包的三分之一)
      if (life.wins > winsBefore && jadeNow() >= BOON_SESSION_JADE) res.jade.spent += BOON_SESSION_JADE;
      // 催請帖:有打關隘的那一天買一張(假設有一位知交可以助陣),一個遊戲日最多一張
      if (life.dungeons > clearsBefore && inviteDay !== gday && jadeNow() >= INVITE_JADE) {
        inviteDay = gday;
        res.jade.invite += INVITE_JADE;
      }
      // 精華箱:每週一次,手上的玉石多於 CRATE_KEEP 時買到剩 CRATE_KEEP 為止(最多 CRATE_MAX 箱)
      const wkNow = Math.floor(gday / 7);
      if (wkNow !== crateWeek) {
        crateWeek = wkNow;
        for (let n = 0; n < CRATE_MAX && jadeNow() - CRATE_JADE >= CRATE_KEEP; n++) res.jade.crate += CRATE_JADE;
      }
    }
    // 4) 劇情任務:約每 17 天一個(見 GAME_MECHANICS §25:24 個任務、跨 170–280 年)
    if (h % Math.round(17 * 24) === 0 && h > 0) {
      addMerit(M.storyQuest, 'story');
      for (const b of bonds) if (b.t.story && life.fame >= b.t.gate) bondAdd(b.figs[0]!, cfg.bonds.story, Math.floor((h * SPEED) / 24), b.t.same, false);
    }

    // 記錄
    const day = Math.floor(h / 24) + 1;
    if (h % 24 === 0 && [1, 7, 14, 30, 60, 90].includes(day)) res.levelAt[day] = level;
    for (let i = 0; i < res.rankDay.length; i++) if (res.rankDay[i] === null && rankAt(merit) >= i) res.rankDay[i] = day;
    for (const b of bonds) {
      const low = Math.min(...b.figs.map((f) => f.points));
      cfg.bonds.tiers.forEach((need, i) => {
        if (res.bond[b.t.key]![i] === null && low >= need) res.bond[b.t.key]![i] = day;
      });
    }
    for (const m of MILES) if (res.mile[m.key] === null && (m.stat === 'level' ? level : life[m.stat]) >= m.need) res.mile[m.key] = day;
  }
  res.levelAt[DAYS] = level;
  res.merit = merit;
  res.meritPerDay = merit / DAYS;
  void expToNext;
  return res;
}

// ---------------------------------------------------------------- 報告
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
console.log(`長期遊玩模擬:${DAYS} 天,遊戲速度 ×${SPEED},${SEEDS} 個種子${NO_INN ? ',客棧關閉' : ''}。等級上限 ${MAXL}。`);
console.log(`行動力:上限 ${cfg.points.action.max},每小時回復 ${((60 / cfg.points.action.regenMinutes) * SPEED).toFixed(0)} 點;客棧每 ${(cfg.care.innCooldownMinutes / SPEED).toFixed(0)} 分鐘可 +${cfg.care.innApRestore} 點(家鄉免費)。`);
console.log(`戰功來源每點行動力:出征勝 ${M.expeditionWin}(勝率約 7 成)、關隘每關 ${M.dungeonStageWin}(花 ${cfg.points.dungeonStageCost} 點,通關另 ${M.dungeonClear + M.bossKill})、內政指令 ${GOV_MERIT.toFixed(1)}。\n`);

console.log('=== 取向 × 作息 ===');
console.log('取向      | 作息            | 等級(7/30/末) | 戰功/天 | 官階到達天數(伍長/什長/都伯/校尉/將軍/大將軍) | 行動力浪費% | 客棧補 | 醫館花費/出征收入 | 受傷擋下');
for (const st of STYLES) {
  for (const hb of HABITS) {
    const rs = Array.from({ length: SEEDS }, (_, i) => play(hb, st, i + 1));
    const lv = (d: number) => mean(rs.map((r) => r.levelAt[d] ?? r.levelAt[DAYS]!)).toFixed(0);
    const rankDays = [1, 2, 3, 4, 5, 6].map((i) => {
      const ds = rs.map((r) => r.rankDay[i]).filter((x): x is number => x !== null);
      return ds.length < rs.length / 2 ? '--' : String(Math.round(mean(ds)));
    });
    const supply = sum(rs.map((r) => r.apSpent + r.apWasted));
    console.log(
      `${st.name.padEnd(5, '　')} | ${hb.name.padEnd(12, '　')} | ${lv(7).padStart(3)}/${lv(30).padStart(3)}/${lv(DAYS).padStart(3)}       | ${mean(rs.map((r) => r.meritPerDay)).toFixed(0).padStart(5)}   | ${rankDays.join('/').padEnd(26)} | ${((sum(rs.map((r) => r.apWasted)) / supply) * 100).toFixed(0).padStart(3)}%       | ${(mean(rs.map((r) => r.apInn)) / DAYS).toFixed(1).padStart(4)}/天 | ${((sum(rs.map((r) => r.goldClinic)) / Math.max(1, sum(rs.map((r) => r.goldIn)))) * 100).toFixed(0).padStart(3)}%             | ${mean(rs.map((r) => r.fightsBlockedByHp)).toFixed(0)}`,
    );
  }
}

console.log('\n=== 戰功來源占比(綜合取向、一般作息)===');
{
  const rs = Array.from({ length: SEEDS }, (_, i) => play(HABITS[1]!, STYLES[3]!, i + 1));
  const b = (k: keyof Result['breakdown']) => mean(rs.map((r) => r.breakdown[k]));
  const t = b('exp') + b('arena') + b('dungeon') + b('gov') + b('story');
  for (const [k, n] of [['出征', 'exp'], ['擂台', 'arena'], ['關隘', 'dungeon'], ['內政', 'gov'], ['劇情任務', 'story']] as const) {
    console.log(`${n === 'exp' ? '' : ''}${k.padEnd(4, '　')} ${b(n).toFixed(0).padStart(6)} (${((b(n) / t) * 100).toFixed(0)}%)`);
  }
}

console.log('\n=== 結論用的對照:每點行動力的產出 ===');
{
  const f = fightAt(15);
  const rw = computeRewards(createRng(1), cfg, std(15), 15, 15);
  console.log(`以 15 級為例:出征 1 點 ≈ 經驗 ${(rw.exp * f.win).toFixed(0)}、金幣 ${(rw.gold * f.win).toFixed(0)}、戰功 ${(M.expeditionWin * f.win).toFixed(1)};`);
  console.log(`關隘 1 點 ≈ 經驗 ${((rw.exp * DUNGEON_EXP_MULT * DUNGEON_STAGE_WIN) / cfg.points.dungeonStageCost).toFixed(0)}、金幣 ${((rw.gold * DUNGEON_EXP_MULT * DUNGEON_STAGE_WIN) / cfg.points.dungeonStageCost).toFixed(0)}、戰功 ${((M.dungeonStageWin * DUNGEON_STAGE_WIN) / cfg.points.dungeonStageCost).toFixed(1)}(+ 通關獎勵與材料、裝備、玉石);`);
  console.log(`內政 1 點 ≈ 戰功 ${GOV_MERIT.toFixed(1)}(沒有經驗與金幣,但提升城池)。`);
}

// ---------------------------------------------------------------- 三國人生的里程碑
{
  console.log('\n=== 三國人生的里程碑:第幾天達到(各種子的中位數;「—」是模擬期間內沒達到)===');
  const cols = STYLES.flatMap((st) => HABITS.filter((h) => h.sessions !== 8 || st.id === 'mixed').map((h) => ({ st, h })));
  const all = cols.map(({ st, h }) => Array.from({ length: SEEDS }, (_, i) => play(h, st, i + 1)));
  const med = (xs: Array<number | null>) => {
    const ok = xs.filter((x): x is number => x !== null).sort((a, b) => a - b);
    return ok.length * 2 <= xs.length ? '—' : String(ok[Math.floor((ok.length - 1) / 2)]);
  };
  console.log(`里程碑(條件) | ${cols.map(({ st, h }) => `${st.name}·每天 ${h.sessions} 次`).join(' | ')}`);
  for (const m of MILES) {
    const unit = { wins: '勝', bosses: '首領', dungeons: '關隘', fame: '名望', level: '級', prospects: '名' }[m.stat];
    console.log(`${m.key}(${m.need} ${unit}) | ${all.map((rs) => med(rs.map((r) => r.mile[m.key]!))).join(' | ')}`);
  }
  console.log(`每天平均:勝場 | ${all.map((rs) => (mean(rs.map((r) => r.life.wins)) / DAYS).toFixed(1)).join(' | ')}`);
  console.log(`每天平均:通關關隘 | ${all.map((rs) => (mean(rs.map((r) => r.life.dungeons)) / DAYS).toFixed(2)).join(' | ')}`);
  console.log(`每天平均:名望 | ${all.map((rs) => (mean(rs.map((r) => r.life.fame)) / DAYS).toFixed(1)).join(' | ')}`);
  console.log(`每 30 天期望發現的可造之材 | ${all.map((rs) => ((mean(rs.map((r) => r.life.prospects)) / DAYS) * 30).toFixed(1)).join(' | ')}`);
  const B = cfg.bonds;
  console.log(`\n=== 交情:第幾天到 相識(${B.tiers[0]})/ 可拜師與當名師(${B.tiers[1]})/ 知交(${B.tiers[2]})===`);
  console.log(`每次上線切磋一次(勝負各半);每位人物每個遊戲日最多 +${B.dailyCap}。理論最快:${Math.ceil(B.tiers[1]! / B.dailyCap)} 個遊戲日到第 2 階、${Math.ceil(B.tiers[2]! / B.dailyCap)} 個遊戲日到知交(一個遊戲日 = ${(24 / SPEED).toFixed(1)} 小時)。`);
  console.log(`情況 | ${cols.map(({ st, h }) => `${st.name}·每天 ${h.sessions} 次`).join(' | ')}`);
  for (const t of BOND_TRACKS) console.log(`${t.key} | ${all.map((rs) => [0, 1, 2].map((i) => med(rs.map((r) => r.bond[t.key]![i]!))).join(' / ')).join(' | ')}`);
}

// ---------------------------------------------------------------- 玉石
{
  console.log('\n=== 玉石:每 7 天平均(收入;花在 奇策 / 催請帖 / 精華箱;期末結餘)===');
  console.log('收入 = 關隘通關 + 首次通關 + 每週試煉 + 簽到 + 首勝與首次內政;沒有算任務、成就、劇情任務。');
  console.log('花費的假設:每次有打仗的上線用一份經驗奇策加一份掉寶奇策;有通關關隘的那一天買一張催請帖;每週把超過 40 的玉石拿去買精華箱(最多 4 箱)。');
  for (const st of STYLES) for (const hb of HABITS) {
    const rs = Array.from({ length: SEEDS }, (_, i) => play(hb, st, i + 1));
    const tot = (k: keyof Result['jade']) => mean(rs.map((r) => r.jade[k]));
    const wk = (k: keyof Result['jade']) => (tot(k) / DAYS) * 7;
    const income = wk('clear') + wk('first') + wk('trial') + wk('daily') + wk('firsts');
    const out = wk('spent') + wk('invite') + wk('crate');
    const left = tot('clear') + tot('first') + tot('trial') + tot('daily') + tot('firsts') - tot('spent') - tot('invite') - tot('crate');
    console.log(`${st.name}·每天 ${hb.sessions} 次 | 收入 ${income.toFixed(1)} | ${wk('spent').toFixed(1)} / ${wk('invite').toFixed(1)} / ${wk('crate').toFixed(1)} = ${out.toFixed(1)}(${income > 0 ? Math.round((out / income) * 100) : 0}%)| 結餘 ${left.toFixed(0)}`);
  }
}
