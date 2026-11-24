/** 三國人生第一期:交情(名將錄)、見聞、年表的 API 型別。 */
export interface BondState {
  points: number;
  /** 0 素昧、1 相識、2 相熟、3 知交 */
  tier: number;
  tierName: string;
  nextAt: number | null;
  /** 名望門檻沒過時:需要多少、現在多少 */
  gate: { need: number; have: number } | null;
  todayLeft: number;
  sameFaction: boolean;
}

export interface BondEntry extends BondState {
  id: string;
  name: string;
  courtesy: string;
  grade: string;
  gradeName: string;
  roleName: string;
  level: number;
  status: 'active' | 'gone';
  campName: string;
  campColor: string;
  cityName: string | null;
  here: boolean;
  met: boolean;
}

export interface BondsView {
  serverTime: number;
  fame: number;
  figures: BondEntry[];
  rules: {
    tiers: Array<{ need: number; name: string }>;
    dailyCap: number;
    spar: number;
    sparWin: number;
    story: number;
    activityPerHour: number;
    encounter: number;
    sameFactionMult: number;
    consultPct: number;
    fameGate: { A: number; S: number };
  };
}

export interface EncounterView {
  id: string;
  title: string;
  text: string;
  at: number;
  cityName: string;
  reward: { gold?: number; exp?: number; fame?: number; heal?: number; material?: string; materialCount?: number; bond?: { name: string; gained: number } };
}

export interface ChronicleEntry {
  id: number;
  at: number;
  year: number;
  month: number;
  kind: string;
  cityName: string | null;
  text: string;
}

export const encounterRewardText = (r: EncounterView['reward']): string => {
  const out: string[] = [];
  if (r.exp) out.push(`經驗 +${r.exp}`);
  if (r.gold) out.push(`金幣 +${r.gold}`);
  if (r.fame) out.push(`名望 +${r.fame}`);
  if (r.heal) out.push(`生命 +${r.heal}`);
  if (r.material) out.push(`${r.material} +${r.materialCount ?? 1}`);
  if (r.bond) out.push(`與${r.bond.name}的交情 +${r.bond.gained}`);
  return out.join(' · ');
};
