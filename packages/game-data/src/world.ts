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
  neighbors: string[];
  /** 階段 1 只有新野可玩 */
  playable: boolean;
  regions: Region[];
}

/** 城池取自三國誌NET 的城名與相鄰關係(起始子集)。 */
export const cities: City[] = [
  {
    id: 'xinye',
    name: '新野',
    neighbors: ['wan', 'xiangyang'],
    playable: true,
    regions: [
      {
        id: 'xinye_suburb',
        name: '新野郊外',
        description: '城外的荒野與樹林,野獸與落草的山賊出沒。',
        unlockLevel: 1,
      },
    ],
  },
  { id: 'xiangyang', name: '襄陽', neighbors: ['xinye', 'jiangling', 'jiangxia'], playable: false, regions: [] },
  { id: 'wan', name: '宛', neighbors: ['xinye', 'xuchang', 'luoyang'], playable: false, regions: [] },
  { id: 'xuchang', name: '許昌', neighbors: ['wan', 'chenliu', 'luoyang'], playable: false, regions: [] },
  { id: 'chenliu', name: '陳留', neighbors: ['xuchang', 'puyang'], playable: false, regions: [] },
  { id: 'luoyang', name: '洛陽', neighbors: ['wan', 'xuchang', 'changan'], playable: false, regions: [] },
];

export const startCityId = 'xinye';

export const startYear = 170;

const mods = (hp: number, dmg: number, armor: number, attrs: EnemyDef['mods']['attrs'] = {}) => ({
  hp,
  dmg,
  armor,
  attrs,
});

export const enemies: EnemyDef[] = [
  {
    id: 'rat',
    name: '野鼠',
    description: '糧倉邊的大老鼠,咬人很痛,但不難對付。',
    regionId: 'xinye_suburb',
    levelMin: 1,
    levelMax: 2,
    unlockLevel: 1,
    tag: '野獸',
    mods: mods(0.4, 0.45, 0, { agi: 1.2 }),
    expMult: 1,
    goldMult: 0.8,
    dropMult: 0.8,
    lootBonus: 0,
    fame: 1,
    art: 'rat',
  },
  {
    id: 'boar',
    name: '野豬',
    description: '皮厚力大的野豬,衝撞起來連木盾都擋不住。',
    regionId: 'xinye_suburb',
    levelMin: 2,
    levelMax: 5,
    unlockLevel: 3,
    tag: '野獸',
    mods: mods(1.2, 1.0, 0.6, { str: 1.2, agi: 0.8 }),
    expMult: 1,
    goldMult: 1,
    dropMult: 1,
    lootBonus: 0,
    fame: 1,
    art: 'boar',
  },
  {
    id: 'wolf',
    name: '山狼',
    description: '成群出沒的山狼,動作敏捷,專挑落單的旅人下手。',
    regionId: 'xinye_suburb',
    levelMin: 4,
    levelMax: 8,
    unlockLevel: 5,
    tag: '野獸',
    mods: mods(0.9, 1.1, 0.3, { agi: 1.3, dex: 1.1 }),
    expMult: 1.1,
    goldMult: 1,
    dropMult: 1.1,
    lootBonus: 0.2,
    fame: 2,
    art: 'wolf',
  },
  {
    id: 'bandit',
    name: '山賊小卒',
    description: '落草為寇的潰兵,手裡的刀劍多半是搶來的。',
    regionId: 'xinye_suburb',
    levelMin: 6,
    levelMax: 12,
    unlockLevel: 7,
    tag: '槍兵',
    mods: mods(1.0, 1.0, 1.0),
    expMult: 1.3,
    goldMult: 1.4,
    dropMult: 1.6,
    lootBonus: 0.5,
    fame: 3,
    art: 'bandit',
  },
];
