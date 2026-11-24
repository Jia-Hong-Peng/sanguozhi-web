/**
 * 每週試煉:這一週闖關隘時可以選擇「接受試煉」,敵人帶一種強化;每週第一次通關有額外獎勵。全部原創。
 * 每週輪一種,順序固定(第幾週 % 種類數)。
 */
export interface TrialDef {
  id: string;
  name: string;
  description: string;
  /** 敵人生命、傷害的倍率 */
  hp: number;
  dmg: number;
}

export const trials: TrialDef[] = [
  { id: 'iron_wall', name: '銅牆鐵壁', description: '守軍換上重甲、加固了工事,比平常耐打得多。', hp: 1.25, dmg: 1 },
  { id: 'sharp_blades', name: '兵鋒正銳', description: '守軍剛領到新磨的兵器,下手比平常重。', hp: 1, dmg: 1.15 },
  { id: 'picked_troops', name: '精兵雲集', description: '這一週守關的全是挑出來的老兵,又耐打又下手重。', hp: 1.12, dmg: 1.08 },
  { id: 'last_stand', name: '背水之師', description: '守軍已經沒有退路,人不多,每一刀都是拚命的。', hp: 0.9, dmg: 1.22 },
];

export const trialById = new Map(trials.map((t) => [t.id, t]));
