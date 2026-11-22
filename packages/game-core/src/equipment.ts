import { effectiveAttrs, equipmentAttrBonus } from './attributes';
import type { BalanceConfig } from './config';
import type { Rng } from './rng';
import {
  ATTRS,
  type Attr,
  type AttrRecord,
  type Combatant,
  type Equipped,
  type Item,
  type Rarity,
  type Slot,
} from './types';
import { maxHp } from './progression';

export interface ItemTemplate {
  id: string;
  name: string;
  slot: Slot;
  /** 可出現的物品等級範圍 */
  minLevel: number;
  maxLevel: number;
  weight: number;
  /** 神器:不出現在一般掉落、商店與任務,只能從關隘首領或神兵配方取得,而且一律是神器品質 */
  unique?: boolean;
  /** 武器為基礎傷害,防具為基礎護甲 */
  power: number;
  /** 盾牌的基礎格擋機率 */
  block?: number;
}

export type AffixStat = Attr | 'crit' | 'armor';

export interface Affix {
  id: string;
  name: string;
  kind: 'prefix' | 'suffix';
  stat: AffixStat;
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;

/** 商店買價。賣價是它的 sellRatio 倍。 */
export function priceFor(slot: Slot, itemLevel: number, rarity: Rarity, cfg: BalanceConfig): number {
  const S = cfg.shop;
  return Math.max(
    1,
    Math.round(S.priceBase * Math.pow(Math.max(1, itemLevel), S.priceExponent) * cfg.loot.sellMult[rarity] * S.slotPrice[slot]),
  );
}

export function itemPrice(item: Item, cfg: BalanceConfig): number {
  return priceFor(item.slot, item.itemLevel, item.rarity, cfg);
}

export function itemAvailableAt(t: ItemTemplate, level: number): boolean {
  return !t.unique && level >= t.minLevel && level <= t.maxLevel;
}

export interface GenerateSpec {
  id: string;
  template: ItemTemplate;
  itemLevel: number;
  rarity: Rarity;
  /** 指定詞綴數(例如新手武器固定為 0);不指定則依稀有度擲出 */
  forceMods?: number;
}

/**
 * 依範本、等級、稀有度擲出一件裝備。
 * 擲出的數值全部寫進 Item,之後不會再重擲。
 */
export function generateItem(
  rng: Rng,
  cfg: BalanceConfig,
  affixes: readonly Affix[],
  spec: GenerateSpec,
): Item {
  const { template: t, itemLevel: lvl, rarity } = spec;
  const L = cfg.loot;
  const mult = L.rarityMult[rarity];

  let minDamage = 0;
  let maxDamage = 0;
  let armor = 0;
  let block = 0;

  if (t.slot === 'weapon') {
    const avg = (t.power + lvl * L.weaponPerLevel + lvl * lvl * L.weaponQuad) * mult;
    minDamage = Math.max(1, Math.round(avg * (1 - L.weaponSpread)));
    maxDamage = Math.max(minDamage, Math.round(avg * (1 + L.weaponSpread)));
  } else if (t.slot !== 'ring' && t.slot !== 'amulet') {
    armor = Math.max(0, Math.round((t.power + lvl * L.armorPerLevel + lvl * lvl * L.armorQuad) * L.slotCoef[t.slot] * mult));
  }
  if (t.slot === 'shield') block = round3(Math.min(0.35, (t.block ?? 0.1) * mult));

  const [lo, hi] = L.modCount[rarity];
  let modCount = spec.forceMods ?? rng.int(lo, hi);
  if (spec.forceMods === undefined && (t.slot === 'ring' || t.slot === 'amulet') && modCount < 1) modCount = 1;

  const attrs: Partial<AttrRecord> = {};
  let crit = 0;
  let prefix: string | null = null;
  let suffix: string | null = null;
  const usedStats = new Set<AffixStat>();

  const applyStat = (stat: AffixStat) => {
    usedStats.add(stat);
    const v = rng.range(0.85, 1.15);
    if (stat === 'crit') {
      crit = round3(crit + Math.min(0.15, (L.critBase + lvl * L.critPerLevel) * mult * v));
    } else if (stat === 'armor') {
      armor += Math.max(1, Math.round(lvl * L.armorAffixPerLevel * mult * v));
    } else {
      const val = Math.max(1, Math.round(lvl * L.attrPerLevel * mult * v));
      attrs[stat] = (attrs[stat] ?? 0) + val;
    }
  };

  const prefixes = affixes.filter((a) => a.kind === 'prefix');
  const suffixes = affixes.filter((a) => a.kind === 'suffix');
  const allStats: AffixStat[] = [...ATTRS, 'crit', 'armor'];

  for (let i = 0; i < modCount; i++) {
    if (i === 0 && prefixes.length > 0) {
      const p = rng.pick(prefixes);
      prefix = p.name;
      applyStat(p.stat);
    } else if (i === 1 && suffixes.length > 0) {
      const pool = suffixes.filter((s) => !usedStats.has(s.stat));
      if (pool.length > 0) {
        const s = rng.pick(pool);
        suffix = s.name;
        applyStat(s.stat);
      } else {
        applyStat(rng.pick(allStats.filter((s) => !usedStats.has(s))));
      }
    } else {
      const pool = allStats.filter((s) => !usedStats.has(s));
      applyStat(pool.length > 0 ? rng.pick(pool) : rng.pick(allStats));
    }
  }

  const name = `${prefix ?? ''}${t.name}${suffix ? `·${suffix}` : ''}`;
  const sellValue = Math.max(1, Math.round(priceFor(t.slot, lvl, rarity, cfg) * cfg.shop.sellRatio));

  return {
    id: spec.id,
    templateId: t.id,
    name,
    slot: t.slot,
    rarity,
    itemLevel: lvl,
    levelReq: lvl,
    minDamage,
    maxDamage,
    armor,
    block,
    attrs,
    crit,
    prefix,
    suffix,
    sellValue,
  };
}

export function rollRarity(rng: Rng, cfg: BalanceConfig, lootBonus = 0): Rarity {
  const entries = Object.entries(cfg.loot.rarityWeights) as Array<[Rarity, number]>;
  return rng.weighted(entries, ([r, w]) => (r === 'common' ? w : w * (1 + lootBonus)))[0];
}

/** 取得目前所有裝備提供的非屬性數值。 */
export function equipmentTotals(equipped: Equipped) {
  let armor = 0;
  let block = 0;
  let crit = 0;
  for (const item of Object.values(equipped)) {
    if (!item) continue;
    armor += item.armor;
    block = Math.max(block, item.block);
    crit += item.crit;
  }
  const w = equipped.weapon;
  return { armor, block, crit, minDamage: w?.minDamage ?? 0, maxDamage: w?.maxDamage ?? 0 };
}

export interface PlayerState {
  name: string;
  level: number;
  trained: AttrRecord;
  equipped: Equipped;
  temporary?: Partial<AttrRecord>;
  hp?: number;
}

export function buildPlayerCombatant(p: PlayerState, cfg: BalanceConfig): Combatant {
  const attrs = effectiveAttrs(
    { level: p.level, trained: p.trained, equipped: p.equipped, temporary: p.temporary },
    cfg,
  );
  const tot = equipmentTotals(p.equipped);
  const hasWeapon = !!p.equipped.weapon;
  return {
    name: p.name,
    level: p.level,
    maxHp: maxHp(p.level, attrs.con, cfg),
    hp: p.hp,
    attrs,
    minDamage: hasWeapon ? tot.minDamage : cfg.unarmed.min,
    maxDamage: hasWeapon ? tot.maxDamage : cfg.unarmed.max,
    armor: tot.armor,
    block: tot.block,
    crit: tot.crit,
  };
}

export { equipmentAttrBonus };

/** 玩家目前能不能穿這件裝備。 */
export function canEquip(item: Item, level: number): { ok: true } | { ok: false; reason: string } {
  if (level < item.levelReq) return { ok: false, reason: `需要等級 ${item.levelReq}` };
  return { ok: true };
}

/** 以權重擲稀有度(商店用,不吃掉落加成)。 */
export function rollShopRarity(rng: Rng, cfg: BalanceConfig): Rarity {
  const entries = Object.entries(cfg.shop.rarityWeights) as Array<[Rarity, number]>;
  return rng.weighted(entries.filter(([, w]) => w > 0), ([, w]) => w)[0];
}

/**
 * 產生商店庫存。同一個種子永遠得到同一批貨。
 * levelBonus 是城池加成;只從 slots 指定的部位挑範本。
 */
export function generateStock(
  rng: Rng,
  cfg: BalanceConfig,
  templates: readonly ItemTemplate[],
  affixes: readonly Affix[],
  opts: { playerLevel: number; levelBonus: number; slots: readonly Slot[]; size: number },
  newId: () => string,
): Item[] {
  const [lo, hi] = cfg.shop.levelSpread;
  const out: Item[] = [];
  let guard = 0;
  while (out.length < opts.size && guard++ < opts.size * 20) {
    const slot = opts.slots[out.length % opts.slots.length]!;
    const itemLevel = Math.max(1, opts.playerLevel + opts.levelBonus + rng.int(lo, hi));
    const pool = templates.filter((t) => t.slot === slot && itemAvailableAt(t, itemLevel));
    if (pool.length === 0) continue;
    const template = rng.weighted(pool, (t) => t.weight);
    out.push(generateItem(rng, cfg, affixes, { id: newId(), template, itemLevel, rarity: rollShopRarity(rng, cfg) }));
  }
  return out;
}
