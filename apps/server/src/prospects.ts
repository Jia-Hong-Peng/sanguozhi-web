import { randomUUID } from 'node:crypto';
import {
  BOND_TIER_NAMES,
  GRADES,
  GRADE_NAMES,
  ROLES,
  ROLE_NAMES,
  chainChance,
  createRng,
  describeFx,
  inheritChance,
  mentorKind,
  rollProspectGrade,
  seedOf,
  type Grade,
  type Mercenary,
  type PartyUnit,
  type Role,
} from '@sgz/core';
import { figureActive, figureById, figures, mercenaryNames, traitById, traitOfFigure } from '@sgz/data';
import type { BondService } from './bonds';
import { GameError } from './errors';
import type { Game } from './game';

type Row = Record<string, any>;
type Source = 'boss' | 'dungeon' | 'war' | 'encounter';
const SOURCE_TEXT: Record<Source, string> = { boss: '擊敗首領後', dungeon: '通關關隘後', war: '參戰獲勝後', encounter: '遊歷見聞時' };
const ALL_NAMES = ROLES.flatMap((r) => mercenaryNames[r]);

/**
 * 拔擢:打贏首領、通關關隘、參戰獲勝、遇到見聞時,有機率發現一名「可造之材」。
 * 選一位名師(交情夠深的歷史人物)或自己帶,等一段時間後成為部將;出師時才知道資質。
 * 名師帶出來的門生可能學到名師的招牌特技,而且和同一位名師的其他門生(以及向他拜過師的我)是同門,
 * 隊伍戰鬥中同門之間會連鎖。
 */
export class ProspectService {
  constructor(
    private readonly g: Game,
    private readonly bonds: BondService,
  ) {
    g.events.on((e) => {
      if (e.type === 'MonsterDefeated' && e.boss) this.maybeFind(e.characterId, 'boss');
      else if (e.type === 'DungeonCompleted') this.maybeFind(e.characterId, 'dungeon');
      else if (e.type === 'BattleWon' && e.source === 'war') this.maybeFind(e.characterId, 'war');
    });
  }

  private rows(characterId: string): Row[] {
    return this.g.db.prepare('SELECT * FROM prospects WHERE character_id = ? ORDER BY found_at, id').all(characterId) as Row[];
  }

  private hourMs(): number {
    return 3_600_000 / Math.max(0.0001, this.g.cfg.gameSpeed);
  }

  /** 擲一次「有沒有發現」。種子來自角色、來源與目前累計的發現次數與時間,不佔用戰鬥的亂數。必須在交易內呼叫。 */
  private maybeFind(characterId: string, source: Source, stamp = ''): string | null {
    const cfg = this.g.cfg;
    const chance = cfg.prospects.find[source];
    if (chance <= 0 || this.g.isNpc(characterId)) return null;
    const r = this.g.loadChar(characterId);
    if ((r.level as number) < cfg.mercenary.minLevel) return null;
    if (this.rows(characterId).length >= cfg.prospects.maxHeld) return null;
    const rng = createRng(seedOf(`${characterId}|prospect|${source}|${stamp || this.g.now()}|${r.wins}`));
    if (!rng.chance(chance)) return null;
    const name = rng.pick(ALL_NAMES);
    this.insert(characterId, source, name);
    return name;
  }

  /**
   * 見聞結算時呼叫:有機率在這件見聞裡發現一名可造之材,回傳他的名字(沒有就是 null)。
   * 種子帶見聞的戳記,同一件見聞的結果固定。必須在交易內呼叫。
   */
  fromEncounter(characterId: string, stamp: string): string | null {
    return this.maybeFind(characterId, 'encounter', stamp);
  }

  private insert(characterId: string, source: Source, name: string): string {
    const id = randomUUID();
    this.g.db
      .prepare("INSERT INTO prospects (id, character_id, name, source, found_at, status, role, mentor, ready_at) VALUES (?, ?, ?, ?, ?, 'found', NULL, NULL, NULL)")
      .run(id, characterId, name, source, this.g.now());
    return id;
  }

