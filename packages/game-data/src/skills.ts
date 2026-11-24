import type { Role, SkillDef } from '@sgz/core';

/**
 * 兵法:職業(兵種)、技能與技能樹。
 * 參考榮譽聖殿(HOF)的「職業 → 轉職 → 技能樹 → 戰術」,
 * 但職業、技能、名稱與數值都是為三國背景重新原創的。
 */

export type ClassFamily = 'wu' | 'fang' | 'yi' | 'gong';

export interface ClassDef {
  id: string;
  name: string;
  family: ClassFamily;
  /** 0 = 本職(8 級選擇),1 = 進階職業(轉職) */
  tier: 0 | 1;
  /** 進階職業需要的本職 */
  parent?: string;
  minLevel: number;
  /** 氣力係數 */
  coe: number;
  /** 戰場上的定位(影響敵人會打誰) */
  role: Role;
  desc: string;
  /** 隊伍戰鬥的小幅被動加成 */
  /** 職業被動:傷害、護甲的加成;taken 是受到的傷害減少(只有坦系有) */
  passive: { dmg?: number; armor?: number; taken?: number };
}

export const classes: ClassDef[] = [
  { id: 'wu', name: '武人', family: 'wu', tier: 0, minLevel: 8, coe: 0.7, role: 'dps', desc: '近身搏殺的武者。招式直接,氣力不多,靠兵器與膽識。', passive: { dmg: 0.05 } },
  { id: 'wu_hu', name: '虎衛', family: 'wu', tier: 1, parent: 'wu', minLevel: 20, coe: 0.8, role: 'tank', desc: '以身擋刀的重甲衛士。擅長防守與嘲諷,護住全隊。', passive: { armor: 0.15, taken: 0.2 } },
  { id: 'wu_xian', name: '先登', family: 'wu', tier: 1, parent: 'wu', minLevel: 25, coe: 0.6, role: 'dps', desc: '第一個衝上城頭的死士。拿命換傷害,殺傷力最強。', passive: { dmg: 0.12 } },
  { id: 'wu_po', name: '破陣', family: 'wu', tier: 1, parent: 'wu', minLevel: 22, coe: 0.8, role: 'dps', desc: '專破堅甲與軍心的攻堅好手。', passive: { dmg: 0.06, armor: 0.06 } },
  { id: 'fang', name: '方士', family: 'fang', tier: 0, minLevel: 8, coe: 1.3, role: 'support', desc: '通曉符籙與奇門的術者。法術不會落空,氣力充沛。', passive: {} },
  { id: 'fang_yin', name: '陰陽師', family: 'fang', tier: 1, parent: 'fang', minLevel: 20, coe: 1.7, role: 'dps', desc: '操縱水火雷電的大術士,範圍與爆發兼具。', passive: { dmg: 0.08 } },
  { id: 'fang_dao', name: '道士', family: 'fang', tier: 1, parent: 'fang', minLevel: 25, coe: 1.4, role: 'support', desc: '以符籙護佑同袍,為全隊增益。', passive: { armor: 0.05 } },
  { id: 'fang_gu', name: '巫蠱', family: 'fang', tier: 1, parent: 'fang', minLevel: 22, coe: 1.5, role: 'dps', desc: '下蠱、下咒,讓敵人慢慢耗盡。', passive: {} },
  { id: 'yi', name: '醫官', family: 'yi', tier: 0, minLevel: 8, coe: 1.2, role: 'support', desc: '隨軍的醫者。療傷是第一要務。', passive: {} },
  { id: 'yi_tai', name: '太醫', family: 'yi', tier: 1, parent: 'yi', minLevel: 25, coe: 1.6, role: 'support', desc: '宮廷出身的名醫,大還丹與群療。', passive: {} },
  { id: 'yi_dao', name: '五斗米道', family: 'yi', tier: 1, parent: 'yi', minLevel: 20, coe: 1.6, role: 'support', desc: '符水治病的道者。持續回復與驅邪。', passive: { armor: 0.05 } },
  { id: 'gong', name: '射手', family: 'gong', tier: 0, minLevel: 8, coe: 0.9, role: 'dps', desc: '遠距離的弓手。連射與貫穿。', passive: { dmg: 0.04 } },
  { id: 'gong_shen', name: '神射', family: 'gong', tier: 1, parent: 'gong', minLevel: 20, coe: 1.0, role: 'dps', desc: '百步穿楊的神射手,單點爆發最強。', passive: { dmg: 0.1 } },
  { id: 'gong_xia', name: '遊俠', family: 'gong', tier: 1, parent: 'gong', minLevel: 25, coe: 1.0, role: 'dps', desc: '來去如風,靠速度壓制敵人。', passive: { dmg: 0.05 } },
  { id: 'gong_ci', name: '刺客', family: 'gong', tier: 1, parent: 'gong', minLevel: 22, coe: 0.8, role: 'dps', desc: '專挑最弱的目標下手,毒刃見血封喉。', passive: { dmg: 0.08 } },
];
export const classById = new Map(classes.map((c) => [c.id, c]));

