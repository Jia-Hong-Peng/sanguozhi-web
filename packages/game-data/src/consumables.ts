import type { Attr, ConsumableDef } from '@sgz/core';

const buff = (kind: string, name: string, attr: Attr, desc: string): ConsumableDef => ({
  kind,
  name,
  description: desc,
  type: 'buff',
  attr,
});

/** 道具。回復藥直接回復生命;增益藥提供限時的屬性加成(計謀)。 */
export const consumables: ConsumableDef[] = [
  { kind: 'heal_small', name: '金創藥(小)', description: '止血生肌,回復一小段生命。', type: 'heal', size: 'small' },
  { kind: 'heal_medium', name: '金創藥(中)', description: '軍中常備的傷藥,回復大半生命。', type: 'heal', size: 'medium' },
  { kind: 'heal_large', name: '金創藥(大)', description: '名醫調製的秘藥,一服回滿。', type: 'heal', size: 'large' },
  buff('buff_str', '虎骨酒', 'str', '一壺烈酒下肚,力氣大增。'),
  buff('buff_dex', '明目湯', 'dex', '眼明手穩,出手更準。'),
  buff('buff_agi', '輕身散', 'agi', '身輕如燕,閃避更靈活。'),
  buff('buff_con', '固元丹', 'con', '固本培元,筋骨更結實。'),
  buff('buff_cha', '醉月酒', 'cha', '酒酣耳熱,氣勢逼人。'),
  buff('buff_int', '安神茶', 'int', '心神安定,思慮清明。'),
  { kind: 'boon_exp', name: '兵書摘要', description: '出戰前翻一遍前人的心得,打完記得比較牢。', type: 'boon', boon: 'exp' },
  { kind: 'boon_gold', name: '行商路引', description: '有了路引,戰利品能賣到比較好的價錢。', type: 'boon', boon: 'gold' },
  { kind: 'boon_drop', name: '尋寶圖', description: '照著圖上的記號找,比較容易翻到好東西。', type: 'boon', boon: 'drop' },
];

export const consumableByKind = new Map(consumables.map((c) => [c.kind, c]));