  /** 測試與管理用:直接給一名可造之材(仍受保留上限限制)。 */
  grant(characterId: string, source: Source = 'boss'): string | null {
    return this.g.run(characterId, undefined, () => {
      if (this.rows(characterId).length >= this.g.cfg.prospects.maxHeld) return { id: null as string | null };
      return { id: this.insert(characterId, source, ALL_NAMES[this.rows(characterId).length % ALL_NAMES.length]!) as string | null };
    }).id;
  }

  private busyUntil(characterId: string, figureId: string): number {
    const training = this.rows(characterId).find((p) => p.status === 'training' && p.mentor === figureId);
    if (training) return training.ready_at as number;
    const cd = this.g.db.prepare('SELECT until FROM mentor_cooldowns WHERE character_id = ? AND figure_id = ?').get(characterId, figureId) as { until: number } | undefined;
    return cd && cd.until > this.g.now() ? cd.until : 0;
  }

  /** 我現在能請的名師:交情夠、還在場的歷史人物。 */
  private mentors(characterId: string) {
    const cfg = this.g.cfg;
    const n = this.g.date();
    return figures
      .filter((d) => figureActive(d, n) && this.bonds.tierOf(characterId, d.id) >= cfg.prospects.mentorTier)
      .map((d) => {
        const t = traitOfFigure(d.id);
        const close = this.bonds.tierOf(characterId, d.id) >= 3;
        return {
          id: d.id,
          name: d.name,
          grade: d.grade,
          gradeName: GRADE_NAMES[d.grade as Grade],
          kind: mentorKind(d.grade),
          close,
          trait: t ? { name: t.name, effect: describeFx(t.fx, cfg), teachable: t.teachable, chance: inheritChance(t.teachable, close, cfg) } : null,
          chain: chainChance(close, cfg),
          busyUntil: this.busyUntil(characterId, d.id),
        };
      })
      .sort((a, b) => Number(b.close) - Number(a.close) || GRADES.indexOf(b.grade as Grade) - GRADES.indexOf(a.grade as Grade));
  }

  view(characterId: string) {
    const cfg = this.g.cfg;
    const P = cfg.prospects;
    const pct = (w: number[]) => {
      const sum = w.reduce((a, b) => a + b, 0) || 1;
      return w.map((x) => Math.round((x / sum) * 1000) / 10);
    };
    return {
      serverTime: this.g.now(),
      prospects: this.rows(characterId).map((p) => ({
        id: p.id as string,
        name: p.name as string,
        foundText: SOURCE_TEXT[p.source as Source] ?? '',
        status: p.status as 'found' | 'training',
        role: (p.role as Role | null) ?? null,
        roleName: p.role ? ROLE_NAMES[p.role as Role] : null,
        mentorName: p.mentor ? (figureById.get(p.mentor as string)?.name ?? null) : null,
        readyAt: (p.ready_at as number | null) ?? null,
        ready: p.status === 'training' && (p.ready_at as number) <= this.g.now(),
      })),
      mentors: this.mentors(characterId),
      roles: ROLES.map((r) => ({ id: r, name: ROLE_NAMES[r] })),
      rules: {
        maxHeld: P.maxHeld,
        maxTraining: P.maxTraining,
        trainHours: P.trainHours,
        mentorTierName: BOND_TIER_NAMES[P.mentorTier]!,
        mentorCooldownDays: P.mentorCooldownDays,
        levelGap: P.levelGap,
        find: { boss: P.find.boss, dungeon: P.find.dungeon, war: P.find.war, encounter: P.find.encounter },
        grades: { names: GRADES.map((x) => GRADE_NAMES[x]), self: pct(P.grades.self), low: pct(P.grades.low), high: pct(P.grades.high) },
        inherit: P.inherit,
        chain: { chance: cfg.chain.chance, closeChance: cfg.chain.closeChance, power: cfg.chain.power },
      },
    };
  }

