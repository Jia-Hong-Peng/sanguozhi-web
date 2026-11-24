import { BOND_TIER_NAMES, TRAIT_STAT_TEXT, applyTraits, describeFx, mergeFx, traitSlotsAt, type PartyUnit, type TraitDef, type TraitFx, type TraitStat } from '@sgz/core';
import { achievements, figureActive, figureById, figures, traitById, traitOfFigure } from '@sgz/data';
import type { BondService } from './bonds';
import { GameError } from './errors';
import type { Game } from './game';

type Row = Record<string, any>;

const BOSS_ACHIEVEMENTS = achievements.filter((a) => a.metric === 'bosses').map((a) => a.id);

/**
 * 招牌特技與拜師。
 * 每位歷史人物有一個招牌特技;可傳授的,玩家在交情夠、條件到時可以拜師學會,之後永久擁有。
 * 裝進特技槽的才會生效,而且只在隊伍戰鬥生效(由 ClassService.playerUnit 套用)。
 */
export class TraitService {
  constructor(
    private readonly g: Game,
    private readonly bonds: BondService,
  ) {}

  private rows(characterId: string): Row[] {
    return this.g.db.prepare('SELECT * FROM character_traits WHERE character_id = ? ORDER BY learned_at, trait_id').all(characterId) as Row[];
  }

  /** 拜師條件用的戰績。 */
  private stat(characterId: string, stat: TraitStat): number {
    const r = this.g.loadChar(characterId);
    switch (stat) {
      case 'wins':
        return r.wins as number;
      case 'fame':
        return r.fame as number;
      case 'level':
        return r.level as number;
      case 'dungeons':
        return (this.g.db.prepare('SELECT COALESCE(SUM(completions), 0) AS n FROM dungeon_progress WHERE character_id = ?').get(characterId) as { n: number }).n;
      case 'bosses': {
        if (BOSS_ACHIEVEMENTS.length === 0) return 0;
        const q = `SELECT COALESCE(MAX(progress), 0) AS n FROM achievements WHERE character_id = ? AND achievement_id IN (${BOSS_ACHIEVEMENTS.map(() => '?').join(',')})`;
        return (this.g.db.prepare(q).get(characterId, ...BOSS_ACHIEVEMENTS) as { n: number }).n;
      }
    }
  }

  /** 目前裝著、而且槽位已開放的特技。 */
  equipped(characterId: string): TraitDef[] {
    if (this.g.isNpc(characterId)) return [];
    const open = traitSlotsAt(this.g.loadChar(characterId).level as number, this.g.cfg);
    if (open === 0) return [];
    return this.rows(characterId)
      .filter((r) => r.slot !== null && (r.slot as number) <= open)
      .map((r) => traitById.get(r.trait_id as string))
      .filter((x): x is TraitDef => !!x);
  }

  fxOf(characterId: string): TraitFx {
    return mergeFx(this.equipped(characterId).map((t) => t.fx));
  }

  /** 把裝著的特技套到玩家的隊伍戰鬥單位上。 */
  apply(characterId: string, unit: PartyUnit): PartyUnit {
    const eq = this.equipped(characterId);
    const out = applyTraits(unit, mergeFx(eq.map((t) => t.fx)));
    return eq.length > 0 ? { ...out, traitNames: eq.map((t) => t.name) } : out;
  }

  private card(t: TraitDef) {
    return { id: t.id, name: t.name, lore: t.lore, effect: describeFx(t.fx, this.g.cfg), teachable: t.teachable };
  }

  /** 某位人物的招牌特技,以及我現在能不能向他拜師。 */
  ofFigure(characterId: string, figureId: string) {
    const d = figureById.get(figureId);
    const t = traitOfFigure(figureId);
    if (!d || !t) return null;
    const cfg = this.g.cfg;
    const learned = this.rows(characterId).some((r) => r.trait_id === t.id);
    const need = t.need ? { text: TRAIT_STAT_TEXT[t.need.stat](t.need.count), have: this.stat(characterId, t.need.stat), count: t.need.count } : null;
    let block: string | null = null;
    if (learned) block = '已學會';
    else if (!t.teachable) block = '獨門招牌,不外傳';
    else if (!figureActive(d, this.g.date())) block = '他已經退場';
    else if (this.bonds.tierOf(characterId, figureId) < cfg.traits.learnTier) block = `交情要到${BOND_TIER_NAMES[cfg.traits.learnTier]}`;
    else if (need && need.have < need.count) block = `還要${need.text}(現在 ${need.have.toLocaleString()})`;
    return { ...this.card(t), need, learned, canLearn: block === null, block };
  }

