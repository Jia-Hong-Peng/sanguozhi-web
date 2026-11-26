/** 城中(同城武將、聊天、結伴、切磋)的 API 型別。 */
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
  doing: string | null;
  /** 江湖客此刻說的話 */
  says: string | null;
  /** 歷史人物 */
  figure: boolean;
  courtesy: string | null;
  camp: string | null;
  /** 我和這位歷史人物的交情(只有歷史人物有) */
  bond?: import('./api10').BondState | null;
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
  /** 這座城最近的年表 */
  chronicle: import('./api10').ChronicleEntry[];
  isHome: boolean;
  traffic: Array<import('./api').TravelLogEntry & { who: string }>;
  me: {
    rank: string | null;
    faction: string | null;
    hp: number;
    maxHp: number;
  };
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
}

export interface SparView {
  left: number;
  history: Array<{ id: string; at: number; opponent: string; initiated: boolean; won: boolean; battleId: string | null }>;
  /** 每位對手還要多久才能再切磋(毫秒,0 = 可以) */
  cooldowns: Record<string, number>;
}
