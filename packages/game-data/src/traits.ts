import type { TraitDef } from '@sgz/core';

/**
 * 招牌特技。全部原創:名稱取自史書裡對這些人的評語或常見的成語,效果與數值是本專案自己訂的。
 * - 獨門(teachable: false):奇才級人物各一個,玩家學不到。
 * - 可傳授(teachable: true):其餘人物依職分共用,交情到相熟、並做到 need 的條件就能拜師學會。
 * 強度的基準:一個可傳授特技大約等於 6–8% 的戰力;獨門特技略高。
 */
const t = (d: TraitDef): TraitDef => d;

export const traits: TraitDef[] = [
  // ---- 可傳授 ----
  t({ id: 'tr_charge', name: '陷陣', lore: '第一通鼓還沒停,人已經在敵陣裡了。', fx: { openDmg: 0.1 }, teachable: true, need: { stat: 'bosses', count: 30 } }),
  t({ id: 'tr_pursue', name: '破竹', lore: '裂開了頭幾節,後面就順著刀勢走。', fx: { execute: 0.2 }, teachable: true, need: { stat: 'wins', count: 800 } }),
  t({ id: 'tr_keen', name: '驍銳', lore: '兵器不離手的人,出手自然比別人重一分。', fx: { dmg: 0.05 }, teachable: true, need: { stat: 'wins', count: 600 } }),
  t({ id: 'tr_swift', name: '輕捷', lore: '三日五百,六日一千。快,本身就是兵法。', fx: { agi: 0.12 }, teachable: true, need: { stat: 'wins', count: 1000 } }),
  t({ id: 'tr_wall', name: '堅壁', lore: '守得住,才談得上別的。', fx: { taken: 0.05 }, teachable: true, need: { stat: 'dungeons', count: 10 } }),
  t({ id: 'tr_stand', name: '死戰', lore: '退無可退的時候,反而看得最清楚。', fx: { lowHpDmg: 0.25 }, teachable: true, need: { stat: 'bosses', count: 50 } }),
  t({ id: 'tr_steady', name: '持重', lore: '甲要厚,心要穩,腳步不能亂。', fx: { armor: 0.15 }, teachable: true, need: { stat: 'dungeons', count: 5 } }),
  t({ id: 'tr_plan', name: '運籌', lore: '仗在開打之前,就已經打完一半。', fx: { sp: 0.15 }, teachable: true, need: { stat: 'level', count: 30 } }),
  t({ id: 'tr_rest', name: '養銳', lore: '不急著出手的人,氣總是比較長。', fx: { spRegen: 0.04 }, teachable: true, need: { stat: 'fame', count: 300 } }),
  t({ id: 'tr_drum', name: '鼓行', lore: '鼓聲整齊,隊伍就整齊。', fx: { allyDmg: 0.04 }, teachable: true, need: { stat: 'fame', count: 500 } }),
  t({ id: 'tr_soothe', name: '撫循', lore: '士卒知道有人顧著他們,陣腳就不會散。', fx: { allyArmor: 0.12 }, teachable: true, need: { stat: 'fame', count: 800 } }),
  t({ id: 'tr_medic', name: '岐黃', lore: '同一帖藥,火候對了,效力差一倍。', fx: { heal: 0.2 }, teachable: true, need: { stat: 'level', count: 25 } }),
  t({ id: 'tr_breath', name: '調息', lore: '一呼一吸之間,把亂掉的氣收回來。', fx: { regen: 0.025 }, teachable: true, need: { stat: 'dungeons', count: 15 } }),

  // ---- 獨門 ----
  t({ id: 'ts_caocao', name: '唯才是舉', lore: '不問出身,只問能不能用。', fx: { allyDmg: 0.06, allyArmor: 0.06 }, teachable: false }),
  t({ id: 'ts_zhangliao', name: '威震逍遙', lore: '八百人衝進十萬人的營盤,天亮才出來。', fx: { openDmg: 0.2 }, teachable: false }),
  t({ id: 'ts_jiaxu', name: '算無遺策', lore: '他很少開口,開口的時候事情多半已經定了。', fx: { execute: 0.2, taken: 0.05 }, teachable: false }),
  t({ id: 'ts_simayi', name: '鷹視狼顧', lore: '能等的人,最後總是等到了。', fx: { regen: 0.02, taken: 0.06 }, teachable: false }),
  t({ id: 'ts_liubei', name: '弘毅寬厚', lore: '跟著他的人,敗了也不肯散。', fx: { heal: 0.25, allyArmor: 0.08 }, teachable: false }),
  t({ id: 'ts_guanyu', name: '威震華夏', lore: '刮骨的時候,他還在下棋。', fx: { dmg: 0.1, stunImmune: true }, teachable: false }),
  t({ id: 'ts_zhangfei', name: '據水斷橋', lore: '一個人,一座橋,沒有人敢先過來。', fx: { taken: 0.08, lowHpDmg: 0.15 }, teachable: false }),
  t({ id: 'ts_zhaoyun', name: '一身是膽', lore: '營門大開,偃旗息鼓,追兵反而不敢進。', fx: { agi: 0.15, taken: 0.06 }, teachable: false }),
  t({ id: 'ts_zhugeliang', name: '鞠躬盡瘁', lore: '事無巨細,都要自己看過一遍。', fx: { sp: 0.2, spRegen: 0.04 }, teachable: false }),
  t({ id: 'ts_machao', name: '信著北土', lore: '西邊的部落聽到他的名字,就願意出兵。', fx: { openDmg: 0.12, agi: 0.1 }, teachable: false }),
  t({ id: 'ts_sunce', name: '轉鬥千里', lore: '從淮水打到會稽,沒有停過。', fx: { dmg: 0.04, openDmg: 0.12 }, teachable: false }),
  t({ id: 'ts_sunquan', name: '坐斷東南', lore: '守成比開創難,他守了五十年。', fx: { allyArmor: 0.18 }, teachable: false }),
  t({ id: 'ts_zhouyu', name: '談笑破敵', lore: '風向一變,他就知道今晚該點火了。', fx: { execute: 0.35 }, teachable: false }),
  t({ id: 'ts_luxun', name: '忍辱負重', lore: '讓對手以為他只是個書生,是他的第一計。', fx: { sp: 0.15, execute: 0.15 }, teachable: false }),
  t({ id: 'ts_lvbu', name: '轅門射戟', lore: '一百五十步外,一箭正中戟上的小枝。', fx: { dmg: 0.14 }, teachable: false }),
  t({ id: 'ts_dongzhuo', name: '左右馳射', lore: '兩邊各帶一張弓,馬上左右開射。', fx: { lowHpDmg: 0.4 }, teachable: false }),
  t({ id: 'ts_yuanshao', name: '四世三公', lore: '門生故吏遍天下,一聲號召就有人響應。', fx: { allyDmg: 0.08 }, teachable: false }),
];

