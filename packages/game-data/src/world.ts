import type { EnemyDef } from '@sgz/core';

export interface Region {
  id: string;
  name: string;
  description: string;
  unlockLevel: number;
  /** 出征敵人取自哪一組區域(預設是自己的 id)。新增的城池借用既有的敵人組,不另寫一份。 */
  poolId?: string;
}

export interface City {
  id: string;
  name: string;
  description: string;
  neighbors: string[];
  /** 商店物品等級的城池加成:越往後的城池,鐵匠賣的貨越好 */
  shopLevelBonus: number;
  regions: Region[];
  /** 大地圖上的位置(0–1000 × 0–760,北在上) */
  x: number;
  y: number;
  /** 城池規模:決定初始的人口、金、糧、兵力 */
  size: 'capital' | 'large' | 'medium' | 'small';
  /** 開局屬於哪個勢力 */
  faction: string;
}

const R = (id: string, name: string, description: string, unlockLevel: number, poolId?: string): Region => ({ id, name, description, unlockLevel, ...(poolId ? { poolId } : {}) });

/** 城池取自三國誌NET 的城名與相鄰關係(挑選其中 21 座),座標是本專案自己畫的示意位置。 */
export const cities: City[] = [
  { id: 'xinye', name: '新野', description: '荊州北境的小城,南來北往的商旅都在這裡歇腳。', neighbors: ['wan', 'xiangyang', 'runan'], shopLevelBonus: 0, regions: [R('xinye_suburb', '新野郊外', '城外的荒野與樹林,野獸與落草的山賊出沒。', 1)], x: 470, y: 500, size: 'small', faction: 'jing' },
  { id: 'xiangyang', name: '襄陽', description: '荊州治所,依山傍水,富庶而安穩。', neighbors: ['xinye', 'jiangling', 'jiangxia'], shopLevelBonus: 0, regions: [R('jingzhou_path', '荊州山道', '通往襄陽的山間小路,猛虎與山賊盤踞。', 6)], x: 450, y: 585, size: 'large', faction: 'jing' },
  { id: 'wan', name: '宛', description: '南陽郡治,黃巾餘波未平,流民四處可見。', neighbors: ['xinye', 'xuchang', 'luoyang', 'hanzhong'], shopLevelBonus: 1, regions: [R('wan_wilds', '宛城荒野', '荒廢的田地,流民與黃巾殘黨在此聚集。', 9)], x: 460, y: 430, size: 'medium', faction: 'yu' },
  { id: 'xuchang', name: '許昌', description: '潁川重鎮,豪強林立,人才輩出。', neighbors: ['wan', 'chenliu', 'luoyang', 'runan'], shopLevelBonus: 1, regions: [R('yingchuan_road', '潁川道', '豪強的私兵與遊俠往來,黃巾渠帥藏身其間。', 13)], x: 585, y: 385, size: 'large', faction: 'yu' },
  { id: 'chenliu', name: '陳留', description: '兗州要地,平原千里,兵家必爭。', neighbors: ['xuchang', 'puyang', 'luoyang'], shopLevelBonus: 2, regions: [R('yanzhou_plain', '兗州平原', '一馬平川,亂兵與斥候騎兵橫行。', 17)], x: 625, y: 320, size: 'medium', faction: 'yu' },
  { id: 'luoyang', name: '洛陽', description: '帝都,繁華之下暗流洶湧。', neighbors: ['wan', 'xuchang', 'changan', 'chenliu', 'jinyang'], shopLevelBonus: 2, regions: [R('mang_ruins', '邙山廢墟', '歷代陵墓所在,亡命徒與前朝名將的亡魂出沒。', 21)], x: 475, y: 300, size: 'capital', faction: 'court' },
  { id: 'jiangling', name: '江陵', description: '長江中游的水陸要衝,舟楫往來不絕。', neighbors: ['xiangyang', 'chengdu', 'changsha'], shopLevelBonus: 1, regions: [R('jiangling_banks', '江陵江畔', '蘆葦蕩裡水賊出沒,漁村夜裡不敢點燈。', 6, 'jingzhou_path')], x: 385, y: 650, size: 'large', faction: 'jing' },
  { id: 'jiangxia', name: '江夏', description: '漢水入江之處,商船雲集,也有不少私鹽販子。', neighbors: ['xiangyang', 'changsha', 'shouchun', 'jianye'], shopLevelBonus: 1, regions: [R('jiangxia_marsh', '江夏澤國', '水澤縱橫,盜匪藏身蘆葦深處。', 7, 'jingzhou_path')], x: 560, y: 625, size: 'medium', faction: 'jing' },
  { id: 'changsha', name: '長沙', description: '湘江之畔的南方重鎮,山越出沒。', neighbors: ['jiangling', 'jiangxia'], shopLevelBonus: 1, regions: [R('changsha_hills', '長沙山地', '山越與猛獸盤踞的丘陵地帶。', 8, 'jingzhou_path')], x: 455, y: 700, size: 'medium', faction: 'jing' },
  { id: 'runan', name: '汝南', description: '豫州南部,物產豐饒,豪族私兵眾多。', neighbors: ['xuchang', 'shouchun', 'xinye'], shopLevelBonus: 1, regions: [R('runan_fields', '汝南田野', '收成之後,流寇與逃兵在田間打劫。', 10, 'wan_wilds')], x: 650, y: 465, size: 'medium', faction: 'yu' },
  { id: 'shouchun', name: '壽春', description: '淮南重鎮,水路四通八達。', neighbors: ['runan', 'xiapi', 'jianye', 'jiangxia'], shopLevelBonus: 2, regions: [R('huainan_road', '淮南道', '淮水兩岸的亂兵與水匪。', 14, 'yingchuan_road')], x: 715, y: 500, size: 'large', faction: 'jiang' },
  { id: 'jianye', name: '建業', description: '江東都會,臨江帶海,舟師精銳。', neighbors: ['shouchun', 'jiangxia'], shopLevelBonus: 2, regions: [R('jiangdong_coast', '江東海濱', '海盜與私梟出沒的沿岸。', 15, 'yingchuan_road')], x: 830, y: 560, size: 'capital', faction: 'jiang' },
  { id: 'xiapi', name: '下邳', description: '徐州要地,四面環水,易守難攻。', neighbors: ['puyang', 'shouchun'], shopLevelBonus: 2, regions: [R('xuzhou_plain', '徐州平野', '平野上亂兵與騎兵橫行。', 18, 'yanzhou_plain')], x: 790, y: 380, size: 'medium', faction: 'jiang' },
  { id: 'puyang', name: '濮陽', description: '黃河南岸的重鎮,北望冀州。', neighbors: ['chenliu', 'ye', 'xiapi'], shopLevelBonus: 2, regions: [R('puyang_banks', '濮陽河岸', '河岸的亂兵與逃亡的流民。', 18, 'yanzhou_plain')], x: 700, y: 270, size: 'medium', faction: 'ji' },
  { id: 'ye', name: '鄴', description: '冀州治所,城高池深,糧草充足。', neighbors: ['puyang', 'jinyang', 'beiping'], shopLevelBonus: 3, regions: [R('ji_plain', '冀州平原', '一望無際的平原,騎兵來去如風。', 19, 'yanzhou_plain')], x: 655, y: 190, size: 'capital', faction: 'ji' },
  { id: 'beiping', name: '北平', description: '北疆邊城,胡騎窺伺,民風強悍。', neighbors: ['ye'], shopLevelBonus: 3, regions: [R('beiping_steppe', '北平草原', '胡騎與馬賊出沒的草原。', 22, 'mang_ruins')], x: 800, y: 100, size: 'medium', faction: 'ji' },
  { id: 'jinyang', name: '晉陽', description: '并州重鎮,山川險固,兵強馬壯。', neighbors: ['ye', 'luoyang'], shopLevelBonus: 3, regions: [R('bing_mountains', '并州山地', '山中胡匪與亡命徒藏身之處。', 22, 'mang_ruins')], x: 520, y: 150, size: 'large', faction: 'ji' },
  { id: 'changan', name: '長安', description: '西京舊都,關中沃野,殘存著前朝的氣象。', neighbors: ['luoyang', 'tianshui', 'hanzhong'], shopLevelBonus: 3, regions: [R('guanzhong_ruins', '關中廢墟', '舊宮殿與荒墳之間,亡命徒與亡魂出沒。', 23, 'mang_ruins')], x: 320, y: 320, size: 'capital', faction: 'court' },
  { id: 'tianshui', name: '天水', description: '涼州東境,羌胡雜處,民風剽悍。', neighbors: ['changan', 'hanzhong'], shopLevelBonus: 3, regions: [R('tianshui_gorge', '天水山谷', '羌胡游騎往來的險峻山谷。', 22, 'mang_ruins')], x: 195, y: 270, size: 'medium', faction: 'court' },
  { id: 'hanzhong', name: '漢中', description: '蜀道咽喉,米倉之地,易守難攻。', neighbors: ['changan', 'tianshui', 'chengdu', 'wan'], shopLevelBonus: 2, regions: [R('hanzhong_valley', '漢中谷地', '棧道旁的山賊與五斗米道餘黨。', 13, 'yingchuan_road')], x: 285, y: 430, size: 'large', faction: 'yi' },
  { id: 'chengdu', name: '成都', description: '益州治所,天府之國,物阜民豐。', neighbors: ['hanzhong', 'jiangling'], shopLevelBonus: 2, regions: [R('shu_roads', '蜀道', '蜀道上的盜匪與山中猛獸。', 14, 'yingchuan_road')], x: 130, y: 530, size: 'capital', faction: 'yi' },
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
