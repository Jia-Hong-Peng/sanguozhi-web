import type { Affix, ItemTemplate } from '@sgz/core';

/**
 * 裝備範本。名稱取自世界框架:武器階梯(環首刀、柳葉刀、雙槍、鎖鏈球…)與飾品階梯(翡翠、紅玉、碧玉…)。
 * minLevel / maxLevel 是可以掉落的物品等級範圍。
 */
export const itemTemplates: ItemTemplate[] = [
  // 武器
  { id: 'wpn_mugun', name: '木棍', slot: 'weapon', minLevel: 1, maxLevel: 6, weight: 10, power: 3 },
  { id: 'wpn_huanshou', name: '環首刀', slot: 'weapon', minLevel: 1, maxLevel: 10, weight: 10, power: 8 },
  { id: 'wpn_liuye', name: '柳葉刀', slot: 'weapon', minLevel: 5, maxLevel: 16, weight: 10, power: 8 },
  { id: 'wpn_shuangqiang', name: '雙槍', slot: 'weapon', minLevel: 8, maxLevel: 20, weight: 8, power: 10 },
  { id: 'wpn_suolian', name: '鎖鏈球', slot: 'weapon', minLevel: 10, maxLevel: 25, weight: 8, power: 13 },
  // 盾牌
  { id: 'shd_mudun', name: '木盾', slot: 'shield', minLevel: 1, maxLevel: 8, weight: 8, power: 3, block: 0.08 },
  { id: 'shd_tengpai', name: '藤牌', slot: 'shield', minLevel: 5, maxLevel: 16, weight: 8, power: 5, block: 0.1 },
  { id: 'shd_tiedun', name: '鐵盾', slot: 'shield', minLevel: 10, maxLevel: 25, weight: 6, power: 8, block: 0.12 },
  // 頭盔
  { id: 'hlm_bujin', name: '布巾', slot: 'helmet', minLevel: 1, maxLevel: 8, weight: 8, power: 2 },
  { id: 'hlm_pikui', name: '皮盔', slot: 'helmet', minLevel: 4, maxLevel: 14, weight: 8, power: 4 },
  { id: 'hlm_tiekui', name: '鐵盔', slot: 'helmet', minLevel: 10, maxLevel: 25, weight: 6, power: 7 },
  // 胸甲
  { id: 'chs_buyi', name: '布衣', slot: 'chest', minLevel: 1, maxLevel: 8, weight: 8, power: 3 },
  { id: 'chs_pijia', name: '皮甲', slot: 'chest', minLevel: 4, maxLevel: 14, weight: 8, power: 6 },
  { id: 'chs_tengjia', name: '藤甲', slot: 'chest', minLevel: 8, maxLevel: 20, weight: 6, power: 9 },
  { id: 'chs_tiejia', name: '鐵甲', slot: 'chest', minLevel: 12, maxLevel: 25, weight: 6, power: 12 },
  // 手套
  { id: 'glv_bushou', name: '布手套', slot: 'gloves', minLevel: 1, maxLevel: 10, weight: 8, power: 2 },
  { id: 'glv_pihuwan', name: '皮護腕', slot: 'gloves', minLevel: 8, maxLevel: 25, weight: 8, power: 5 },
  // 鞋
  { id: 'bts_caoxie', name: '草鞋', slot: 'boots', minLevel: 1, maxLevel: 10, weight: 8, power: 2 },
  { id: 'bts_pixue', name: '皮靴', slot: 'boots', minLevel: 8, maxLevel: 25, weight: 8, power: 5 },
  // 戒指與護符(沒有基礎數值,只靠詞綴)
  { id: 'rng_feicui', name: '翡翠戒', slot: 'ring', minLevel: 1, maxLevel: 12, weight: 6, power: 0 },
  { id: 'rng_hongyu', name: '紅玉戒', slot: 'ring', minLevel: 8, maxLevel: 25, weight: 6, power: 0 },
  { id: 'amu_yupei', name: '玉佩', slot: 'amulet', minLevel: 1, maxLevel: 12, weight: 6, power: 0 },
  { id: 'amu_biyu', name: '碧玉佩', slot: 'amulet', minLevel: 8, maxLevel: 25, weight: 6, power: 0 },
  // 高階(20 級以後)
  { id: 'wpn_qilinya', name: '麒麟牙', slot: 'weapon', minLevel: 18, maxLevel: 35, weight: 8, power: 17 },
  { id: 'wpn_liuxing', name: '流星鎚', slot: 'weapon', minLevel: 24, maxLevel: 40, weight: 8, power: 21 },
  { id: 'shd_xuandun', name: '玄鐵盾', slot: 'shield', minLevel: 20, maxLevel: 40, weight: 6, power: 11, block: 0.14 },
  { id: 'hlm_hutou', name: '虎頭盔', slot: 'helmet', minLevel: 20, maxLevel: 40, weight: 6, power: 10 },
  { id: 'chs_xuanjia', name: '玄甲', slot: 'chest', minLevel: 22, maxLevel: 40, weight: 6, power: 16 },
  { id: 'glv_tiehushou', name: '鐵護手', slot: 'gloves', minLevel: 18, maxLevel: 40, weight: 8, power: 8 },
  { id: 'bts_tiexue', name: '鐵靴', slot: 'boots', minLevel: 18, maxLevel: 40, weight: 8, power: 8 },
  { id: 'rng_biyu', name: '碧玉戒', slot: 'ring', minLevel: 20, maxLevel: 40, weight: 6, power: 0 },
  { id: 'amu_baiyu', name: '白玉環', slot: 'amulet', minLevel: 20, maxLevel: 40, weight: 6, power: 0 },
  // 頂階(36 級以後)
  { id: 'wpn_jinshe', name: '金蛇劍', slot: 'weapon', minLevel: 34, maxLevel: 60, weight: 8, power: 27 },
  { id: 'wpn_xuantie', name: '玄鐵劍', slot: 'weapon', minLevel: 44, maxLevel: 60, weight: 8, power: 33 },
  { id: 'shd_longlin', name: '龍鱗盾', slot: 'shield', minLevel: 36, maxLevel: 60, weight: 6, power: 15, block: 0.16 },
  { id: 'hlm_longshou', name: '龍首盔', slot: 'helmet', minLevel: 36, maxLevel: 60, weight: 6, power: 15 },
  { id: 'chs_longlin', name: '龍鱗甲', slot: 'chest', minLevel: 36, maxLevel: 60, weight: 6, power: 22 },
  { id: 'glv_longzhua', name: '龍爪護手', slot: 'gloves', minLevel: 36, maxLevel: 60, weight: 8, power: 12 },
  { id: 'bts_yunxue', name: '雲靴', slot: 'boots', minLevel: 36, maxLevel: 60, weight: 8, power: 12 },
  { id: 'rng_zhenzhu', name: '真珠戒', slot: 'ring', minLevel: 36, maxLevel: 60, weight: 6, power: 0 },
  { id: 'amu_jinerzhui', name: '金耳墜', slot: 'amulet', minLevel: 36, maxLevel: 60, weight: 6, power: 0 },
  // 神器:只能從關隘首領或神兵配方取得,一律是神器品質。名稱取自三國誌NET 的名器。
  { id: 'uni_yitian', name: '倚天劍', slot: 'weapon', minLevel: 25, maxLevel: 60, weight: 1, power: 26, unique: true },
  { id: 'uni_shuangjian', name: '雌雄雙劍', slot: 'weapon', minLevel: 28, maxLevel: 60, weight: 1, power: 29, unique: true },
  { id: 'uni_qinglong', name: '青龍偃月刀', slot: 'weapon', minLevel: 30, maxLevel: 60, weight: 1, power: 33, unique: true },
  { id: 'uni_fangtian', name: '方天畫戟', slot: 'weapon', minLevel: 35, maxLevel: 60, weight: 1, power: 38, unique: true },
  { id: 'uni_zhangba', name: '丈八蛇矛', slot: 'weapon', minLevel: 38, maxLevel: 60, weight: 1, power: 41, unique: true },
  { id: 'uni_guding', name: '古錠刀', slot: 'weapon', minLevel: 42, maxLevel: 60, weight: 1, power: 45, unique: true },
];

