import type { Equipped, Item, MaterialKind, PartyReportRound, Role, TargetPriority } from '@sgz/core';

/** 階段 3 的 API 型別:部將、關隘、鍛造。 */

export interface MercView {
  id: string;
  name: string;
  role: Role;
  roleName: string;
  level: number;
  exp: number;
  expToNext: number;
  priority: TargetPriority;
  grade: string;
  gradeName: string;
  /** 名師(拔擢時請名將帶出來的門生才有) */
  mentorName?: string | null;
  /** 從名師繼承的招牌特技 */
  trait?: { name: string; effect: string } | null;
  equipped: Equipped;
  stats: { maxHp: number; minDamage: number; maxDamage: number; armor: number; block: number; crit: number; attrs: Record<string, number> };
  trainCost: number | null;
}

export interface MercsView {
  serverTime: number;
  unlocked: boolean;
  minLevel: number;
  maxRoster: number;
  maxParty: number;
  roster: MercView[];
  candidates: Array<{ id: string; name: string; role: Role; roleName: string; level: number; cost: number; grade: string; gradeName: string }>;
  refreshAt: number;
}

export interface DungeonEnemyPreview {
  name: string;
  art: string;
  role: Role;
  roleName: string;
  ability: 'cleave' | 'enrage' | null;
}

export interface RunView {
  dungeonId: string;
  stage: number;
  totalStages: number;
  stageName: string;
  boss: boolean;
  level: number;
  tier: number;
  tierName: string;
  /** 這趟接受的每週試煉的名字(沒有就是 null) */
  trial?: string | null;
  priority: TargetPriority;
  party: Array<{ mercId: string; name: string; role: Role; roleName: string; level: number; hp: number; maxHp: number; assist?: boolean }>;
  nextEnemies: DungeonEnemyPreview[];
}

export interface DungeonInfo {
  id: string;
  name: string;
  description: string;
  minLevel: number;
  locked: boolean;
  completions: number;
  attempts: number;
  bestStage: number;
  tiers: Array<{ name: string; unlocked: boolean; reward: number; loot: number; unique: number; power: number }>;
  level: number;
  stages: Array<{ name: string; boss: boolean; enemies: DungeonEnemyPreview[] }>;
  reward: { jade: number; materials: Partial<Record<MaterialKind, number>>; itemRarity: string; uniqueChance: number; firstClear: { gold: number; jade: number } | null };
}

export interface DungeonsView {
  serverTime: number;
  points: { current: number; max: number; cost: number };
  minHp: number;
  run: RunView | null;
  dungeons: DungeonInfo[];
  /** 這一週的試煉:敵人帶一種強化;每週第一次通關有額外獎勵 */
  trial?: { id: string; name: string; description: string; hp: number; dmg: number; endsAt: number; cleared: boolean; clearedDungeon: string | null };
  /** 助陣:可以請的名將(知交、還在場)與各自什麼時候有空 */
  assists?: Array<{ id: string; name: string; grade: string; gradeName: string; role: Role; roleName: string; trait: { name: string; effect: string } | null; busyUntil: number }>;
  assistRules?: { tierName: string; cooldownDays: number } | null;
}

export interface PartyUnitInfo {
  name: string;
  role: Role;
  roleName: string;
  level: number;
  maxHp: number;
  hpBefore: number;
  hpAfter: number;
  /** 這個人帶的招牌特技(沒有就不給) */
  traits?: string[];
}

export interface PartyBattleView {
  id: string;
  createdAt: number;
  won: boolean;
  seed: number;
  party: true;
  title: string;
  allies: PartyUnitInfo[];
  enemies: PartyUnitInfo[];
  rounds: PartyReportRound[];
  timedOut: boolean;
  rewards: {
    exp: number;
    gold: number;
    fame: number;
    jade: number;
    item: Item | null;
    materials: Partial<Record<MaterialKind, number>> | null;
    levelsGained: number;
    newLevel: number;
    completed: boolean;
    firstClear: { gold: number; jade: number } | null;
    /** 每週試煉首次通關的額外獎勵 */
    trial?: { name: string; jade: number; fame: number; gold: number };
    unique: boolean;
  };
}

export type Materials = Record<MaterialKind, number>;

export interface RecipeView {
  id: string;
  name: string;
  slot: string;
  tier: 'normal' | 'fine' | 'master';
  minLevel: number;
  unique: boolean;
  cost: Materials & { gold: number };
  locked: boolean;
  affordable: boolean;
  rarityWeights: Record<string, number>;
}

export interface ForgeView {
  serverTime: number;
  materials: Materials;
  gold: number;
  refineMax: number;
  recipes: RecipeView[];
}

export interface RefinePreview {
  refine: number;
  max: number;
  chance: number;
  cost: { iron: number; gold: number };
  next: Item | null;
}
