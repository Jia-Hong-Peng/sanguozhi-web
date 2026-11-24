import type { MaterialKind, Rarity, Role, TargetPriority } from '@sgz/core';

export interface DungeonEnemy {
  name: string;
  art: string;
  role: Role;
  /** 相對於同等級標準敵人的倍率 */
  hp: number;
  dmg: number;
  armor: number;
  attrs?: Partial<Record<'str' | 'dex' | 'agi' | 'con' | 'cha' | 'int', number>>;
  ability?: 'cleave' | 'enrage';
  priority?: TargetPriority;
}

export interface DungeonStage {
  name: string;
  boss?: boolean;
  /** 這一關的敵人等級 = 關隘等級 + levelOffset */
  levelOffset: number;
  enemies: DungeonEnemy[];
  /** 獎勵倍率(相對於一場同等級的出征) */
  expMult: number;
  goldMult: number;
}

export interface DungeonReward {
  expMult: number;
  goldMult: number;
  jade: number;
  materials: Partial<Record<MaterialKind, number>>;
  item: { rarity: Rarity };
  /** 神器掉落:機率與可能的範本 */
  unique?: { chance: number; templateIds: string[] };
}

export interface DungeonDef {
  id: string;
  name: string;
  description: string;
  minLevel: number;
  /** 這個關隘的強度倍率(生命與傷害),用模擬校準,讓三個關隘在各自的最低等級難度相近 */
  power: number;
  stages: DungeonStage[];
  reward: DungeonReward;
  /** 首次通關額外獎勵 */
  firstClear: { gold: number; jade: number };
}

const e = (
  name: string,
  art: string,
  role: Role,
  hp: number,
  dmg: number,
  armor: number,
  extra: Partial<DungeonEnemy> = {},
): DungeonEnemy => ({ name, art, role, hp, dmg, armor, ...extra });