  /** 我的特技槽與學過的特技。 */
  view(characterId: string) {
    const cfg = this.g.cfg;
    const level = this.g.loadChar(characterId).level as number;
    const rows = this.rows(characterId);
    return {
      slots: cfg.traits.slotLevels.map((need, i) => {
        const r = rows.find((x) => x.slot === i + 1);
        return { slot: i + 1, level: need, open: level >= need, traitId: (r?.trait_id as string | undefined) ?? null };
      }),
      learned: rows
        .map((r) => {
          const t = traitById.get(r.trait_id as string);
          if (!t) return null;
          return { ...this.card(t), slot: r.slot as number | null, from: figureById.get(r.source_figure as string)?.name ?? null };
        })
        .filter((x): x is NonNullable<typeof x> => !!x),
      /** 所有可傳授的特技和教的人,讓玩家知道該去找誰 */
      catalog: [...traitById.values()]
        .filter((t) => t.teachable)
        .map((t) => ({ ...this.card(t), need: t.need ? TRAIT_STAT_TEXT[t.need.stat](t.need.count) : null, teachers: figures.filter((d) => traitOfFigure(d.id)?.id === t.id).map((d) => d.name) })),
      learnTierName: BOND_TIER_NAMES[cfg.traits.learnTier]!,
      rules: { openRounds: cfg.traits.openRounds },
    };
  }

  /** 拜師:學會這位人物的招牌特技。學會後自動裝進第一個空的、已開放的槽。 */
  learn(characterId: string, figureId: string, key?: string) {
    const d = figureById.get(figureId);
    const t = traitOfFigure(figureId);
    if (!d || !t) throw new GameError('NOT_FOUND', '找不到這位人物', 404);
    this.g.run(characterId, key, () => {
      const st = this.ofFigure(characterId, figureId)!;
      if (!st.canLearn) throw new GameError('CANNOT_LEARN', `還不能向${d.name}拜師:${st.block}`);
      const ins = this.g.db
        .prepare('INSERT OR IGNORE INTO character_traits (character_id, trait_id, source_figure, learned_at, slot) VALUES (?, ?, ?, ?, NULL)')
        .run(characterId, t.id, figureId, this.g.now());
      if (Number(ins.changes) !== 1) throw new GameError('ALREADY', '已經學過了');
      const open = traitSlotsAt(this.g.loadChar(characterId).level as number, this.g.cfg);
      const used = new Set(this.rows(characterId).map((r) => r.slot as number | null));
      for (let s = 1; s <= open; s++) {
        if (used.has(s)) continue;
        this.g.db.prepare('UPDATE character_traits SET slot = ? WHERE character_id = ? AND trait_id = ?').run(s, characterId, t.id);
        break;
      }
      const name = this.g.loadChar(characterId).name as string;
      this.g.addChronicle('mentor', `${name}成為第一位拜${d.name}為師的人,學得「${t.name}」。`, { characterId, uniq: `mentor:${d.id}` });
      return { ok: true };
    });
    return { traits: this.view(characterId), trait: this.card(t), teacher: d.name };
  }

  /** 把學過的特技裝進某個槽;traitId 為 null 則清空那個槽。 */
  equip(characterId: string, slot: number, traitId: string | null, key?: string) {
    const cfg = this.g.cfg;
    if (!Number.isInteger(slot) || slot < 1 || slot > cfg.traits.slotLevels.length) throw new GameError('BAD_SLOT', '沒有這個特技槽');
    this.g.run(characterId, key, () => {
      const level = this.g.loadChar(characterId).level as number;
      if (level < cfg.traits.slotLevels[slot - 1]!) throw new GameError('SLOT_LOCKED', `這個特技槽要等級 ${cfg.traits.slotLevels[slot - 1]} 才開放`);
      if (traitId !== null && !this.rows(characterId).some((r) => r.trait_id === traitId)) throw new GameError('NOT_LEARNED', '你還沒有學會這個特技');
      this.g.db.prepare('UPDATE character_traits SET slot = NULL WHERE character_id = ? AND slot = ?').run(characterId, slot);
      if (traitId !== null) this.g.db.prepare('UPDATE character_traits SET slot = ? WHERE character_id = ? AND trait_id = ?').run(slot, characterId, traitId);
      return { ok: true };
    });
    return { traits: this.view(characterId) };
  }
}