  /** 開始培養:選職位,選名師(null = 自己帶)。 */
  train(characterId: string, prospectId: string, role: string, mentorId: string | null, key?: string) {
    if (!(ROLES as readonly string[]).includes(role)) throw new GameError('BAD_ROLE', '未知的職位');
    this.g.run(characterId, key, () => {
      const cfg = this.g.cfg;
      const rows = this.rows(characterId);
      const p = rows.find((x) => x.id === prospectId);
      if (!p) throw new GameError('NOT_FOUND', '找不到這名可造之材', 404);
      if (p.status !== 'found') throw new GameError('ALREADY', '他已經在培養中');
      if (rows.filter((x) => x.status === 'training').length >= cfg.prospects.maxTraining) throw new GameError('BUSY', `同時只能培養 ${cfg.prospects.maxTraining} 名`);
      if (mentorId !== null) {
        const d = figureById.get(mentorId);
        if (!d) throw new GameError('NOT_FOUND', '找不到這位人物', 404);
        if (!figureActive(d, this.g.date())) throw new GameError('GONE', `${d.name}已經退場`);
        if (this.bonds.tierOf(characterId, mentorId) < cfg.prospects.mentorTier) throw new GameError('BOND_LOW', `和${d.name}的交情要到${BOND_TIER_NAMES[cfg.prospects.mentorTier]}`);
        if (this.busyUntil(characterId, mentorId) > this.g.now()) throw new GameError('MENTOR_BUSY', `${d.name}現在沒空再帶一名門生`);
      }
      const ready = this.g.now() + Math.round(cfg.prospects.trainHours * this.hourMs());
      const upd = this.g.db
        .prepare("UPDATE prospects SET status = 'training', role = ?, mentor = ?, ready_at = ? WHERE id = ? AND character_id = ? AND status = 'found'")
        .run(role, mentorId, ready, prospectId, characterId);
      if (Number(upd.changes) !== 1) throw new GameError('CONFLICT', '資料已變動,請重試', 409);
      return { ok: true };
    });
    return { prospects: this.view(characterId) };
  }

