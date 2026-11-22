import { randomUUID } from 'node:crypto';
import {
  MATERIALS,
  applyRefine,
  createRng,
  dismantleYield,
  emptyMaterials,
  firstFreeCell,
  generateItem,
  itemAvailableAt,
  recipeCost,
  refineChance,
  refineCost,
  rollCraftRarity,
  type Item,
  type Materials,
} from '@sgz/core';
import { affixes, itemTemplates, recipeById, recipes } from '@sgz/data';
import { GameError } from './errors';
import type { Game } from './game';

type Row = Record<string, any>;

/** 鍛造:拆解裝備得材料、用材料鍛造新裝備、精煉強化已有裝備。 */
export class ForgeService {
  constructor(private readonly g: Game) {}

  state(characterId: string) {
    const r = this.g.loadChar(characterId);
    const mats = this.g.getMaterials(characterId);
    const cfg = this.g.cfg;
    return {
      serverTime: this.g.now(),
      materials: mats,
      gold: r.gold as number,
      refineMax: cfg.crafting.refine.max,
      recipes: recipes.map((rc) => {
        const cost = recipeCost(rc, r.level, cfg);
        const enough = MATERIALS.every((k) => mats[k] >= cost[k]) && r.gold >= cost.gold;
        return {
          id: rc.id,
          name: rc.name,
          slot: rc.slot,
          tier: rc.tier,
          minLevel: rc.minLevel,
          unique: !!rc.uniqueTemplateId,
          cost,
          locked: r.level < rc.minLevel,
          affordable: enough,
          rarityWeights: rc.uniqueTemplateId ? { legendary: 100 } : cfg.crafting.tiers[rc.tier].rarityWeights,
        };
      }),
    };
  }

  /** 預覽:這些裝備拆解會得到什麼。 */
  previewDismantle(characterId: string, itemIds: string[]): Materials {
    const out = emptyMaterials();
    const bag = new Map(this.g.loadItems(characterId).filter((i) => i.location === 'bag').map((i) => [i.item.id, i.item]));
    for (const id of itemIds) {
      const it = bag.get(id);
      if (!it) continue;
      const y = dismantleYield(it, this.g.cfg);
      for (const k of MATERIALS) out[k] += y[k];
    }
    return out;
  }

  dismantle(characterId: string, itemIds: string[], key?: string) {
    const ids = [...new Set(itemIds)];
    if (ids.length === 0 || ids.length > 64) throw new GameError('BAD_COUNT', '請選擇 1 到 64 件裝備');
    const res = this.g.run(characterId, key, () => {
      const total = emptyMaterials();
      const bag = new Map(this.g.loadItems(characterId).filter((i) => i.location === 'bag').map((i) => [i.item.id, i.item]));
      for (const id of ids) {
        const it = bag.get(id);
        if (!it) throw new GameError('NOT_IN_BAG', '只能拆解背包裡的裝備', 404);
        // 先刪除再給材料:刪除影響筆數不是 1 代表已經被拆掉,不會重複得到材料
        const del = this.g.db.prepare("DELETE FROM items WHERE id = ? AND character_id = ? AND location = 'bag'").run(id, characterId);
        if (Number(del.changes) !== 1) throw new GameError('CONFLICT', '物品已不存在', 409);
        const y = dismantleYield(it, this.g.cfg);
        for (const k of MATERIALS) total[k] += y[k];
      }
      this.g.addMaterials(characterId, total);
      return { gained: total };
    });
    return { gained: res.gained, forge: this.state(characterId), character: this.g.getOverview(characterId) };
  }

