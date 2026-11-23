/** 劇情任務的 API 型別。 */
export interface StoryQuestView {
  id: string;
  title: string;
  event: string;
  giver: { id: string; name: string; city: string | null; here: boolean };
  state: 'available' | 'active' | 'ready' | 'claimed' | 'failed' | 'missed';
  block: string | null;
  levelReq: number;
  type: string;
  goal: string;
  amount: number;
  progress: number;
  brief: string | null;
  epilogue: string | null;
  aftermath: string | null;
  after: string | null;
  choices: Array<{ id: string; label: string; desc: string }>;
  choice: string | null;
  rewards: { exp: number; gold: number; fame: number; jade: number; item: 'rare' | 'epic' | string | null };
  msLeft: number;
}

export interface StoryView {
  serverTime: number;
  maxActive: number;
  activeCount: number;
  quests: StoryQuestView[];
}

export interface StoryClaim {
  reward: { exp: number; gold: number; fame: number; jade: number; item: string | null };
  epilogue: string;
  /** 這次替勢力累積的戰功(沒仕官是 0) */
  contribution: number;
}

export interface StoryOffer {
  id: string;
  title: string;
  giver: string;
  brief: string;
  goal: string;
  levelReq: number;
  ok: boolean;
}
