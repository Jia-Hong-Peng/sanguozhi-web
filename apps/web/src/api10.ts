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

/** 招牌特技(第二期)。effect 是伺服器依數值產生的說明。 */
export interface TraitCard {
  id: string;
  name: string;
  lore: string;
  effect: string;
  teachable: boolean;
}

/** 某位人物的招牌特技,以及我現在能不能向他拜師。 */
export interface FigureTrait extends TraitCard {
  need: { text: string; have: number; count: number } | null;
  learned: boolean;
  canLearn: boolean;
  block: string | null;
}

export interface TraitsView {
  slots: Array<{ slot: number; level: number; open: boolean; traitId: string | null }>;
  learned: Array<TraitCard & { slot: number | null; from: string | null }>;
  catalog: Array<TraitCard & { need: string | null; teachers: string[] }>;
  learnTierName: string;
  rules: { openRounds: number };
}

export interface BondEntry extends BondState {
  trait: FigureTrait | null;
  /** 我有幾名門生出自這位名師 */
  pupils: number;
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
  /** 人物事件:現在能不能拜訪、結義、立為宿敵,以及我們是什麼關係 */
  rel: {
    visit: { can: boolean; block: string | null; free: boolean };
    swear: { can: boolean; block: string | null };
    rival: { can: boolean; block: string | null };
    relation: 'sworn' | 'rival' | 'settled' | null;
    relationText: string | null;
  } | null;
}

export interface VisitResult {
  figureId: string;
  figureName: string;
  kind: 'chat' | 'learn' | 'gift';
  kindName: string;
  lines: string[];
  bond: number;
  tierUp: string | null;
  exp: number;
  gold: number;
  insight: string | null;
}

export interface ApproachCard {
  id: string;
  kind: 'letter' | 'call' | 'plea';
  kindName: string;
  who: 'friend' | 'sworn' | 'rival';
  figureId: string;
  figureName: string;
  figureCity: string;
  title: string;
  text: string;
  /** 這次來往提起的往事(沒有就是 null) */
  recall: string | null;
  status: 'open' | 'active' | 'done' | 'answered' | 'failed' | 'expired';
  createdAt: number;
  expiresAt: number;
  options: Array<{ id: string; label: string; cost: number; canAfford: boolean; effect: string | null; task: { text: string; reward: string; fail: string } | null }>;
  ignored: string | null;
  task: { text: string; progress: number; amount: number; dueAt: number; reward: string; fail: string } | null;
  chosen: string | null;
  result: string | null;
  endedAt: number | null;
  seen: boolean;
}

export interface ApproachesView {
  serverTime: number;
  open: ApproachCard[];
  active: ApproachCard[];
  recent: ApproachCard[];
  unseen: number;
  rules: { maxOpen: number; openDays: { letter: number; call: number; plea: number } };
}

export interface RelationsView {
  visit: { ap: number; perDay: number; left: number; giftCost: number; kinds: Array<{ id: string; name: string; text: string; bond: number }> };
  sworn: Array<{ figureId: string; name: string; title: string; cityName: string; at: number; alive: boolean; attrName: string }>;
  rival: {
    figureId: string; name: string; level: number; wins: number; losses: number; need: number; resolvePct: number;
    cityName: string; here: boolean; canDuel: boolean; block: string | null; abandonFame: number;
  } | null;
  rivalReadyAt: number | null;
  settled: string[];
  rules: {
    sworn: { max: number; minPoints: number; cost: number; growth: number; assistCooldownDays: number; normalAssistDays: number };
    rival: { need: number; ap: number; resolvePct: number; resolveMaxPct: number; expMult: number; settle: { fame: number; jade: number; bond: number; growth: number }; cooldownDays: number };
    insightPct: number[];
  };
}

export interface BondsView {
  serverTime: number;
  fame: number;
  figures: BondEntry[];
  traits: TraitsView;
  relations: RelationsView;
  approaches: ApproachesView;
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
  reward: { gold?: number; exp?: number; fame?: number; heal?: number; material?: string; materialCount?: number; bond?: { name: string; gained: number }; prospect?: string };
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
  if (r.prospect) out.push(`發現可造之材「${r.prospect}」(到「部將」頁培養)`);
  return out.join(' · ');
};

/** 拔擢(第三期):可造之材、名師、出師結果。 */
export interface ProspectsView {
  serverTime: number;
  prospects: Array<{ id: string; name: string; foundText: string; status: 'found' | 'training'; role: string | null; roleName: string | null; mentorName: string | null; readyAt: number | null; ready: boolean }>;
  mentors: Array<{
    id: string;
    name: string;
    grade: string;
    gradeName: string;
    kind: 'low' | 'high';
    close: boolean;
    trait: { name: string; effect: string; teachable: boolean; chance: number } | null;
    chain: number;
    busyUntil: number;
  }>;
  roles: Array<{ id: string; name: string }>;
  rules: {
    maxHeld: number;
    maxTraining: number;
    trainHours: number;
    mentorTierName: string;
    mentorCooldownDays: number;
    levelGap: number;
    find: { boss: number; dungeon: number; war: number; encounter: number };
    grades: { names: string[]; self: number[]; low: number[]; high: number[] };
    inherit: { teachable: number; signature: number; closeMult: number };
    chain: { chance: number; closeChance: number; power: number };
  };
}

export interface ProspectResult {
  name: string;
  roleName: string;
  level: number;
  grade: string;
  gradeName: string;
  mentorName: string | null;
  trait: { name: string; effect: string } | null;
}
