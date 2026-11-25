import { BOND_TIER_NAMES, GRADE_NAMES, ROLE_NAMES, buildMercenaryUnit, describeFx, type Grade, type Mercenary, type PartyUnit } from '@sgz/core';
import { figureActive, figureById, figures, traitOfFigure } from '@sgz/data';
import type { BondService } from './bonds';
import type { ClassService } from './classes';
import { GameError } from './errors';
import type { Game } from './game';

/** 隊伍裡用來標示「助陣的名將」的代號前綴(放在部將 id 的位置)。 */
export const ASSIST_PREFIX = 'fig:';
export const isAssist = (id: string): boolean => id.startsWith(ASSIST_PREFIX);

/**
 * 助陣:請一位知交的名將陪你闖一趟關隘。
 * 他佔一個部將的位置,等級和你相同,帶著自己的招牌特技(獨門的也算);闖完(或放棄)之後要隔幾天才能再請同一位。
 * 名將沒有你給的裝備,用一組「裝備係數」代替(和勢力戰的 NPC 替身同一個做法)。
 */
export class AssistService {
  /** 結義:義兄弟助陣之後比較快有空。由 app 接上;沒接就一律用一般的冷卻 */
  sworn: ((characterId: string, figureId: string) => boolean) | null = null;

  constructor(
    private readonly g: Game,
    private readonly bonds: BondService,
    private readonly classes: ClassService,
  ) {}

  private hourMs(): number {
    return 3_600_000 / Math.max(0.0001, this.g.cfg.gameSpeed);
  }

  private readyAt(characterId: string, figureId: string): number {
    const row = this.g.db.prepare('SELECT until FROM assist_cooldowns WHERE character_id = ? AND figure_id = ?').get(characterId, figureId) as { until: number } | undefined;
    return row && row.until > this.g.now() ? row.until : 0;
  }

  /** 我現在能請來助陣的名將(交情夠、還在場),以及各自什麼時候有空。 */
  list(characterId: string) {
    const cfg = this.g.cfg;
    const n = this.g.date();
    return figures
      .filter((d) => figureActive(d, n) && this.bonds.tierOf(characterId, d.id) >= cfg.assist.tier)
      .map((d) => {
        const t = traitOfFigure(d.id);
        return {
          id: d.id,
          name: d.name,
          grade: d.grade,
          gradeName: GRADE_NAMES[d.grade as Grade],
          role: d.role,
          roleName: ROLE_NAMES[d.role],
          trait: t ? { name: t.name, effect: describeFx(t.fx, cfg) } : null,
          busyUntil: this.readyAt(characterId, d.id),
        };
      });
  }

  rules() {
    const A = this.g.cfg.assist;
    return { tierName: BOND_TIER_NAMES[A.tier]!, cooldownDays: A.cooldownDays };
  }

  private merc(figureId: string, level: number): Mercenary | null {
    const d = figureById.get(figureId);
    if (!d) return null;
    return { id: `${ASSIST_PREFIX}${d.id}`, name: d.name, role: d.role, level: Math.max(1, level), exp: 0, priority: 'weakest', grade: d.grade as Grade, traitId: traitOfFigure(d.id)?.id ?? null };
  }

  /** 助陣名將的戰鬥單位。level 是玩家現在的等級;hp 是他在這趟關隘裡剩下的生命(沒給就是滿的)。 */
  unit(characterId: string, figureId: string, level: number, hp?: number): PartyUnit | null {
    const m = this.merc(figureId, level);
    if (!m) return null;
    const cfg = this.g.cfg;
    const G = cfg.assist.gear;
    const b = buildMercenaryUnit(m, {}, cfg);
    const maxHp = Math.round(b.maxHp * G.hp);
    const geared: PartyUnit = {
      ...b,
      maxHp,
      hp: Math.min(maxHp, Math.max(1, Math.floor(hp ?? maxHp))),
      minDamage: Math.round(b.minDamage * G.dmg),
      maxDamage: Math.round(b.maxDamage * G.dmg),
      armor: Math.round(b.armor * G.armor),
    };
    return this.classes.mercUnit(m, geared, characterId);
  }

  /** 請他助陣:檢查交情、在不在場、有沒有空,然後記下冷卻。必須在交易內呼叫。 */
  take(characterId: string, figureId: string): void {
    const cfg = this.g.cfg;
    const d = figureById.get(figureId);
    if (!d) throw new GameError('NOT_FOUND', '找不到這位人物', 404);
    if (!figureActive(d, this.g.date())) throw new GameError('FIGURE_GONE', `${d.name}現在不在場上`);
    if (this.bonds.tierOf(characterId, figureId) < cfg.assist.tier) throw new GameError('BOND_TOO_LOW', `要和${d.name}是${BOND_TIER_NAMES[cfg.assist.tier]}才能請他助陣`);
    const now = this.g.now();
    const days = this.sworn?.(characterId, figureId) ? cfg.relations.sworn.assistCooldownDays : cfg.assist.cooldownDays;
    const until = now + Math.round(days * 24 * this.hourMs());
    // 條件寫入:還在冷卻就寫不進去
    const r = this.g.db
      .prepare('INSERT INTO assist_cooldowns (character_id, figure_id, until) VALUES (?, ?, ?) ON CONFLICT(character_id, figure_id) DO UPDATE SET until = excluded.until WHERE assist_cooldowns.until <= ?')
      .run(characterId, figureId, until, now);
    if (Number(r.changes) !== 1) throw new GameError('ASSIST_BUSY', `${d.name}剛幫過你,還沒有空`);
    const name = this.g.loadChar(characterId).name as string;
    this.g.addChronicle('assist', `${name}成為第一位請${d.name}助陣的人。`, { characterId, uniq: `assist:${d.id}` });
  }
}