  craft(characterId: string, recipeId: string, key?: string) {
    const recipe = recipeById.get(recipeId);
    if (!recipe) throw new GameError('NOT_FOUND', '找不到這張配方', 404);
    const res = this.g.run(characterId, key, () => {
      const r = this.g.loadChar(characterId);
      this.g.requireInCity(r);
      const cfg = this.g.cfg;
      if (r.level < recipe.minLevel) throw new GameError('LEVEL_TOO_LOW', `需要等級 ${recipe.minLevel}`);
      const cell = firstFreeCell(this.g.bagCells(this.g.loadItems(characterId)), cfg);
      if (!cell) throw new GameError('BAG_FULL', '背包已滿');
      const cost = recipeCost(recipe, r.level, cfg);
      // 扣金幣與材料:任何一項不夠,整筆交易回滾
      const pay = this.g.db.prepare('UPDATE characters SET gold = gold - ? WHERE id = ? AND gold >= ?').run(cost.gold, characterId, cost.gold);
      if (Number(pay.changes) !== 1) throw new GameError('NOT_ENOUGH_GOLD', `金幣不足,需要 ${cost.gold} 金幣`);
      this.g.spendMaterials(characterId, cost);

      const rng = createRng(this.g.seedSource());
      let template;
      let rarity;
      let itemLevel = r.level;
      if (recipe.uniqueTemplateId) {
        template = itemTemplates.find((t) => t.id === recipe.uniqueTemplateId)!;
        rarity = 'legendary' as const;
        itemLevel = Math.min(Math.max(r.level, template.minLevel), template.maxLevel);
      } else {
        const pool = itemTemplates.filter((t) => t.slot === recipe.slot && itemAvailableAt(t, itemLevel));
        if (pool.length === 0) throw new GameError('NO_TEMPLATE', '這個等級沒有可鍛造的範本');
        template = rng.weighted(pool, (t) => t.weight);
        rarity = rollCraftRarity(rng, recipe.tier, cfg);
      }
      // 與掉落、商店共用同一個裝備產生器
      const item: Item = generateItem(rng, cfg, affixes, { id: randomUUID(), template, itemLevel, rarity });
      this.g.insertItem(characterId, item, { location: 'bag', page: cell.page, cell: cell.cell });
      this.g.events.emit({ type: 'ItemCrafted', characterId });
      if (template.unique) this.g.events.emit({ type: 'UniqueObtained', characterId });
      return { item };
    });
    return { item: res.item, forge: this.state(characterId), character: this.g.getOverview(characterId) };
  }

  /** 找到這個角色擁有的物品(背包、身上、部將身上都可以)。 */
  private findItem(characterId: string, itemId: string): { item: Item; row: Row } {
    const row = this.g.db.prepare('SELECT * FROM items WHERE id = ? AND character_id = ?').get(itemId, characterId) as Row | undefined;
    if (!row) throw new GameError('NOT_FOUND', '找不到這件物品', 404);
    return { item: { ...(JSON.parse(row.data) as Item), id: row.id }, row };
  }

  refinePreview(characterId: string, itemId: string) {
    const { item } = this.findItem(characterId, itemId);
    const cfg = this.g.cfg;
    const refine = item.refine ?? 0;
    return {
      refine,
      max: cfg.crafting.refine.max,
      chance: refine >= cfg.crafting.refine.max ? 0 : refineChance(refine, cfg),
      cost: refineCost(item, cfg),
      next: refine >= cfg.crafting.refine.max ? null : applyRefine(item, cfg),
    };
  }

  refine(characterId: string, itemId: string, key?: string) {
    const res = this.g.run(characterId, key, () => {
      const r = this.g.loadChar(characterId);
      this.g.requireInCity(r);
      const cfg = this.g.cfg;
      const { item } = this.findItem(characterId, itemId);
      const cur = item.refine ?? 0;
      if (cur >= cfg.crafting.refine.max) throw new GameError('MAX_REFINE', `精煉已達上限 +${cfg.crafting.refine.max}`);
      const cost = refineCost(item, cfg);
      const pay = this.g.db.prepare('UPDATE characters SET gold = gold - ? WHERE id = ? AND gold >= ?').run(cost.gold, characterId, cost.gold);
      if (Number(pay.changes) !== 1) throw new GameError('NOT_ENOUGH_GOLD', `金幣不足,需要 ${cost.gold} 金幣`);
      this.g.spendMaterials(characterId, { iron: cost.iron });
      const rng = createRng(this.g.seedSource());
      const success = rng.chance(refineChance(cur, cfg));
      let result: Item;
      if (success) {
        result = applyRefine(item, cfg);
        this.g.events.emit({ type: 'ItemRefined', characterId, level: result.refine ?? 0 });
        // 條件更新:只有精煉等級沒變才寫入,避免同時精煉兩次
        const res = this.g.db
          .prepare("UPDATE items SET data = ? WHERE id = ? AND character_id = ? AND json_extract(data, '$.refine') IS ?")
          .run(JSON.stringify(result), itemId, characterId, cur === 0 ? null : cur);
        if (Number(res.changes) !== 1) throw new GameError('CONFLICT', '物品已變動,請重試', 409);
      } else {
        result = item;
      }
      return { success, item: result };
    });
    return { success: res.success, item: res.item, forge: this.state(characterId), character: this.g.getOverview(characterId) };
  }
}