export const affixes: Affix[] = [
  { id: 'p_str', name: '勇猛的', kind: 'prefix', stat: 'str' },
  { id: 'p_dex', name: '靈巧的', kind: 'prefix', stat: 'dex' },
  { id: 'p_agi', name: '迅捷的', kind: 'prefix', stat: 'agi' },
  { id: 'p_con', name: '堅韌的', kind: 'prefix', stat: 'con' },
  { id: 'p_cha', name: '魅惑的', kind: 'prefix', stat: 'cha' },
  { id: 'p_int', name: '睿智的', kind: 'prefix', stat: 'int' },
  { id: 'p_crit', name: '鋒利的', kind: 'prefix', stat: 'crit' },
  { id: 'p_armor', name: '厚實的', kind: 'prefix', stat: 'armor' },
  { id: 's_str', name: '猛虎', kind: 'suffix', stat: 'str' },
  { id: 's_dex', name: '神射', kind: 'suffix', stat: 'dex' },
  { id: 's_agi', name: '飛燕', kind: 'suffix', stat: 'agi' },
  { id: 's_con', name: '磐石', kind: 'suffix', stat: 'con' },
  { id: 's_cha', name: '鳳儀', kind: 'suffix', stat: 'cha' },
  { id: 's_int', name: '麒麟', kind: 'suffix', stat: 'int' },
  { id: 's_crit', name: '破陣', kind: 'suffix', stat: 'crit' },
  { id: 's_armor', name: '鐵壁', kind: 'suffix', stat: 'armor' },
];

export const starterWeaponTemplateId = 'wpn_huanshou';
