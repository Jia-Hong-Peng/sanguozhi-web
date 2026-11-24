/** 兵法(職業、技能、戰術)與勢力戰的 API 型別。 */
import type { PartyBattleView } from './api3';

export interface TacticRule {
  cond: string;
  value: number;
  skill: string;
}

export interface SkillsView {
  level: number;
  class: { id: string; name: string; desc: string; tier: 0 | 1; coe: number; role: string } | null;
  maxSp: number;
  classes: Array<{
    id: string;
    name: string;
    family: string;
    tier: 0 | 1;
    parent: string | null;
    minLevel: number;
    desc: string;
    coe: number;
    role: string;
    passive: { dmg?: number; armor?: number; taken?: number };
    canChoose: boolean;
    block: string | null;
  }>;
  points: { total: number; spent: number; left: number };
  respecCost: number;
  skills: Array<{
    id: string;
    name: string;
    desc: string;
    sp: number;
    cd: number;
    school: 'phys' | 'magic';
    cost: number;
    need: string[];
    from: string;
    learned: boolean;
    active: boolean;
    canLearn: boolean;
    block: string | null;
  }>;
  tactics: { rules: TacticRule[]; custom: boolean };
  mercs: Array<{ id: string; name: string; role: string; level: number; skills: string[]; tactics: TacticRule[]; custom: boolean; nextUnlock: string | null; nextLevel: number }>;
  catalog: Array<{ id: string; name: string; sp: number; cd: number; desc: string }>;
  conds: Array<{ id: string; label: string; unit: string; needsValue: boolean; min: number; max: number }>;
  maxTactics: number;
}

export interface GuildWarView {
  serverTime: number;
  inGuild: boolean;
  myRole: string | null;
  canManage: boolean;
  myFaction: { id: string; name: string } | null;
  standings: Array<{ id: string; name: string; squads: number; wins: number; losses: number }>;
  guild: { id: string; name: string; wins: number; losses: number; readyAt: number } | null;
  rules: { teamMax: number; cooldownHours: number; shieldHours: number; goldFights: number; fame: number; rewardCooldownHours: number; rewardsPerPerson: number };
  team: Array<{ id: string; name: string; level: number; className: string | null; role: string; skills: number }>;
  candidates: Array<{ id: string; name: string; level: number; className: string | null; inTeam: boolean }>;
  rivals: Array<{ id: string; name: string; leader: string; members: number; wins: number; losses: number; npc: boolean; faction: { id: string; name: string } | null; canFight: boolean; team: number; shieldedUntil: number; shielded: boolean }>;
  history: Array<{ id: string; attacker: string; defender: string; attackerWon: boolean; mineWon: boolean; mine: 'attacker' | 'defender'; rewarded: boolean; createdAt: number }>;
}

export type GuildWarReportView = Omit<PartyBattleView, 'rewards'> & { rewards: Record<string, { gold: number; fame: number }> };