  /** 出師:成為部將,這時才揭曉資質與有沒有學到名師的特技。 */
  finish(characterId: string, prospectId: string, key?: string) {
    const out = this.g.run(characterId, key, () => {
      const cfg = this.g.cfg;
      const now = this.g.now();
      const p = this.rows(characterId).find((x) => x.id === prospectId);
      if (!p) throw new GameError('NOT_FOUND', '找不到這名可造之材', 404);
      if (p.status !== 'training') throw new GameError('NOT_TRAINING', '他還沒有開始培養');
      if ((p.ready_at as number) > now) throw new GameError('NOT_READY', '還沒有出師');
      const r = this.g.loadChar(characterId);
      const count = (this.g.db.prepare('SELECT COUNT(*) AS n FROM mercenaries WHERE character_id = ?').get(characterId) as { n: number }).n;
      const cap = cfg.mercenary.maxRoster + (r.roster_bonus as number) + this.g.rankPerks(characterId).rosterBonus;
      if (count >= cap) throw new GameError('ROSTER_FULL', `部將已滿(${cap} 名),請先到部將頁騰出位置`);

      const mentor = p.mentor ? (figureById.get(p.mentor as string) ?? null) : null;
      // 種子在開始培養時就定了(門生、名師、職位、出師時間),結果不能靠重試改變
      const rng = createRng(seedOf(`${p.id}|${p.mentor ?? 'self'}|${p.role}|${p.ready_at}`));
      const grade = rollProspectGrade(rng, mentorKind(mentor?.grade), cfg);
      let traitId: string | null = null;
      if (mentor) {
        const t = traitOfFigure(mentor.id);
        const close = this.bonds.tierOf(characterId, mentor.id) >= 3;
        if (t && rng.chance(inheritChance(t.teachable, close, cfg))) traitId = t.id;
      }
      const del = this.g.db.prepare("DELETE FROM prospects WHERE id = ? AND character_id = ? AND status = 'training'").run(prospectId, characterId);
      if (Number(del.changes) !== 1) throw new GameError('CONFLICT', '資料已變動,請重試', 409);
      const role = p.role as Role;
      const level = Math.max(1, (r.level as number) - cfg.prospects.levelGap);
      this.g.db
        .prepare('INSERT INTO mercenaries (id, character_id, name, role, level, exp, priority, recruited_at, grade, mentor, trait_id) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)')
        .run(randomUUID(), characterId, p.name, role, level, role === 'dps' ? 'weakest' : 'random', now, grade, mentor?.id ?? null, traitId);
      if (mentor) {
        const until = now + Math.round(cfg.prospects.mentorCooldownDays * 24 * this.hourMs());
        this.g.db
          .prepare('INSERT INTO mentor_cooldowns (character_id, figure_id, until) VALUES (?, ?, ?) ON CONFLICT(character_id, figure_id) DO UPDATE SET until = excluded.until')
          .run(characterId, mentor.id, until);
        this.g.addChronicle('pupil', `${r.name}成為第一位請${mentor.name}帶出門生的人。`, { characterId, uniq: `pupil:${mentor.id}` });
      }
      this.g.events.emit({ type: 'MercHired', characterId });
      const t = traitId ? traitById.get(traitId)! : null;
      return {
        result: {
          name: p.name as string,
          roleName: ROLE_NAMES[role],
          level,
          grade,
          gradeName: GRADE_NAMES[grade],
          mentorName: mentor?.name ?? null,
          trait: t ? { name: t.name, effect: describeFx(t.fx, cfg) } : null,
        },
      };
    });
    return { ...out, prospects: this.view(characterId) };
  }

  /** 放棄一名可造之材(還沒開始培養的,或培養中的)。 */
  dismiss(characterId: string, prospectId: string, key?: string) {
    this.g.run(characterId, key, () => {
      const del = this.g.db.prepare('DELETE FROM prospects WHERE id = ? AND character_id = ?').run(prospectId, characterId);
      if (Number(del.changes) !== 1) throw new GameError('NOT_FOUND', '找不到這名可造之材', 404);
      return { ok: true };
    });
    return { prospects: this.view(characterId) };
  }

  // ------------------------------------------------------------ 戰鬥:師門與連鎖

  private school(characterId: string, figureId: string) {
    return { id: figureId, chance: chainChance(this.bonds.tierOf(characterId, figureId) >= 3, this.g.cfg) };
  }

  /** 玩家的師門:向哪些人物拜過師。 */
  playerSchools(characterId: string): PartyUnit['schools'] {
    if (this.g.isNpc(characterId)) return undefined;
    const ids = (this.g.db.prepare('SELECT DISTINCT source_figure FROM character_traits WHERE character_id = ?').all(characterId) as Row[]).map((x) => x.source_figure as string);
    return ids.length ? ids.map((id) => this.school(characterId, id)) : undefined;
  }

  /** 部將的師門:他的名師。 */
  mercSchools(ownerId: string, m: Mercenary): PartyUnit['schools'] {
    return m.mentor ? [this.school(ownerId, m.mentor)] : undefined;
  }

  /** 每位名師名下,我有幾名門生(名將錄用)。 */
  pupilCounts(characterId: string): Map<string, number> {
    const rows = this.g.db.prepare('SELECT mentor, COUNT(*) AS n FROM mercenaries WHERE character_id = ? AND mentor IS NOT NULL GROUP BY mentor').all(characterId) as Row[];
    return new Map(rows.map((x) => [x.mentor as string, x.n as number]));
  }
}