export const traitById = new Map(traits.map((x) => [x.id, x]));

/** 每位歷史人物的招牌特技。 */
export const figureTrait: Record<string, string> = {
  caocao: 'ts_caocao',
  zhangliao: 'ts_zhangliao',
  jiaxu: 'ts_jiaxu',
  simayi: 'ts_simayi',
  liubei: 'ts_liubei',
  guanyu: 'ts_guanyu',
  zhangfei: 'ts_zhangfei',
  zhaoyun: 'ts_zhaoyun',
  zhugeliang: 'ts_zhugeliang',
  machao: 'ts_machao',
  sunce: 'ts_sunce',
  sunquan: 'ts_sunquan',
  zhouyu: 'ts_zhouyu',
  luxun: 'ts_luxun',
  lvbu: 'ts_lvbu',
  dongzhuo: 'ts_dongzhuo',
  yuanshao: 'ts_yuanshao',

  xiahoudun: 'tr_stand',
  xiahouyuan: 'tr_swift',
  caoren: 'tr_wall',
  dianwei: 'tr_stand',
  xuchu: 'tr_steady',
  xuhuang: 'tr_keen',
  zhanghe: 'tr_pursue',
  guojia: 'tr_plan',
  xunyu: 'tr_soothe',
  xunyou: 'tr_plan',
  chengyu: 'tr_rest',
  caopi: 'tr_drum',
  huatuo: 'tr_medic',
  zhangzhongjing: 'tr_breath',
  huangzhong: 'tr_pursue',
  weiyan: 'tr_charge',
  pangtong: 'tr_rest',
  fazheng: 'tr_drum',
  jiangwei: 'tr_keen',
  sunshangxiang: 'tr_swift',
  zhangjiao: 'tr_rest',
  sunjian: 'tr_charge',
  lusu: 'tr_soothe',
  lvmeng: 'tr_pursue',
  taishici: 'tr_keen',
  ganning: 'tr_charge',
  huanggai: 'tr_stand',
  yuanshu: 'tr_drum',
  liubiao: 'tr_soothe',
  liuyan: 'tr_soothe',
  liuzhang: 'tr_soothe',
  gongsunzan: 'tr_swift',
  taoqian: 'tr_soothe',
  kongrong: 'tr_rest',
  matteng: 'tr_keen',
  zhanglu: 'tr_breath',
  huangfusong: 'tr_wall',
  zhujun: 'tr_steady',
  luzhi: 'tr_plan',
  dengai: 'tr_swift',
  zhonghui: 'tr_plan',
};

export const traitOfFigure = (figureId: string): TraitDef | null => traitById.get(figureTrait[figureId] ?? '') ?? null;
