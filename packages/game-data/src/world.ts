import type { EnemyDef } from '@sgz/core';

export interface Region {
  id: string;
  name: string;
  description: string;
  unlockLevel: number;
}

export interface City {
  id: string;
  name: string;
  description: string;
  neighbors: string[];
  /** 商店物品等級的城池加成:越往後的城池,鐵匠賣的貨越好 */
  shopLevelBonus: number;
  regions: Region[];
}

/** 城池取自三國誌NET 的城名與相鄰關係(起始子集)。 */
export const cities: City[] = [
  {
    id: 'xinye',
    name: '新野',
    description: '荊州北境的小城,南來北往的商旅都在這裡歇腳。',
    neighbors: ['wan', 'xiangyang'],
    shopLevelBonus: 0,
    regions: [
      { id: 'xinye_suburb', name: '新野郊外', description: '城外的荒野與樹林,野獸與落草的山賊出沒。', unlockLevel: 1 },
    ],
  },
  {
    id: 'xiangyang',
    name: '襄陽',
    description: '荊州治所,依山傍水,富庶而安穩。',
    neighbors: ['xinye', 'jiangling', 'jiangxia'],
    shopLevelBonus: 0,
    regions: [
      { id: 'jingzhou_path', name: '荊州山道', description: '通往襄陽的山間小路,猛虎與山賊盤踞。', unlockLevel: 6 },
    ],
  },
  {
    id: 'wan',
    name: '宛',
    description: '南陽郡治,黃巾餘波未平,流民四處可見。',
    neighbors: ['xinye', 'xuchang', 'luoyang'],
    shopLevelBonus: 1,
    regions: [
      { id: 'wan_wilds', name: '宛城荒野', description: '荒廢的田地,流民與黃巾殘黨在此聚集。', unlockLevel: 9 },
    ],
  },
  {
    id: 'xuchang',
    name: '許昌',
    description: '潁川重鎮,豪強林立,人才輩出。',
    neighbors: ['wan', 'chenliu', 'luoyang'],
    shopLevelBonus: 1,
    regions: [
      { id: 'yingchuan_road', name: '潁川道', description: '豪強的私兵與遊俠往來,黃巾渠帥藏身其間。', unlockLevel: 13 },
    ],
  },
  {
    id: 'chenliu',
    name: '陳留',
    description: '兗州要地,平原千里,兵家必爭。',
    neighbors: ['xuchang', 'puyang'],
    shopLevelBonus: 2,
    regions: [
      { id: 'yanzhou_plain', name: '兗州平原', description: '一馬平川,亂兵與斥候騎兵橫行。', unlockLevel: 17 },
    ],
  },
  {
    id: 'luoyang',
    name: '洛陽',
    description: '帝都,繁華之下暗流洶湧。',
    neighbors: ['wan', 'xuchang', 'changan'],
    shopLevelBonus: 2,
    regions: [
      { id: 'mang_ruins', name: '邙山廢墟', description: '歷代陵墓所在,亡命徒與前朝名將的亡魂出沒。', unlockLevel: 21 },
    ],
  },
  // 尚未開放的相鄰城池(只用來顯示地圖,不能前往)
  { id: 'jiangling', name: '江陵', description: '', neighbors: ['xiangyang'], shopLevelBonus: 2, regions: [] },
  { id: 'jiangxia', name: '江夏', description: '', neighbors: ['xiangyang'], shopLevelBonus: 2, regions: [] },
  { id: 'puyang', name: '濮陽', description: '', neighbors: ['chenliu'], shopLevelBonus: 2, regions: [] },
  { id: 'changan', name: '長安', description: '', neighbors: ['luoyang'], shopLevelBonus: 3, regions: [] },
];

export const startCityId = 'xinye';
export const startYear = 170;

/** 可以前往(至少有一個出征區域)的城池。 */
export const playableCityIds = new Set(cities.filter((c) => c.regions.length > 0).map((c) => c.id));

export const cityGraph: ReadonlyMap<string, readonly string[]> = new Map(
  cities.map((c) => [c.id, c.neighbors.filter((n) => playableCityIds.has(n))]),
);

type Mods = EnemyDef['mods'];
const m = (hp: number, dmg: number, armor: number, attrs: Mods['attrs'] = {}): Mods => ({ hp, dmg, armor, attrs });

interface Spec {
  id: string;
  name: string;
  description: string;
  regionId: string;
  levelMin: number;
  levelMax: number;
  unlockLevel: number;
  tag: string;
  mods: Mods;
  art: string;
  fame: number;
  expMult?: number;
  goldMult?: number;
  dropMult?: number;
  lootBonus?: number;
  boss?: boolean;
}

