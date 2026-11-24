import { SLOTS, SLOT_NAMES, type Recipe } from '@sgz/core';

const tiers = [
  { tier: 'normal' as const, prefix: '', minLevel: 1 },
  { tier: 'fine' as const, prefix: '精鍛', minLevel: 10 },
  { tier: 'master' as const, prefix: '神鍛', minLevel: 20 },
];

/** 鍛造配方:每個部位三個等級,另外有四張神兵譜。結果由同一個裝備產生器擲出。 */
export const recipes: Recipe[] = [
  ...SLOTS.flatMap((slot) =>
    tiers.map((t) => ({
      id: `${t.tier}_${slot}`,
      name: t.tier === 'normal' ? `鍛造${SLOT_NAMES[slot]}` : `${t.prefix}${SLOT_NAMES[slot]}`,
      slot,
      tier: t.tier,
      minLevel: t.minLevel,
    })),
  ),
  { id: 'uni_yitian', name: '神兵譜·倚天劍', slot: 'weapon', tier: 'master', minLevel: 25, uniqueTemplateId: 'uni_yitian', extraEssence: 20 },
  { id: 'uni_shuangjian', name: '神兵譜·雌雄雙劍', slot: 'weapon', tier: 'master', minLevel: 28, uniqueTemplateId: 'uni_shuangjian', extraEssence: 30 },
  { id: 'uni_qinglong', name: '神兵譜·青龍偃月刀', slot: 'weapon', tier: 'master', minLevel: 30, uniqueTemplateId: 'uni_qinglong', extraEssence: 40 },
  { id: 'uni_fangtian', name: '神兵譜·方天畫戟', slot: 'weapon', tier: 'master', minLevel: 35, uniqueTemplateId: 'uni_fangtian', extraEssence: 60 },
  { id: 'uni_zhangba', name: '神兵譜·丈八蛇矛', slot: 'weapon', tier: 'master', minLevel: 38, uniqueTemplateId: 'uni_zhangba', extraEssence: 80 },
  { id: 'uni_guding', name: '神兵譜·古錠刀', slot: 'weapon', tier: 'master', minLevel: 42, uniqueTemplateId: 'uni_guding', extraEssence: 100 },
];

export const recipeById = new Map(recipes.map((r) => [r.id, r]));
