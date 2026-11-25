import type { AttrDetail, AttrRecord, Equipped, Item, ReportRound } from '@sgz/core';

const TOKEN_KEY = 'sgz.token';

export const auth = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export async function api<T>(method: 'GET' | 'POST', url: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  const t = auth.get();
  if (t) headers.authorization = `Bearer ${t}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  // 會改資料的請求都帶冪等鍵,避免連點或網路重送造成重複結算
  if (method === 'POST') headers['idempotency-key'] = crypto.randomUUID();
  let res: Response;
  try {
    res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError('NETWORK', '無法連線到伺服器,請確認伺服器已啟動', 0);
  }
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const err = json?.error ?? {};
    throw new ApiError(err.code ?? 'ERROR', err.message ?? '發生錯誤', res.status);
  }
  return json as T;
}

export interface CharacterView {
  serverTime: number;
  id: string;
  name: string;
  gender: string;
  avatar: number;
  level: number;
  exp: number;
  expToNext: number;
  maxLevel: number;
  gold: number;
  jade: number;
  fame: number;
  wins: number;
  losses: number;
  hp: number;
  maxHp: number;
  hpPerHour: number;
  points: {
    action: { current: number; max: number; msToNext: number | null };
  };
  materials: Record<'iron' | 'leather' | 'jade' | 'essence', number>;
  gov: { current: number; max: number; msToNext: number | null };
  faction: { id: string; name: string; rank: string; contribution: number } | null;
  mailCount: number;
  dailyAvailable: boolean;
  events: Array<{ id: string; name: string; description: string; goldMult: number; expMult: number; dropMult: number }>;
  guild: { id: string; name: string; level: number; role: string } | null;
  city: { id: string; name: string };
  travel: { to: string; toName: string; arrivesAt: number } | null;
  rank: string;
  /** 志向立下的稱號 */
  title?: string | null;
  effects: Array<{ attr: keyof AttrRecord; amount: number; expiresAt: number }>;
  date: { year: number; month: number; day: number; season: string };
  attributes: Record<keyof AttrRecord, AttrDetail>;
  combat: { minDamage: number; maxDamage: number; armor: number; block: number; crit: number; double: number };
  equipped: Equipped;
}

export interface InventoryView {
  level: number;
  pages: number;
  cols: number;
  rows: number;
  capacity: number;
  bag: Array<{ page: number; cell: number; item: Item }>;
  equipped: Equipped;
}

export interface Rewards {
  materials?: Partial<Record<'iron' | 'leather' | 'jade' | 'essence', number>> | null;
  exp: number;
  gold: number;
  fame: number;
  item: Item | null;
  levelsGained: number;
  newLevel: number;
}

export interface FighterInfo {
  name: string;
  level: number;
  maxHp: number;
  attrs: AttrRecord;
  minDamage: number;
  maxDamage: number;
  armor: number;
}

export interface BattleView {
  party: false;
  id: string;
  createdAt: number;
  won: boolean;
  seed: number;
  player: FighterInfo & { hpBefore: number };
  enemy: FighterInfo & { id: string; art: string; tag: string };
  rounds: ReportRound[];
  finalHp: { a: number; d: number };
  timedOut: boolean;
  /** 戰後的幾句話(宿敵對決才有) */
  epilogue?: string[] | null;
  rewards: Rewards & { rankFrom?: number; rankTo?: number };
}

export interface BattleSummary {
  id: string;
  createdAt: number;
  won: boolean;
  /** 隊伍戰(關隘、參戰):enemyName 是標題 */
  party?: boolean;
  enemyName: string;
  enemyLevel: number;
  rewards: Rewards;
}

export interface TravelLogEntry {
  id: string;
  kind: 'travel' | 'home';
  from: string;
  fromName: string;
  to: string;
  toName: string;
  departAt: number;
  arriveAt: number;
  cost: number;
  arrived: boolean;
}

export interface WorldView {
  serverTime: number;
  current: { id: string; name: string };
  traveling: { from: string; to: string; toName: string; departAt: number; arrivesAt: number } | null;
  born: { id: string; name: string; at: number };
  home: { id: string; name: string; changeCost: number; readyAt: number; restBonusPct: number };
  log: TravelLogEntry[];
  traffic: Array<TravelLogEntry & { who: string }>;
  cities: Array<{
    id: string;
    name: string;
    description: string;
    neighbors: string[];
    current: boolean;
    hops: number | null;
    cost: number;
    travelMs: number;
    canAfford: boolean;
    regions: Array<{ id: string; name: string; unlockLevel: number }>;
  }>;
}

export interface ShopView {
  merchant: string;
  name: string;
  city: { id: string; name: string };
  serverTime: number;
  refreshAt: number | null;
  items: Array<{ item: Item; price: number; levelOk: boolean }>;
  consumables: Array<{ kind: string; name: string; description: string; price: number; owned: number }>;
}

export interface QuestView {
  id: string;
  title: string;
  description: string;
  type: string;
  amount: number;
  progress: number;
  levelReq: number;
  rewards: { gold: number; exp: number; jade?: number; item?: { rarity: string; slot?: string } };
  repeatable: boolean;
  state: 'available' | 'active' | 'ready' | 'claimed' | 'cooldown';
  availableAt?: number;
}

export interface QuestsView {
  serverTime: number;
  maxActive: number;
  activeCount: number;
  quests: QuestView[];
}

export interface ArenaView {
  serverTime: number;
  unlocked: boolean;
  unlockLevel: number;
  playerRank: number;
  totalRanks: number;
  readyAt: number;
  onCooldown: boolean;
  minHp: number;
  rivals: Array<{
    id: string;
    name: string;
    title: string;
    level: number;
    rank: number;
    art: string;
    npc: boolean;
    estimatedWinRate: number;
    challengeable: boolean;
  }>;
}

export interface ItemsView {
  serverTime: number;
  items: Array<{ kind: string; name: string; description: string; type: 'heal' | 'buff'; attr: string | null; count: number; effectText: string }>;
  effects: Array<{ attr: string; amount: number; expiresAt: number }>;
}

export interface ExpeditionView {
  city: { id: string; name: string };
  traveling: boolean;
  points: number;
  minHp: number;
  bagFree: number;
  regions: Array<{
    id: string;
    name: string;
    description: string;
    unlockLevel: number;
    locked: boolean;
    enemies: Array<{
      id: string;
      name: string;
      description: string;
      tag: string;
      art: string;
      boss: boolean;
      levelMin: number;
      levelMax: number;
      unlockLevel: number;
      locked: boolean;
      estimatedWinRate: number;
    }>;
  }>;
}
