import { goldPerFight, rankIndex } from '@sgz/core';
import { AMBITION_METRIC_TEXT, ambitionById, ambitions, type AmbitionDef, type AmbitionMetric, type CouncilKind } from '@sgz/data';
import { GameError } from './errors';
import type { Game } from './game';

type Row = Record<string, any>;

/**
 * 志向:選一條路,分階達成。條件全部從角色現有的狀態算(不訂閱事件),所以舊存檔一進來就有進度。
 * 每一階要自己回來「立名」才算達成(條件更新,只會領一次);達成的階數讓本行的評定差事賞賜更多。
 */
export class AmbitionService {
  constructor(private readonly g: Game) {}

  private dayMs(): number {
    return 86_400_000 / Math.max(0.0001, this.g.cfg.gameSpeed);
  }

  /** 各項指標現在的數值。 */
  metrics(characterId: string): Record<AmbitionMetric, number> {
    const r = this.g.loadChar(characterId);
    const one = (sql: string, ...args: Array<string | number>) => Number((this.g.db.prepare(sql).get(...args) as { n: number | null } | undefined)?.n ?? 0);
    const m = this.g.db.prepare('SELECT contribution FROM faction_members WHERE character_id = ?').get(characterId) as { contribution: number } | undefined;
    const g = this.g.growthOf(r);
    const T = this.g.cfg.bonds.tiers;
    return {
      level: r.level,
      wins: r.wins,
      fame: r.fame,
      arena: r.arena_rank < 21 ? 22 - r.arena_rank : 0,
      dungeons: one('SELECT COALESCE(SUM(completions), 0) AS n FROM dungeon_progress WHERE character_id = ?', characterId),
      dungeon_kinds: one('SELECT COUNT(*) AS n FROM dungeon_progress WHERE character_id = ? AND completions > 0', characterId),
      rank: m ? rankIndex(m.contribution, this.g.cfg) : 0,
      council_a: one("SELECT COUNT(*) AS n FROM council_terms WHERE character_id = ? AND status = 'done' AND json_extract(result, '$.grade') = 'a'", characterId),
      vows: one("SELECT COUNT(*) AS n FROM council_terms WHERE character_id = ? AND status = 'done' AND pledge = 'vow' AND json_extract(result, '$.grade') = 'a'", characterId),
      favor: one('SELECT favor AS n FROM council_state WHERE character_id = ?', characterId),
      growth_war: g.str + g.dex + g.agi + g.con,
      growth_gov: g.cha + g.int,
      bonds: one('SELECT COUNT(*) AS n FROM bonds WHERE character_id = ? AND points >= ?', characterId, T[0]!),
      close_bonds: one('SELECT COUNT(*) AS n FROM bonds WHERE character_id = ? AND points >= ?', characterId, T[2]!),
      traits: one('SELECT COUNT(*) AS n FROM character_traits WHERE character_id = ?', characterId),
      pupils: one('SELECT COUNT(*) AS n FROM mercenaries WHERE character_id = ? AND mentor IS NOT NULL', characterId),
      mercs: one('SELECT COUNT(*) AS n FROM mercenaries WHERE character_id = ?', characterId),
      war_fights: one('SELECT COALESCE(SUM(fights), 0) AS n FROM war_fights WHERE character_id = ?', characterId),
      // 出生的那座城也算一座
      cities: 1 + one("SELECT COUNT(DISTINCT to_city) AS n FROM travel_log WHERE character_id = ? AND arrive_at <= ? AND to_city != (SELECT from_city FROM travel_log WHERE character_id = ? ORDER BY depart_at LIMIT 1)", characterId, this.g.now(), characterId),
      stories: one("SELECT COUNT(*) AS n FROM story_quests WHERE character_id = ? AND status = 'claimed'", characterId),
    };
  }

  private row(characterId: string): { path: string; chosen_at: number } | null {
    return (this.g.db.prepare('SELECT path, chosen_at FROM ambitions WHERE character_id = ?').get(characterId) as any) ?? null;
  }

  /** 這條路已經立名到第幾階(0 = 還沒有)。 */
  private claimed(characterId: string, path: string): number {
    return Number((this.g.db.prepare('SELECT COALESCE(MAX(stage), 0) AS n FROM ambition_stages WHERE character_id = ? AND path = ?').get(characterId, path) as { n: number }).n);
  }

  /** 給評定用:這種差事是不是本行、加成多少倍。 */
  councilBonus(characterId: string, kind: CouncilKind): number {
    const cur = this.row(characterId);
    const def = cur ? ambitionById.get(cur.path) : undefined;
    if (!cur || !def || !def.kinds.includes(kind)) return 1;
    return 1 + this.claimed(characterId, cur.path) * this.g.cfg.ambition.councilBonusPerStage;
  }

  /** 現在的稱號(沒有志向或還沒立名就是 null)。 */
  title(characterId: string): string | null {
    const cur = this.row(characterId);
    const def = cur ? ambitionById.get(cur.path) : undefined;
    if (!cur || !def) return null;
    const s = this.claimed(characterId, cur.path);
    return s > 0 ? def.stages[s - 1]!.title : null;
  }

