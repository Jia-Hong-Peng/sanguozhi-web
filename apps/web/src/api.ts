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
  points: { expedition: { current: number; max: number; msToNext: number | null } };
  city: { id: string; name: string };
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
  id: string;
  createdAt: number;
  won: boolean;
  seed: number;
  player: FighterInfo & { hpBefore: number };
  enemy: FighterInfo & { id: string; art: string; tag: string };
  rounds: ReportRound[];
  finalHp: { a: number; d: number };
  timedOut: boolean;
  rewards: Rewards;
}

export interface BattleSummary {
  id: string;
  createdAt: number;
  won: boolean;
  enemyName: string;
  enemyLevel: number;
  rewards: Rewards;
}

export interface ExpeditionView {
  city: { id: string; name: string };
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