/** 這個職業能學哪些家族與進階的技能 */
export const classAccess = (classId: string): string[] => {
  const c = classById.get(classId);
  if (!c) return [];
  return c.tier === 0 ? [c.id] : [c.parent!, c.id];
};

// ---------------------------------------------------------------- 技能

type Partial2 = Omit<SkillDef, 'id' | 'name' | 'desc' | 'sp' | 'school' | 'target'>;
const S = (id: string, name: string, desc: string, sp: number, school: SkillDef['school'], target: SkillDef['target'], rest: Partial2 = {}): SkillDef => ({ id, name, desc, sp, school, target, ...rest });

/** 所有技能。普通攻擊不在表裡(沒有適合的戰術時一定會普通攻擊)。 */
export const skills: SkillDef[] = [
  // ── 武人
  S('w1', '痛擊', '猛力一擊,傷害 160%。', 8, 'phys', 'enemy', { pow: 160 }),
  S('w2', '連斬', '連砍兩刀,每刀 85%。', 12, 'phys', 'enemy', { pow: 85, hits: 2 }),
  S('w3', '刺擊', '直刺要害,無視 25% 護甲,傷害 130%。', 10, 'phys', 'enemy', { pow: 130, pierce: 0.25 }),
  S('w4', '鼓勇', '提振自己,傷害 +20%,持續 3 回合。', 10, 'phys', 'self', { effect: { stat: 'dmg', pct: 0.2, rounds: 3 }, cd: 3 }),
  S('w5', '裹傷', '自己包紮,回復生命。', 14, 'phys', 'self', { heal: { pct: 0.2 }, cd: 3 }),
  S('w6', '橫掃', '橫掃全場,對所有敵人造成 70%。', 22, 'phys', 'all_enemies', { pow: 70 }),
  S('w7', '破甲斬', '傷害 120%,並使敵人護甲 −25%,3 回合。', 14, 'phys', 'enemy', { pow: 120, effect: { stat: 'armor', pct: 0.25, rounds: 3 } }),
  S('w8', '致命一刺', '傷害 220%,隔 2 回合才能再用。', 20, 'phys', 'enemy', { pow: 220, cd: 2 }),
  // ── 虎衛
  S('t1', '盾牆', '舉盾固守,護甲 +40%,持續 5 回合。', 12, 'phys', 'self', { effect: { stat: 'armor', pct: 0.4, rounds: 5 }, cd: 5 }),
  S('t2', '挑釁', '吸引全場敵人的攻擊,持續 3 回合。', 10, 'phys', 'self', { taunt: 3, cd: 4 }),
  S('t3', '回春', '運氣調息,回復 35% 生命。', 24, 'phys', 'self', { heal: { pct: 0.35 }, cd: 4 }),
  S('t4', '護主', '全隊護甲 +30%,持續 3 回合。', 24, 'phys', 'allies', { effect: { stat: 'armor', pct: 0.3, rounds: 3 }, cd: 4 }),
  // ── 先登
  S('b1', '血祭', '損失 12% 生命,傷害 190%。', 6, 'phys', 'enemy', { pow: 190, selfHpCost: 0.12 }),
  S('b2', '狂怒', '傷害 +40%,但自己護甲 −20%,3 回合。', 8, 'phys', 'self', { effect: { stat: 'dmg', pct: 0.4, rounds: 3 }, selfEffect: { stat: 'armor', pct: -0.2, rounds: 3 }, cd: 4 }),
  S('b3', '連環衝', '連續衝殺三名敵人,各 100%。', 26, 'phys', 'enemies_n', { pow: 100, n: 3 }),
  // ── 破陣
  S('p1', '裂甲', '傷害 110%,敵人護甲 −40%,4 回合。', 16, 'phys', 'enemy', { pow: 110, effect: { stat: 'armor', pct: 0.4, rounds: 4 } }),
  S('p2', '奪氣', '傷害 90%,奪走敵人 25% 的氣力。', 10, 'phys', 'enemy', { pow: 90, spDrain: 0.25 }),
  S('p3', '斷槍', '傷害 140%,50% 機率使敵人暈眩 1 回合。', 18, 'phys', 'enemy', { pow: 140, stun: { chance: 0.5, rounds: 1 } }),
  // ── 方士
  S('f1', '火計', '火攻三名敵人,各 60%(法術,不會落空)。', 18, 'magic', 'enemies_n', { pow: 60, n: 3 }),
  S('f2', '烈焰', '烈火燒遍全場,對所有敵人 50%。', 28, 'magic', 'all_enemies', { pow: 50 }),
  S('f3', '冰錐', '傷害 125%,敵人敏捷 −20%,3 回合。', 14, 'magic', 'enemy', { pow: 125, effect: { stat: 'agi', pct: 0.2, rounds: 3 } }),
  S('f4', '雷擊', '傷害 130%,30% 機率使敵人暈眩 1 回合。', 16, 'magic', 'enemy', { pow: 130, stun: { chance: 0.3, rounds: 1 } }),
  S('f5', '回氣', '調息吐納,回復 30% 氣力。', 0, 'magic', 'self', { spGain: 0.3, cd: 5 }),
  // ── 陰陽師
  S('y1', '天火', '傷害 170%,爆發最強。', 30, 'magic', 'enemy', { pow: 170 }),
  S('y2', '連環雷', '落雷四次,各 60%,落在隨機敵人身上。', 30, 'magic', 'enemies_n', { pow: 60, n: 4 }),
  S('y3', '化氣', '把 15% 的生命化成氣力(消耗生命)。', 0, 'magic', 'self', { spGain: 0.3, selfHpCost: 0.15, cd: 5 }),
  // ── 道士
  S('d1', '靈符', '全隊傷害 +12%,持續 3 回合。', 22, 'magic', 'allies', { effect: { stat: 'dmg', pct: 0.12, rounds: 3 }, cd: 4 }),
  S('d2', '護身符', '全隊護甲 +30%,持續 3 回合。', 22, 'magic', 'allies', { effect: { stat: 'armor', pct: 0.3, rounds: 3 }, cd: 4 }),
  // ── 巫蠱
  S('c1', '蠱毒', '下蠱:每回合損失 12% 生命,持續 4 回合。', 16, 'magic', 'enemy', { dot: { pct: 0.12, rounds: 4 } }),
  S('c2', '詛咒', '敵人傷害 −25%,持續 3 回合。', 14, 'magic', 'enemy', { effect: { stat: 'dmg', pct: 0.25, rounds: 3 } }),
  S('c3', '疫病', '所有敵人每回合損失 9% 生命,持續 3 回合。', 30, 'magic', 'all_enemies', { dot: { pct: 0.09, rounds: 3 } }),
  // ── 醫官
  S('h1', '療傷', '為最需要的友軍療傷,回復 25% 生命。', 10, 'magic', 'ally', { heal: { pct: 0.25 } }),
  S('h2', '群療', '全隊回復 15% 生命。', 24, 'magic', 'allies', { heal: { pct: 0.15 }, cd: 2 }),
  S('h3', '解毒', '解除友軍的持續傷害,並回復 10% 生命。', 12, 'magic', 'ally', { cleanse: true, heal: { pct: 0.1 } }),
  // ── 太醫
  S('h5', '大還丹', '為友軍回復 42% 生命。', 26, 'magic', 'ally', { heal: { pct: 0.42 }, cd: 3 }),
  S('h6', '妙手回春', '友軍每回合回復 7% 生命,持續 4 回合。', 20, 'magic', 'ally', { hot: { pct: 0.07, rounds: 4 }, cd: 3 }),
  // ── 五斗米道
  S('m1', '符水', '全隊每回合回復 4% 生命,持續 4 回合。', 24, 'magic', 'allies', { hot: { pct: 0.04, rounds: 4 }, cd: 4 }),
  S('m2', '驅邪', '解除友軍的持續傷害,護甲 +20%,3 回合。', 14, 'magic', 'ally', { cleanse: true, effect: { stat: 'armor', pct: 0.2, rounds: 3 } }),
  // ── 射手
  S('g1', '連珠箭', '連射兩箭,每箭 70%。', 10, 'phys', 'enemy', { pow: 70, hits: 2 }),
  S('g2', '貫穿', '無視 30% 護甲,傷害 140%。', 12, 'phys', 'enemy', { pow: 140, pierce: 0.3 }),
  S('g3', '散射', '射向三名敵人,各 75%。', 18, 'phys', 'enemies_n', { pow: 75, n: 3 }),
  // ── 神射
  S('g4', '穿楊', '傷害 230%,隔 2 回合才能再用。', 26, 'phys', 'enemy', { pow: 230, cd: 2 }),
  S('g5', '鎖喉', '傷害 120%,40% 機率使敵人暈眩 1 回合。', 18, 'phys', 'enemy', { pow: 120, stun: { chance: 0.4, rounds: 1 } }),
  // ── 遊俠
  S('g6', '疾風', '敏捷 +40%、傷害 +15%,3 回合。', 12, 'phys', 'self', { effect: { stat: 'agi', pct: 0.4, rounds: 3 }, selfEffect: { stat: 'dmg', pct: 0.15, rounds: 3 }, cd: 4 }),
  // ── 刺客
  S('g7', '背刺', '專打生命最低的敵人,傷害 200%。', 14, 'phys', 'lowest_enemy', { pow: 200 }),
  S('g8', '毒刃', '傷害 100%,並使敵人每回合損失 6% 生命,4 回合。', 16, 'phys', 'enemy', { pow: 100, dot: { pct: 0.06, rounds: 4 } }),
];
export const skillById = new Map(skills.map((s) => [s.id, s]));