/** 首領的共同倍率。生命 1.3 / 傷害 1.1 / 護甲 1.05 是模擬校準過的(見 docs/BALANCING.md)。 */
const BOSS_MODS = { hp: 1.3, dmg: 1.1, armor: 1.05 };

function def(s: Spec): EnemyDef {
  const boss = !!s.boss;
  return {
    id: s.id,
    name: s.name,
    description: s.description,
    regionId: s.regionId,
    levelMin: s.levelMin,
    levelMax: s.levelMax,
    unlockLevel: s.unlockLevel,
    tag: s.tag,
    mods: boss
      ? {
          hp: s.mods.hp * BOSS_MODS.hp,
          dmg: s.mods.dmg * BOSS_MODS.dmg,
          armor: s.mods.armor * BOSS_MODS.armor,
          attrs: s.mods.attrs,
        }
      : s.mods,
    expMult: s.expMult ?? (boss ? 2.5 : 1),
    goldMult: s.goldMult ?? (boss ? 3 : 1),
    dropMult: s.dropMult ?? (boss ? 2.5 : 1),
    lootBonus: s.lootBonus ?? (boss ? 2 : 0),
    fame: s.fame,
    boss,
    art: s.art,
  };
}

export const enemies: EnemyDef[] = [
  // ---- 新野郊外
  def({ id: 'rat', name: '野鼠', description: '糧倉邊的大老鼠,咬人很痛,但不難對付。', regionId: 'xinye_suburb', levelMin: 1, levelMax: 2, unlockLevel: 1, tag: '野獸', mods: m(0.4, 0.45, 0, { agi: 1.2 }), expMult: 1, goldMult: 0.8, dropMult: 0.8, lootBonus: 0, fame: 1, art: 'rat' }),
  def({ id: 'boar', name: '野豬', description: '皮厚力大的野豬,衝撞起來連木盾都擋不住。', regionId: 'xinye_suburb', levelMin: 2, levelMax: 5, unlockLevel: 3, tag: '野獸', mods: m(1.1, 0.9, 0.6, { str: 1.2, agi: 0.8 }), fame: 1, art: 'boar' }),
  def({ id: 'wolf', name: '山狼', description: '成群出沒的山狼,動作敏捷,專挑落單的旅人下手。', regionId: 'xinye_suburb', levelMin: 4, levelMax: 8, unlockLevel: 5, tag: '野獸', mods: m(0.9, 1.0, 0.3, { agi: 1.2, dex: 1.1 }), expMult: 1.1, dropMult: 1.1, lootBonus: 0.2, fame: 2, art: 'wolf' }),
  def({ id: 'bandit', name: '山賊小卒', description: '落草為寇的潰兵,手裡的刀劍多半是搶來的。', regionId: 'xinye_suburb', levelMin: 6, levelMax: 12, unlockLevel: 7, tag: '槍兵', mods: m(1, 1, 1), expMult: 1.3, goldMult: 1.4, dropMult: 1.6, lootBonus: 0.5, fame: 3, art: 'bandit' }),
  // ---- 荊州山道
  def({ id: 'bandit_grunt', name: '山賊嘍囉', description: '跟著頭目混飯吃的嘍囉,人多勢眾。', regionId: 'jingzhou_path', levelMin: 6, levelMax: 14, unlockLevel: 6, tag: '槍兵', mods: m(0.95, 0.95, 0.9), goldMult: 1.2, dropMult: 1.3, fame: 2, art: 'bandit' }),
  def({ id: 'tiger', name: '猛虎', description: '山林之王,一撲一剪,力道驚人。', regionId: 'jingzhou_path', levelMin: 8, levelMax: 16, unlockLevel: 8, tag: '野獸', mods: m(0.95, 1.05, 0.3, { str: 1.1, agi: 1.1 }), expMult: 1.2, dropMult: 1.2, lootBonus: 0.3, fame: 3, art: 'tiger' }),
  def({ id: 'bandit_chief', name: '山賊頭目', description: '盤踞山道多年的悍匪,據說手下有上百人。', regionId: 'jingzhou_path', levelMin: 10, levelMax: 18, unlockLevel: 10, tag: '首領', mods: m(1, 1, 1), fame: 8, boss: true, art: 'chief' }),
  // ---- 宛城荒野
  def({ id: 'refugee', name: '流民軍', description: '被逼上絕路的流民,手持農具,不顧性命。', regionId: 'wan_wilds', levelMin: 9, levelMax: 17, unlockLevel: 9, tag: '民兵', mods: m(1.05, 0.9, 0.7), goldMult: 0.9, fame: 2, art: 'soldier' }),
  def({ id: 'turban', name: '黃巾兵', description: '頭裹黃巾的殘兵,仍信奉著「蒼天已死」。', regionId: 'wan_wilds', levelMin: 11, levelMax: 19, unlockLevel: 11, tag: '槍兵', mods: m(1, 1.0, 0.9), expMult: 1.15, goldMult: 1.2, dropMult: 1.3, fame: 3, art: 'turban' }),
  def({ id: 'turban_brute', name: '黃巾力士', description: '身材魁梧的黃巾猛漢,據說練過「符水」。', regionId: 'wan_wilds', levelMin: 13, levelMax: 21, unlockLevel: 13, tag: '重步兵', mods: m(1.0, 1.0, 1.1, { str: 1.1, agi: 0.85 }), expMult: 1.2, goldMult: 1.3, dropMult: 1.4, lootBonus: 0.4, fame: 4, art: 'brute' }),
  // ---- 潁川道
  def({ id: 'noble_guard', name: '豪強私兵', description: '世家大族豢養的私兵,裝備比官軍還好。', regionId: 'yingchuan_road', levelMin: 13, levelMax: 21, unlockLevel: 13, tag: '槍兵', mods: m(1.0, 1.0, 1.15), goldMult: 1.4, dropMult: 1.4, fame: 3, art: 'soldier' }),
  def({ id: 'ranger', name: '遊俠', description: '來去如風的江湖客,劍法刁鑽。', regionId: 'yingchuan_road', levelMin: 15, levelMax: 23, unlockLevel: 15, tag: '遊俠', mods: m(0.9, 1.1, 0.7, { agi: 1.25, dex: 1.15 }), expMult: 1.2, dropMult: 1.3, lootBonus: 0.4, fame: 4, art: 'ranger' }),
  def({ id: 'turban_chief', name: '黃巾渠帥', description: '黃巾軍的一方渠帥,雖兵敗仍擁眾數千。', regionId: 'yingchuan_road', levelMin: 17, levelMax: 25, unlockLevel: 17, tag: '首領', mods: m(1, 1, 1), fame: 10, boss: true, art: 'chief' }),
  // ---- 兗州平原
  def({ id: 'rebel', name: '亂兵', description: '失了主將的亂兵,劫掠成性。', regionId: 'yanzhou_plain', levelMin: 17, levelMax: 25, unlockLevel: 17, tag: '槍兵', mods: m(1.0, 1.0, 1.0), goldMult: 1.3, fame: 3, art: 'soldier' }),
  def({ id: 'scout_cav', name: '騎兵斥候', description: '來去飄忽的輕騎,專打落單的人。', regionId: 'yanzhou_plain', levelMin: 18, levelMax: 26, unlockLevel: 18, tag: '騎兵', mods: m(0.9, 1.05, 0.7, { agi: 1.2, dex: 1.1 }), expMult: 1.2, dropMult: 1.3, lootBonus: 0.4, fame: 4, art: 'cavalry' }),
  def({ id: 'officer', name: '敵軍校尉', description: '一軍之中的中堅將領,身經百戰。', regionId: 'yanzhou_plain', levelMin: 20, levelMax: 28, unlockLevel: 20, tag: '首領', mods: m(1, 1, 1), fame: 12, boss: true, art: 'officer' }),
  // ---- 邙山廢墟
  def({ id: 'outlaw', name: '亡命徒', description: '躲進陵墓的亡命之徒,為了財寶什麼都敢做。', regionId: 'mang_ruins', levelMin: 21, levelMax: 29, unlockLevel: 21, tag: '遊俠', mods: m(1.0, 1.0, 0.9), goldMult: 1.5, dropMult: 1.5, fame: 4, art: 'ranger' }),
  def({ id: 'heavy', name: '重步兵', description: '披掛重甲的老兵,刀槍難入。', regionId: 'mang_ruins', levelMin: 22, levelMax: 30, unlockLevel: 22, tag: '重步兵', mods: m(1.05, 1.0, 1.15, { agi: 0.8 }), expMult: 1.2, dropMult: 1.4, lootBonus: 0.5, fame: 5, art: 'brute' }),
  def({ id: 'old_general', name: '前朝名將', description: '傳說中葬在邙山的名將,亡魂不肯安息。', regionId: 'mang_ruins', levelMin: 24, levelMax: 32, unlockLevel: 24, tag: '首領', mods: m(1, 1, 1), fame: 15, boss: true, art: 'officer' }),
];
