import type { Item } from '@sgz/core';

/** 階段 4 的 API 型別:拍賣、小隊、排行榜、成就、郵箱、簽到、玉石商人。 */

export interface AuctionView {
  id: string;
  item: Item;
  sellerId: string;
  sellerName: string;
  sellerNpc: boolean;
  startPrice: number;
  buyoutPrice: number | null;
  currentBid: number;
  bidCount: number;
  endsAt: number;
  status: 'active' | 'sold' | 'expired' | 'cancelled';
  minBid: number;
  mine: boolean;
  highBidder: boolean;
}

export interface AuctionList {
  serverTime: number;
  total: number;
  pageSize: number;
  offset: number;
  auctions: AuctionView[];
}

export interface MyAuctions {
  serverTime: number;
  maxListings: number;
  durations: number[];
  listed: AuctionView[];
  bidding: AuctionView[];
}

export interface MailItem {
  id: string;
  kind: 'gold' | 'item';
  gold: number;
  item: Item | null;
  note: string;
  createdAt: number;
  claimedAt: number | null;
}

export interface MailView {
  serverTime: number;
  mails: MailItem[];
  recent: MailItem[];
}

export interface GuildSummary {
  id: string;
  name: string;
  leaderName: string;
  level: number;
  members: number;
  capacity: number;
  donatedTotal: number;
  nextLevelAt: number | null;
  bonus: { gold: number; exp: number };
  notice: string;
  /** 小隊效力的勢力(隊長仕官的勢力);沒有就是無所屬 */
  faction: { id: string; name: string } | null;
  mine?: boolean;
}

export interface GuildMember {
  id: string;
  name: string;
  level: number;
  rank: string;
  avatar: number;
  gender: string;
  role: 'leader' | 'officer' | 'member';
  roleName: string;
  donated: number;
  joinedAt: number;
  isMe: boolean;
  npc: boolean;
}

export interface MyGuild {
  serverTime?: number;
  guild:
    | (GuildSummary & {
        myRole: 'leader' | 'officer' | 'member';
        myRoleName: string;
        myDonated: number;
        memberList: GuildMember[];
        messages: Array<{ id: string; name: string; text: string; createdAt: number }>;
      })
    | null;
  config: { minLevel: number; createCost: number; nameMin: number; nameMax: number; messageMax: number; minDonation: number };
}

export interface AchievementItem {
  id: string;
  name: string;
  description: string;
  category: string;
  target: number;
  progress: number;
  reward: { jade: number; gold: number };
  done: boolean;
  claimed: boolean;
}

export interface AchievementsView {
  achievements: AchievementItem[];
  done: number;
  total: number;
  unclaimed: number;
}

export interface BoardEntry {
  rank: number;
  id: string;
  name: string;
  level: number;
  avatar: number;
  gender: string;
  title: string;
  guild: string | null;
  value: number;
  isMe: boolean;
  npc?: boolean;
}

export interface FeedView {
  serverTime: number;
  feed: Array<{ at: number; kind: string; text: string }>;
}

export interface BoardView {
  board: string;
  name: string;
  unit: string;
  entries: BoardEntry[];
  me: BoardEntry | null;
  boards: Array<{ key: string; name: string }>;
}

export interface DailyView {
  serverTime: number;
  available: boolean;
  readyAt: number;
  currentStreak: number;
  bestStreak: number;
  preview: { gold: number; jade: number; streak: number };
  month: number;
  season: string;
  events: Array<{ id: string; name: string; description: string; goldMult: number; expMult: number; dropMult: number }>;
  upcoming: Array<{ id: string; name: string; months: number[]; active: boolean }>;
  /** 今天的首勝、第一道內政指令:領過了沒、各給多少玉石 */
  firsts?: { win: { done: boolean; jade: number }; gov: { done: boolean; jade: number } };
}

export interface JadeView {
  jade: number;
  rosterBonus: number;
  skus: Array<{ id: string; name: string; description: string; cost: number; kind: string; soldOut: boolean }>;
}