  private reward(stage: number, level: number) {
    const A = this.g.cfg.ambition.stage;
    const i = Math.min(stage, A.jade.length) - 1;
    return { gold: Math.round(goldPerFight(level, this.g.cfg) * A.goldFights[i]!), jade: A.jade[i]!, fame: A.fame[i]! };
  }

  private pathView(def: AmbitionDef, m: Record<AmbitionMetric, number>, claimed: number, level: number) {
    return {
      id: def.id,
      name: def.name,
      motto: def.motto,
      description: def.description,
      claimed,
      title: claimed > 0 ? def.stages[claimed - 1]!.title : null,
      stages: def.stages.map((s, i) => {
        const needs = s.needs.map((x) => ({ metric: x.metric, text: AMBITION_METRIC_TEXT[x.metric], target: x.target, have: Math.min(x.target, m[x.metric]), ok: m[x.metric] >= x.target }));
        return { stage: i + 1, title: s.title, needs, met: needs.every((x) => x.ok), claimed: i < claimed, reward: this.reward(i + 1, level) };
      }),
    };
  }

  view(characterId: string) {
    const A = this.g.cfg.ambition;
    const r = this.g.loadChar(characterId);
    const m = this.metrics(characterId);
    const cur = this.row(characterId);
    const now = this.g.now();
    const switchAt = cur ? cur.chosen_at + A.switchDays * this.dayMs() : 0;
    const paths = ambitions.map((d) => this.pathView(d, m, this.claimed(characterId, d.id), r.level));
    const mine = cur ? paths.find((p) => p.id === cur.path) ?? null : null;
    const next = mine ? mine.stages.find((s) => !s.claimed) ?? null : null;
    return {
      serverTime: now,
      current: mine ? { id: mine.id, name: mine.name, title: mine.title, claimed: mine.claimed, total: mine.stages.length, next, canClaim: !!next && next.met, councilBonus: Math.round(mine.claimed * A.councilBonusPerStage * 100) } : null,
      canSwitch: !cur || now >= switchAt,
      switchAt: cur && now < switchAt ? switchAt : null,
      paths,
      rules: { switchDays: A.switchDays, councilBonusPerStage: Math.round(A.councilBonusPerStage * 100) },
    };
  }

  /** 立志或改志:改志有冷卻;各條路立過的名都留著,換回來不用重來。 */
  choose(characterId: string, pathId: string, key?: string) {
    if (!ambitionById.has(pathId)) throw new GameError('NOT_FOUND', '沒有這個志向', 404);
    this.g.run(characterId, key, () => {
      const cur = this.row(characterId);
      const now = this.g.now();
      if (cur?.path === pathId) throw new GameError('SAME', '這已經是你的志向了');
      if (cur && now < cur.chosen_at + this.g.cfg.ambition.switchDays * this.dayMs()) throw new GameError('COOLDOWN', '剛立下志向,還不能改');
      this.g.db
        .prepare('INSERT INTO ambitions (character_id, path, chosen_at) VALUES (?, ?, ?) ON CONFLICT(character_id) DO UPDATE SET path = excluded.path, chosen_at = excluded.chosen_at')
        .run(characterId, pathId, now);
      return { ok: true };
    });
    return { ambition: this.view(characterId) };
  }

  /** 立名:目前志向的下一階條件都滿足時,領這一階的稱號與獎勵。 */
  claim(characterId: string, key?: string) {
    const got = this.g.run(characterId, key, () => {
      const cur = this.row(characterId);
      const def = cur ? ambitionById.get(cur.path) : undefined;
      if (!cur || !def) throw new GameError('NO_AMBITION', '你還沒有立下志向');
      const stage = this.claimed(characterId, cur.path) + 1;
      const s = def.stages[stage - 1];
      if (!s) throw new GameError('MAXED', '這條路你已經走到頂了');
      const m = this.metrics(characterId);
      if (!s.needs.every((x) => m[x.metric] >= x.target)) throw new GameError('NOT_READY', '條件還沒有全部達成');
      const ins = this.g.db.prepare('INSERT OR IGNORE INTO ambition_stages (character_id, path, stage, claimed_at) VALUES (?, ?, ?, ?)').run(characterId, cur.path, stage, this.g.now());
      if (Number(ins.changes) !== 1) throw new GameError('CONFLICT', '資料已變動,請重試', 409);
      const r = this.g.loadChar(characterId);
      const rw = this.reward(stage, r.level);
      this.g.award(characterId, rw);
      if (stage >= 3) this.g.addChronicle('ambition', `${r.name}立志「${def.name}」,如今人稱「${s.title}」。`, { characterId, uniq: `ambition:${characterId}:${cur.path}:${stage}` });
      return { title: s.title, stage, reward: rw };
    });
    return { claimed: got, ambition: this.view(characterId), character: this.g.getOverview(characterId) };
  }

  /** 給總覽的提示用。 */
  hint(characterId: string): { text: string } | null {
    const v = this.view(characterId);
    if (!v.current) return { text: '你還沒有立下志向。選一條路,之後的目標會清楚很多。' };
    if (v.current.canClaim && v.current.next) return { text: `志向「${v.current.name}」的下一階「${v.current.next.title}」條件都達成了,可以立名領獎。` };
    return null;
  }
}
