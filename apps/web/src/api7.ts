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
  /** 江湖客此刻說的話 */
  says: string | null;
  /** 歷史人物 */
  figure: boolean;
  courtesy: string | null;
  camp: string | null;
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
  chat: CityChatMessage[];
  companion: CompanionView | null;
  spar: SparView | null;
  heading: number;
  storyOffers: import('./api9').StoryOffer[];
  isHome: boolean;
  traffic: Array<import('./api').TravelLogEntry & { who: string }>;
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
  companion?: number;
  home?: number;
}

export interface CityChatMessage {
  id: string;
  name: string;
  text: string;
  at: number;
  me: boolean;
}

export interface CompanionView {
  partner: { id: string; name: string; level: number; together: boolean } | null;
  incoming: Array<{ fromId: string; name: string; level: number; at: number }>;
  sent: string[];
  bonusPct: number;
}

export interface SparView {
  left: number;
  history: Array<{ id: string; at: number; opponent: string; initiated: boolean; won: boolean; battleId: string | null }>;
  /** 每位對手還要多久才能再切磋(毫秒,0 = 可以) */
  cooldowns: Record<string, number>;
}
