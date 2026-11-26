/** 兵法(職業、技能、戰術)的 API 型別。 */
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
