/** 階段 6(天下)的 API 型別:大地圖、官府、戰爭、謀略與挖角。 */

export interface MapCity {
  id: string;
  name: string;
  description: string;
  size: 'capital' | 'large' | 'medium' | 'small';
  x: number;
  y: number;
  factionId: string;
  exact: boolean;
  intel: boolean;
  neighbors: string[];
  gold: number;
  food: number;
  troops: number;
  agri: number;
  commerce: number;
  tech: number;
  training: number;
  defense: number;
  loyalty: number;
  troopCap: number;
}

export interface FactionBrief {
  id: string;
  name: string;
  lord: string;
  color: string;
  capital: string;
  motto: string;
  cities: number;
}

export interface MapView {
  serverTime: number;
  here: string;
  myFaction: string | null;
  factions: FactionBrief[];
  cities: MapCity[];
  wars: Array<{ id: string; from: string; to: string; attacker: string; resolvesAt: number }>;
}

export interface HallCommand {
  id: string;
  name: string;
  hint: string;
  points: number;
  preview: number;
  cost: number;
}

export interface HallView {
  serverTime: number;
  gov: { current: number; max: number; msToNext: number | null };
  traveling: boolean;
  city: MapCity & { factionName: string; factionColor: string };
  member: {
    factionId: string;
    factionName: string;
    lord: string;
    contribution: number;
    rank: string;
    rankIndex: number;
    next: { name: string; contribution: number } | null;
    salary: number;
    salaryReadyAt: number;
    salaryAvailable: boolean;
    canDeclare: boolean;
    perks: { rank: number; rosterBonus: number; discount: number; discountAtRank: number; ownCity: boolean };
  } | null;
  canJoin: boolean;
  joinBlock: string | null;
  rejoinAt: number;
  commands: HallCommand[];
  factions: FactionBrief[];
}

export interface WarView {
  id: string;
  attacker: { id: string; name: string; color: string };
  defender: { id: string; name: string; color: string };
  from: string;
  fromName: string;
  target: string;
  targetName: string;
  troops: number;
  atkBonus: number;
  defBonus: number;
  declaredAt: number;
  resolvesAt: number;
  status: string;
  result: { cancelled?: boolean; attackerWins?: boolean; attackerSurvivors?: number; defenderSurvivors?: number; attackerPower?: number; defenderPower?: number } | null;
  mySide: 'attacker' | 'defender' | null;
  myFights: number;
  myWins: number;
}

export interface WarsView {
  serverTime: number;
  pending: WarView[];
  recent: WarView[];
  options: Array<{ from: string; fromName: string; troops: number; targets: Array<{ id: string; name: string; faction: string }> }>;
  canDeclare: boolean;
  rules: { maxFights: number; fightPoints: number; bonusPerWin: number; bonusCap: number; minTroops: number; declareRank: number };
}

export interface IntrigueView {
  serverTime: number;
  gov: { current: number; max: number; msToNext: number | null };
  member: boolean;
  kinds: Array<{ id: string; name: string; hint: string }>;
  gold: number;
  points: number;
  intelPoints: number;
  here: string;
  targets: Array<{ id: string; name: string; faction: string; chance: number; cooldowns: Record<string, number> }>;
  officers: Array<{ id: string; name: string; role: string; roleName: string; level: number; grade: string; gradeName: string; note: string; cost: number; chance: number; joinLevel: number }>;
}
