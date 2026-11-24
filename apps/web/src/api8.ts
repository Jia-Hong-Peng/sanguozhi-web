/** 史書(歷史人物與歷史大事)的 API 型別。 */
export interface HistoryFigureCard {
  id: string;
  name: string;
  courtesy: string;
  role: string;
  roleName: string;
  level: number;
  grade: string;
  camp: 'wei' | 'shu' | 'wu' | 'qun';
  campName: string;
  campColor: string;
  city: string;
  cityName: string;
  doing: string;
}

export interface HistoryEventView {
  id: string;
  year: number;
  month: number;
  title: string;
  text: string;
  actors: Array<{ id: string; name: string }>;
  era: { name: string; goldMult: number; expMult: number; dropMult: number; months: number } | null;
}

export interface HistoryView {
  serverTime: number;
  date: { year: number; month: number; day: number; season: string };
  eras: Array<{ id: string; name: string; goldMult: number; expMult: number; dropMult: number; msLeft: number; factions: Array<{ id: string; name: string }> }>;
  events: HistoryEventView[];
  total: number;
  done: number;
  next: { year: number; month: number; inMs: number; monthsAway: number } | null;
  camps: Array<{ id: string; name: string; color: string; members: number }>;
  figures: HistoryFigureCard[];
  factions: Array<{ id: string; name: string; lord: string; color: string }>;
  /** 年表:玩家做過的事 */
  chronicle: import('./api10').ChronicleEntry[];
}

export interface HistoryFigureView {
  id: string;
  name: string;
  courtesy: string;
  gender: 'male' | 'female';
  birth: number | null;
  death: number | null;
  bio: string;
  role: string;
  roleName: string;
  level: number;
  grade: string;
  status: 'unborn' | 'active' | 'gone';
  card: HistoryFigureCard | null;
  says: string | null;
  events: Array<{ id: string; year: number; month: number; title: string }>;
  bond: import('./api10').BondState | null;
  trait?: import('./api10').FigureTrait | null;
}