export interface SkillNode {
  /** 技能點 */
  cost: number;
  /** 前置技能(全部學會才能學) */
  need: string[];
  /** 哪個家族 / 進階職業能學。家族 id = 本職的 id */
  from: string;
}

const N = (from: string, cost: number, need: string[] = []): SkillNode => ({ from, cost, need });

/** 技能樹:每個技能的學習條件。 */
export const skillTree: Record<string, SkillNode> = {
  w1: N('wu', 1), w2: N('wu', 1, ['w1']), w3: N('wu', 1, ['w1']), w4: N('wu', 1, ['w1']), w5: N('wu', 1, ['w1']),
  w6: N('wu', 2, ['w2']), w7: N('wu', 2, ['w2']), w8: N('wu', 2, ['w3']),
  t1: N('wu_hu', 2, ['w4']), t2: N('wu_hu', 2, ['t1']), t3: N('wu_hu', 3, ['w5']), t4: N('wu_hu', 3, ['t1']),
  b1: N('wu_xian', 2, ['w1']), b2: N('wu_xian', 2, ['w4']), b3: N('wu_xian', 3, ['w6']),
  p1: N('wu_po', 2, ['w7']), p2: N('wu_po', 2, ['w2']), p3: N('wu_po', 3, ['p1']),
  f1: N('fang', 1), f5: N('fang', 1), f3: N('fang', 1, ['f1']), f4: N('fang', 1, ['f1']), f2: N('fang', 2, ['f1']),
  y1: N('fang_yin', 3, ['f2']), y2: N('fang_yin', 3, ['f4']), y3: N('fang_yin', 2, ['f5']),
  d1: N('fang_dao', 2, ['f5']), d2: N('fang_dao', 2, ['d1']),
  c1: N('fang_gu', 2, ['f1']), c2: N('fang_gu', 2, ['f3']), c3: N('fang_gu', 3, ['c1']),
  h1: N('yi', 1), h2: N('yi', 2, ['h1']), h3: N('yi', 2, ['h1']),
  h5: N('yi_tai', 3, ['h2']), h6: N('yi_tai', 3, ['h1']),
  m1: N('yi_dao', 3, ['h2']), m2: N('yi_dao', 2, ['h3']),
  g1: N('gong', 1), g2: N('gong', 1, ['g1']), g3: N('gong', 2, ['g1']),
  g4: N('gong_shen', 3, ['g2']), g5: N('gong_shen', 3, ['g2']),
  g6: N('gong_xia', 2, ['g1']),
  g7: N('gong_ci', 2, ['g2']), g8: N('gong_ci', 3, ['g7']),
};

/** 部將依職位自動學會的技能順序(每 mercUnlockEvery 級學一招)。 */
export const mercSkillOrder: Record<Role, string[]> = {
  tank: ['w1', 't1', 'w5', 't3', 't4', 't2'],
  dps: ['w1', 'w2', 'w3', 'w7', 'w8', 'w6'],
  healer: ['h1', 'h3', 'h2', 'h5', 'h6', 'm1'],
  support: ['d1', 'f1', 'c2', 'f4', 'd2', 'c1'],
};
