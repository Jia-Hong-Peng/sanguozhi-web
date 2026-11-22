export const ATTRS = ['str', 'dex', 'agi', 'con', 'cha', 'int'] as const;
export type Attr = (typeof ATTRS)[number];
export type AttrRecord = Record<Attr, number>;

export const ATTR_NAMES: Record<Attr, string> = {
  str: '力量',
  dex: '技巧',
  agi: '敏捷',
  con: '體質',
  cha: '魅力',
  int: '智慧',
};

export const ATTR_HINTS: Record<Attr, string> = {
  str: '力量影響傷害程度。',
  dex: '技巧增加你的命中率。',
  agi: '敏捷增加你迴避的機率。',
  con: '體質增加你的最大生命值。',
  cha: '魅力有機會使你打出雙重攻擊。',
  int: '智慧加快生命回復,並強化計謀效果。',
};

export const SLOTS = ['weapon', 'shield', 'helmet', 'chest', 'gloves', 'boots', 'ring', 'amulet'] as const;
export type Slot = (typeof SLOTS)[number];

export const SLOT_NAMES: Record<Slot, string> = {
  weapon: '武器',
  shield: '盾牌',
  helmet: '頭盔',
  chest: '胸甲',
  gloves: '手套',
  boots: '鞋',
  ring: '戒指',
  amulet: '護符',
};

export const RARITIES = ['common', 'uncommon', 'rare', 'epic', 'legendary'] as const;
export type Rarity = (typeof RARITIES)[number];

export const RARITY_NAMES: Record<Rarity, string> = {
  common: '凡品',
  uncommon: '良品',
  rare: '精品',
  epic: '絕品',
  legendary: '神器',
};

/** 一件已擲出的裝備。所有數值在產生時固定,之後只讀。 */
export interface Item {
  id: string;
  templateId: string;
  name: string;
  slot: Slot;
  rarity: Rarity;
  itemLevel: number;
  levelReq: number;
  minDamage: number;
  maxDamage: number;
  armor: number;
  /** 格擋機率(0–1),只有盾牌有 */
  block: number;
  attrs: Partial<AttrRecord>;
  /** 暴擊率加成(0–1) */
  crit: number;
  prefix: string | null;
  suffix: string | null;
  sellValue: number;
}

export type Equipped = Partial<Record<Slot, Item>>;

export interface Combatant {
  name: string;
  level: number;
  maxHp: number;
  /** 戰鬥開始時的生命,預設為 maxHp */
  hp?: number;
  attrs: AttrRecord;
  minDamage: number;
  maxDamage: number;
  armor: number;
  block: number;
  crit: number;
}

export interface RoundEvent {
  round: number;
  /** a = 攻方(玩家),d = 守方 */
  actor: 'a' | 'd';
  kind: 'hit' | 'miss' | 'dodge';
  damage: number;
  blocked: boolean;
  crit: boolean;
  double: boolean;
  hpA: number;
  hpD: number;
}

export interface CombatResult {
  winner: 'a' | 'd';
  rounds: number;
  timedOut: boolean;
  events: RoundEvent[];
  finalHp: { a: number; d: number };
}
