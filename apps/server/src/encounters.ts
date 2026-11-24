import { MATERIAL_NAMES, createRng, encounterChance, expToNext, goldPerFight, seedOf, type Activity, type EncounterTrigger, type MaterialKind } from '@sgz/core';
import { cities, encounters, type EncounterDef, type FigureDef } from '@sgz/data';
import type { BondService } from './bonds';
import type { Game } from './game';
import type { HistoryService } from './history';

type Row = Record<string, any>;
const cityName = (id: string): string => cities.find((c) => c.id === id)?.name ?? id;

export interface EncounterView {
  id: string;
  title: string;
  text: string;
  at: number;
  cityName: string;
  reward: { gold?: number; exp?: number; fame?: number; heal?: number; material?: string; materialCount?: number; bond?: { name: string; gained: number }; prospect?: string };
}

/**
 * 見聞:行程、切磋、旅行抵達時有機率遇到的小事。
 * 亂數的種子來自「角色 + 觸發 + 戳記」,所以同一次觸發的結果固定、不能重抽;
 * (角色, 觸發, 戳記) 在資料庫裡唯一,同一次觸發也不會結算兩次。
 */
export class EncounterService {
  /** 拔擢:見聞裡有機率發現可造之材。由 app 接上;沒接就不會發現 */
  prospects: { fromEncounter(characterId: string, stamp: string): string | null } | null = null;

  constructor(
    private readonly g: Game,
    private readonly hist: HistoryService,
    private readonly bonds: BondService,
    /** 關閉時永遠不會遇到(測試預設關閉) */
    private readonly enabled = true,
  ) {
    g.events.on((e) => {
      if (e.type === 'Arrived') this.roll(e.characterId, 'arrive', e.cityId, String(e.at));
    });
  }

  private todayCount(characterId: string): number {
    return (this.g.db.prepare('SELECT COUNT(*) AS n FROM encounter_log WHERE character_id = ? AND day_key = ?').get(characterId, this.g.dayKey()) as { n: number }).n;
  }

  private eligible(trigger: EncounterTrigger, cityId: string, opts: { activity?: Activity; hasFigure: boolean; hasFaction: boolean; month: number }): EncounterDef[] {
    return encounters.filter(
      (d) =>
        d.triggers.includes(trigger) &&
        (!d.cities || d.cities.includes(cityId)) &&
        (!d.months || d.months.includes(opts.month)) &&
        (trigger !== 'activity' || !d.activities || (!!opts.activity && d.activities.includes(opts.activity))) &&
        (!d.needFigure || opts.hasFigure) &&
        (!d.needFaction || opts.hasFaction),
    );
  }

  /**
   * 擲一次見聞。沒遇到(或今天已達上限)回傳 null。必須在交易內呼叫。
   * @param stamp 這次觸發的唯一戳記(行程的結束時間、抵達時間、切磋的戰報 id)
   */
  roll(characterId: string, trigger: EncounterTrigger, cityId: string, stamp: string, opts: { hours?: number; activity?: Activity; figureId?: string } = {}): EncounterView | null {
    if (!this.enabled || this.g.isNpc(characterId)) return null;
    const cfg = this.g.cfg;
    const rng = createRng(seedOf(`${characterId}|${trigger}|${stamp}`));
    if (!rng.chance(encounterChance(trigger, opts.hours ?? 0, cfg))) return null;
    if (this.todayCount(characterId) >= cfg.encounters.dailyMax) return null;

    const here = this.hist.figuresAt(cityId);
    const hasFaction = !!this.g.db.prepare('SELECT 1 FROM faction_members WHERE character_id = ?').get(characterId);
    const pool = this.eligible(trigger, cityId, { activity: opts.activity, hasFigure: here.length > 0, hasFaction, month: this.g.date().month });
    if (pool.length === 0) return null;
    const def = rng.weighted(pool, (d) => d.weight);
    const figure: FigureDef | null = def.needFigure ? (here.find((d) => d.id === opts.figureId) ?? rng.pick(here)) : null;
    const title = def.title;
    const text = def.text.replaceAll('{city}', cityName(cityId)).replaceAll('{figure}', figure?.name ?? '');
    const now = this.g.now();

    // 先寫紀錄(唯一鍵擋掉重複),寫成功才發獎勵
    const ins = this.g.db
      .prepare('INSERT OR IGNORE INTO encounter_log (character_id, encounter_id, trigger, stamp, city_id, day_key, title, text, reward, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(characterId, def.id, trigger, stamp, cityId, this.g.dayKey(now), title, text, '{}', now);
    if (Number(ins.changes) !== 1) return null;

    const r = this.g.loadChar(characterId);
    const reward: EncounterView['reward'] = {};
    const gold = def.reward.goldFights ? Math.max(1, Math.round(goldPerFight(r.level, cfg) * def.reward.goldFights)) : 0;
    const exp = def.reward.expPct ? Math.max(1, Math.round(expToNext(r.level, cfg) * def.reward.expPct)) : 0;
    const fame = def.reward.fame ?? 0;
    if (gold > 0 || exp > 0 || fame > 0) {
      this.g.award(characterId, { gold, exp, fame });
      if (gold > 0) reward.gold = gold;
      if (exp > 0) reward.exp = exp;
      if (fame > 0) reward.fame = fame;
    }
    if (def.reward.healPct) {
      const fresh = this.g.loadChar(characterId);
      const live = this.g.liveState(fresh, this.g.equippedOf(this.g.loadItems(characterId)), now);
      const hp = Math.min(live.max, live.hp.hp + live.max * def.reward.healPct);
      this.g.db
        .prepare('UPDATE characters SET hp = ?, hp_updated_at = ?, exp_points = ?, exp_points_updated_at = ? WHERE id = ?')
        .run(hp, now, live.ap.points, live.ap.updatedAt, characterId);
      const healed = Math.round(hp - live.hp.hp);
      if (healed > 0) reward.heal = healed;
    }
    if (def.reward.material) {
      const kind: MaterialKind = def.reward.material;
      const count = def.reward.materialCount ?? 1;
      this.g.addMaterials(characterId, { [kind]: count });
      reward.material = MATERIAL_NAMES[kind];
      reward.materialCount = count;
    }
    if (figure) {
      const gained = this.bonds.add(characterId, figure.id, cfg.bonds.encounter);
      if (gained > 0) reward.bond = { name: figure.name, gained };
    }
    const found = this.prospects?.fromEncounter(characterId, `${trigger}|${stamp}`) ?? null;
    if (found) reward.prospect = found;
    this.g.db.prepare('UPDATE encounter_log SET reward = ? WHERE character_id = ? AND trigger = ? AND stamp = ?').run(JSON.stringify(reward), characterId, trigger, stamp);
    return { id: def.id, title, text, at: now, cityName: cityName(cityId), reward };
  }

  /** 最近的見聞(見聞錄)。 */
  recent(characterId: string, limit = this.g.cfg.encounters.show): EncounterView[] {
    const rows = this.g.db.prepare('SELECT * FROM encounter_log WHERE character_id = ? ORDER BY id DESC LIMIT ?').all(characterId, limit) as Row[];
    return rows.map((x) => ({ id: x.encounter_id as string, title: x.title as string, text: x.text as string, at: x.at as number, cityName: cityName(x.city_id as string), reward: JSON.parse(x.reward as string) as EncounterView['reward'] }));
  }

  /** 今天還能遇到幾件。 */
  left(characterId: string): number {
    return Math.max(0, this.g.cfg.encounters.dailyMax - this.todayCount(characterId));
  }
}
