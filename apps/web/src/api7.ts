/** 城中(同城武將與行程)的 API 型別。 */
export interface ActivityReward {
  exp: number;
  gold: number;
  heal: number;
  contribution: number;
  defense: number;
  loyalty: number;
  intel: boolean;
}

export interface CityRosterEntry {
  id: string;
  name: string;
  level: number;
  fame: number;
  className: string | null;
  faction: string | null;
  rank: string | null;
  guild: string | null;
  npc: boolean;
  me: boolean;
  doing: string;
  activity: string | null;
  busyUntil: number | null;
}

export interface CityView {
  serverTime: number;
  traveling: boolean;
  city: {
    id: string;
    name: string;
    description: string;
    size: string;
    faction: { id: string; name: string; color: string };
    own: boolean;
    troops: number;
    loyalty: number;
    defense: number;
  };
  roster: CityRosterEntry[];
  heading: number;
  officers: Array<{ id: string; name: string; roleName: string; level: number; grade: string; note: string }>;
  me: {
    rank: string | null;
    faction: string | null;
    hp: number;
    maxHp: number;
    activity: { kind: string; name: string; hours: number; startedAt: number; endsAt: number; done: boolean; progress: number } | null;
  };
  activities: Array<{ id: string; name: string; hint: string; block: string | null; minHours: number; preview: Record<string, ActivityReward> }>;
  durations: Array<{ hours: number; ms: number }>;
}

export interface ClaimedReward {
  kind: string;
  name: string;
  exp?: number;
  gold?: number;
  heal?: number;
  contribution?: number;
  defense?: number;
  intel?: string;
}