/** 關隘(副本)。連續的隊伍戰鬥,生命不會在關卡之間回復。 */
export const dungeons: DungeonDef[] = [
  {
    id: 'cao_tomb',
    name: '曹操疑塚',
    description: '傳說七十二疑塚,真身只有一座。墓道裡守著不肯離去的衛士與骷髏。',
    minLevel: 10,
    power: 1.04,
    stages: [
      { name: '入口守衛', levelOffset: 0, expMult: 1.6, goldMult: 1.6, enemies: [e('墓道守衛', 'soldier', 'tank', 1.0, 0.7, 1.2), e('守衛刀手', 'soldier', 'dps', 0.8, 1.0, 0.9)] },
      { name: '骷髏兵', levelOffset: 0, expMult: 2.0, goldMult: 2.0, enemies: [e('骷髏兵', 'skeleton', 'dps', 0.7, 0.9, 0.8), e('骷髏兵', 'skeleton', 'dps', 0.7, 0.9, 0.8), e('骷髏弓手', 'skeleton', 'dps', 0.6, 1.0, 0.7)] },
      { name: '地下監牢', levelOffset: 1, expMult: 2.2, goldMult: 2.2, enemies: [e('獄卒', 'brute', 'tank', 1.1, 0.7, 1.2), e('冤魂', 'skeleton', 'dps', 0.7, 1.0, 0.6), e('巫祝', 'ranger', 'healer', 0.8, 0.5, 0.8, { attrs: { int: 1.5 } })] },
      { name: '精英守衛', levelOffset: 1, expMult: 2.6, goldMult: 2.6, enemies: [e('精英盾衛', 'officer', 'tank', 1.2, 0.7, 1.3), e('精英刀衛', 'officer', 'dps', 0.9, 1.1, 1.0), e('精英刀衛', 'officer', 'dps', 0.9, 1.1, 1.0)] },
      { name: '墓室・塚主', boss: true, levelOffset: 2, expMult: 4, goldMult: 4, enemies: [e('塚主', 'chief', 'tank', 1.5, 1.0, 1.2, { ability: 'cleave', priority: 'weakest' }), e('陪葬武士', 'skeleton', 'dps', 0.8, 1.0, 0.9), e('陪葬武士', 'skeleton', 'dps', 0.8, 1.0, 0.9)] },
    ],
    reward: { expMult: 6, goldMult: 8, jade: 3, materials: { iron: 8, leather: 6, essence: 2 }, item: { rarity: 'rare' }, unique: { chance: 0.05, templateIds: ['uni_yitian'] } },
    firstClear: { gold: 800, jade: 5 },
  },
  {
    id: 'turban_altar',
    name: '黃巾祕壇',
    description: '大賢良師的信徒在這裡設下祭壇,以符水與血祭召喚亡魂。',
    minLevel: 16,
    power: 1.07,
    stages: [
      { name: '外圍哨兵', levelOffset: 0, expMult: 1.8, goldMult: 1.8, enemies: [e('黃巾哨兵', 'turban', 'dps', 0.8, 1.0, 0.9), e('黃巾哨兵', 'turban', 'dps', 0.8, 1.0, 0.9), e('黃巾旗手', 'turban', 'support', 0.7, 0.6, 0.8, { attrs: { cha: 1.4, int: 1.2 } })] },
      { name: '符水壇', levelOffset: 0, expMult: 2.2, goldMult: 2.2, enemies: [e('黃巾力士', 'brute', 'tank', 1.2, 0.8, 1.2), e('符水道士', 'ranger', 'healer', 0.8, 0.5, 0.8, { attrs: { int: 1.6 } }), e('黃巾刀手', 'turban', 'dps', 0.9, 1.0, 0.9)] },
      { name: '血祭場', levelOffset: 1, expMult: 2.6, goldMult: 2.6, enemies: [e('血祭祭司', 'ranger', 'healer', 0.8, 0.6, 0.8, { attrs: { int: 1.6 } }), e('狂信徒', 'turban', 'dps', 0.8, 1.2, 0.7), e('狂信徒', 'turban', 'dps', 0.8, 1.2, 0.7), e('黃巾力士', 'brute', 'tank', 1.2, 0.8, 1.2)] },
      { name: '護法殿', levelOffset: 1, expMult: 3.0, goldMult: 3.0, enemies: [e('黃巾護法', 'officer', 'tank', 1.3, 0.8, 1.3), e('黃巾護法', 'officer', 'dps', 1.0, 1.1, 1.0), e('黃巾軍師', 'ranger', 'support', 0.8, 0.6, 0.8, { attrs: { cha: 1.5, int: 1.3 } })] },
      { name: '祭壇・渠帥', boss: true, levelOffset: 2, expMult: 4.5, goldMult: 4.5, enemies: [e('黃巾大渠帥', 'chief', 'tank', 1.5, 1.0, 1.3, { ability: 'enrage', priority: 'weakest' }), e('近衛力士', 'brute', 'dps', 1.0, 1.0, 1.0), e('符水道士', 'ranger', 'healer', 0.8, 0.5, 0.8, { attrs: { int: 1.6 } })] },
    ],
    reward: { expMult: 7, goldMult: 9, jade: 4, materials: { iron: 10, leather: 8, jade: 6, essence: 3 }, item: { rarity: 'rare' }, unique: { chance: 0.05, templateIds: ['uni_shuangjian'] } },
    firstClear: { gold: 2000, jade: 6 },
  },
  {
    id: 'mang_tomb',
    name: '邙山古墓',
    description: '前朝名將的陪葬墓,石門之後是一整支不死的軍隊。',
    minLevel: 22,
    power: 1.07,
    stages: [
      { name: '墓門', levelOffset: 0, expMult: 2.0, goldMult: 2.0, enemies: [e('石像衛士', 'brute', 'tank', 1.3, 0.8, 1.4), e('亡魂弓手', 'skeleton', 'dps', 0.7, 1.1, 0.7), e('亡魂弓手', 'skeleton', 'dps', 0.7, 1.1, 0.7)] },
      { name: '陪葬坑', levelOffset: 0, expMult: 2.4, goldMult: 2.4, enemies: [e('陪葬騎兵', 'cavalry', 'dps', 0.9, 1.1, 0.8), e('陪葬騎兵', 'cavalry', 'dps', 0.9, 1.1, 0.8), e('陪葬重步', 'brute', 'tank', 1.2, 0.8, 1.3)] },
      { name: '祭祀廳', levelOffset: 1, expMult: 2.8, goldMult: 2.8, enemies: [e('守墓巫師', 'ranger', 'healer', 0.8, 0.6, 0.8, { attrs: { int: 1.7 } }), e('亡靈校尉', 'officer', 'dps', 1.0, 1.1, 1.0), e('亡靈校尉', 'officer', 'tank', 1.2, 0.8, 1.3), e('亡靈軍師', 'ranger', 'support', 0.8, 0.6, 0.8, { attrs: { cha: 1.5, int: 1.4 } })] },
      { name: '將軍冢', levelOffset: 1, expMult: 3.2, goldMult: 3.2, enemies: [e('不死親衛', 'officer', 'tank', 1.4, 0.9, 1.4), e('不死親衛', 'officer', 'dps', 1.0, 1.2, 1.0), e('不死親衛', 'officer', 'dps', 1.0, 1.2, 1.0)] },
      { name: '主墓室・名將', boss: true, levelOffset: 2, expMult: 5, goldMult: 5, enemies: [e('前朝名將', 'officer', 'tank', 1.6, 1.1, 1.3, { ability: 'cleave', priority: 'weakest' }), e('亡靈軍師', 'ranger', 'healer', 0.8, 0.6, 0.8, { attrs: { int: 1.7 } }), e('不死親衛', 'officer', 'dps', 1.0, 1.2, 1.0)] },
    ],
    reward: { expMult: 8, goldMult: 10, jade: 5, materials: { iron: 12, leather: 10, jade: 8, essence: 4 }, item: { rarity: 'epic' }, unique: { chance: 0.06, templateIds: ['uni_qinglong', 'uni_fangtian'] } },
    firstClear: { gold: 4000, jade: 8 },
  },
  {
    id: 'hulao_pass',
    name: '虎牢關',
    description: '關東諸軍被擋在這道關前。西涼的鐵騎在關下來回衝突,關樓上站著一個沒有人敢單獨上前的人。',
    minLevel: 28,
    power: 1.10,
    stages: [
      { name: '關前斥候', levelOffset: 0, expMult: 2.2, goldMult: 2.2, enemies: [e('西涼斥候', 'cavalry', 'dps', 0.8, 1.1, 0.8), e('西涼斥候', 'cavalry', 'dps', 0.8, 1.1, 0.8), e('飛熊弓手', 'ranger', 'dps', 0.7, 1.2, 0.7)] },
      { name: '拒馬陣', levelOffset: 0, expMult: 2.6, goldMult: 2.6, enemies: [e('重甲校刀手', 'brute', 'tank', 1.4, 0.8, 1.4), e('長槍手', 'soldier', 'dps', 0.9, 1.1, 0.9), e('長槍手', 'soldier', 'dps', 0.9, 1.1, 0.9)] },
      { name: '西涼鐵騎', levelOffset: 1, expMult: 3.0, goldMult: 3.0, enemies: [e('鐵騎都尉', 'cavalry', 'tank', 1.3, 0.9, 1.3), e('西涼鐵騎', 'cavalry', 'dps', 1.0, 1.2, 0.9), e('西涼鐵騎', 'cavalry', 'dps', 1.0, 1.2, 0.9), e('隨軍巫醫', 'ranger', 'healer', 0.8, 0.6, 0.8, { attrs: { int: 1.7 } })] },
      { name: '關樓親衛', levelOffset: 1, expMult: 3.4, goldMult: 3.4, enemies: [e('并州親衛', 'officer', 'tank', 1.4, 0.9, 1.4), e('并州親衛', 'officer', 'dps', 1.0, 1.2, 1.0), e('帳前軍師', 'ranger', 'support', 0.8, 0.7, 0.8, { attrs: { int: 1.7 } })] },
      { name: '關樓・飛將', boss: true, levelOffset: 2, expMult: 5.5, goldMult: 5.5, enemies: [e('關上飛將', 'chief', 'dps', 1.7, 1.2, 1.2, { ability: 'cleave', priority: 'weakest' }), e('陷陣親兵', 'officer', 'tank', 1.2, 0.9, 1.4), e('陷陣親兵', 'officer', 'dps', 1.0, 1.1, 1.0)] },
    ],
    reward: { expMult: 9, goldMult: 11, jade: 6, materials: { iron: 14, leather: 12, jade: 10, essence: 5 }, item: { rarity: 'epic' }, unique: { chance: 0.06, templateIds: ['uni_zhangba'] } },
    firstClear: { gold: 7000, jade: 10 },
  },
  {
    id: 'chibi_camp',
    name: '赤壁水寨',
    description: '連環的戰船鋪滿了江面,燈火從這一岸排到那一岸。風向一變,這裡就是一片火海——但現在風還沒變。',
    minLevel: 34,
    power: 0.98,
    stages: [
      { name: '江岸哨樓', levelOffset: 0, expMult: 2.4, goldMult: 2.4, enemies: [e('水寨哨兵', 'soldier', 'dps', 0.9, 1.1, 0.9), e('水寨哨兵', 'soldier', 'dps', 0.9, 1.1, 0.9), e('樓上弩手', 'ranger', 'dps', 0.7, 1.3, 0.7)] },
      { name: '連環船', levelOffset: 0, expMult: 2.8, goldMult: 2.8, enemies: [e('船頭盾手', 'brute', 'tank', 1.4, 0.8, 1.5), e('跳幫刀手', 'soldier', 'dps', 1.0, 1.2, 0.9), e('跳幫刀手', 'soldier', 'dps', 1.0, 1.2, 0.9), e('船尾弩手', 'ranger', 'dps', 0.7, 1.2, 0.7)] },
      { name: '糧船', levelOffset: 1, expMult: 3.2, goldMult: 3.2, enemies: [e('押糧校尉', 'officer', 'tank', 1.4, 0.9, 1.4), e('青州兵', 'soldier', 'dps', 1.0, 1.2, 1.0), e('青州兵', 'soldier', 'dps', 1.0, 1.2, 1.0), e('隨船醫官', 'ranger', 'healer', 0.8, 0.6, 0.8, { attrs: { int: 1.8 } })] },
      { name: '中軍樓船', levelOffset: 1, expMult: 3.6, goldMult: 3.6, enemies: [e('虎豹親騎', 'cavalry', 'tank', 1.5, 1.0, 1.4), e('虎豹親騎', 'cavalry', 'dps', 1.1, 1.2, 1.0), e('帳下謀士', 'ranger', 'support', 0.8, 0.7, 0.8, { attrs: { int: 1.8 } })] },
      { name: '帥船・水軍都督', boss: true, levelOffset: 2, expMult: 6, goldMult: 6, enemies: [e('水軍都督', 'chief', 'tank', 1.7, 1.1, 1.4, { ability: 'enrage', priority: 'weakest' }), e('帳下謀士', 'ranger', 'healer', 0.8, 0.6, 0.8, { attrs: { int: 1.8 } }), e('虎豹親騎', 'cavalry', 'dps', 1.1, 1.2, 1.0)] },
    ],
    reward: { expMult: 10, goldMult: 12, jade: 7, materials: { iron: 16, leather: 14, jade: 12, essence: 6 }, item: { rarity: 'epic' }, unique: { chance: 0.07, templateIds: ['uni_guding'] } },
    firstClear: { gold: 11000, jade: 12 },
  },
];

export const dungeonById = new Map(dungeons.map((d) => [d.id, d]));
