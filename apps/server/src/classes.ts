import {
  applyTraits,
  defaultTactics,
  maxSpFor,
  respecCost,
  skillPointsAt,
  type Mercenary,
  type PartyUnit,
  type Role,
  type Tactic,
} from '@sgz/core';
import { classAccess, classById, classes, mercSkillOrder, skillById, skillTree, skills, traitById } from '@sgz/data';
import { GameError } from './errors';
import type { Game } from './game';
import type { MercenaryService } from './mercenaries';

type Row = Record<string, any>;

/** 兵法:職業、技能樹、戰術。玩家與部將的技能都在這裡決定,再交給隊伍戰鬥引擎。 */
export class ClassService {
  /** 招牌特技(由 app 接上;沒接就沒有特技) */
  traits: { apply(characterId: string, unit: PartyUnit): PartyUnit } | null = null;
  /** 師門(由 app 接上;沒接就沒有同門連鎖) */

  constructor(
    private readonly g: Game,
    private readonly mercs: MercenaryService,
  ) {}

  // ------------------------------------------------------------ 讀取

  classOf(characterId: string): string | null {
    const r = this.g.db.prepare('SELECT class_id FROM characters WHERE id = ?').get(characterId) as Row | undefined;
    return r?.class_id ?? null;
  }

  learnedOf(characterId: string): string[] {
    return (this.g.db.prepare('SELECT skill_id FROM learned_skills WHERE character_id = ? ORDER BY rowid').all(characterId) as Row[]).map((x) => x.skill_id as string);
  }

  /** 目前職業能用的已學技能(換職後,別條路線的技能會暫時失效)。 */
  usableSkills(characterId: string): string[] {
    const c = this.classOf(characterId);
    if (!c) return [];
    const access = new Set(classAccess(c));
    return this.learnedOf(characterId).filter((id) => access.has(skillTree[id]?.from ?? ''));
  }

  private spentPoints(learned: string[]): number {
    return learned.reduce((s, id) => s + (skillTree[id]?.cost ?? 0), 0);
  }

  /** 玩家的戰術:由系統依目前用得了的技能自動排出來,玩家不用設定。 */
  playerTactics(characterId: string): Tactic[] {
    return defaultTactics(this.usableSkills(characterId), skillById);
  }

  mercSkills(m: Mercenary): string[] {
    const n = Math.floor(m.level / this.g.cfg.skills.mercUnlockEvery);
    return mercSkillOrder[m.role].slice(0, n);
  }

  mercTactics(m: Mercenary): Tactic[] {
    return defaultTactics(this.mercSkills(m), skillById);
  }

  // ------------------------------------------------------------ 交給戰鬥引擎

  /** 玩家的戰鬥單位:套上職業定位、被動、氣力、技能與戰術。沒有職業就維持原樣。 */
  playerUnit(characterId: string, base: PartyUnit): PartyUnit {
    const unit = this.classUnit(characterId, base);
    return this.traits ? this.traits.apply(characterId, unit) : unit;
  }

  private classUnit(characterId: string, base: PartyUnit): PartyUnit {
    const cid = this.classOf(characterId);
    if (!cid) return base;
    const c = classById.get(cid)!;
    const tactics = this.playerTactics(characterId);
    return this.decorate(base, c.passive, c.role, maxSpFor(base.level, base.attrs.int, c.coe, this.g.cfg), this.usableSkills(characterId), tactics);
  }

  /** 部將的戰鬥單位。ownerId 是帶他的玩家:有給才會套上師承的特技與師門(NPC 替身不給)。 */
  mercUnit(m: Mercenary, base: PartyUnit, ownerId?: string): PartyUnit {
    const skillsNow = this.mercSkills(m);
    const tactics = this.mercTactics(m);
    let unit = this.decorate(base, {}, base.role, maxSpFor(base.level, base.attrs.int, this.g.cfg.skills.roleCoe[m.role], this.g.cfg), skillsNow, tactics);
    if (!ownerId) return unit;
    const t = m.traitId ? traitById.get(m.traitId) : undefined;
    if (t) unit = { ...applyTraits(unit, t.fx), traitNames: [t.name] };
    return unit;
  }

  private decorate(base: PartyUnit, passive: { dmg?: number; armor?: number; taken?: number }, role: Role, maxSp: number, skillIds: string[], tactics: Tactic[]): PartyUnit {
    const dm = 1 + (passive.dmg ?? 0);
    return {
      ...base,
      role,
      minDamage: Math.max(1, Math.round(base.minDamage * dm)),
      maxDamage: Math.max(1, Math.round(base.maxDamage * dm)),
      armor: Math.round(base.armor * (1 + (passive.armor ?? 0))),
      maxSp,
      skills: skillIds,
      tactics,
      ...(passive.taken ? { fx: { taken: passive.taken } } : {}),
    };
  }

  // ------------------------------------------------------------ 檢視

  view(characterId: string) {
    const r = this.g.loadChar(characterId);
    const cfg = this.g.cfg;
    const cid = this.classOf(characterId);
    const cur = cid ? classById.get(cid)! : null;
    const learned = this.learnedOf(characterId);
    const total = skillPointsAt(r.level, cfg);
    const spent = this.spentPoints(learned);
    const access = cur ? new Set(classAccess(cur.id)) : new Set<string>();
    const live = this.g.liveState(r, this.g.equippedOf(this.g.loadItems(characterId)), this.g.now());
    const usable = this.usableSkills(characterId);
    const roster = this.mercs.loadMercs(characterId);
    return {
      level: r.level,
      class: cur ? { id: cur.id, name: cur.name, desc: cur.desc, tier: cur.tier, coe: cur.coe, role: cur.role } : null,
      maxSp: cur ? maxSpFor(r.level, live.attrs.int.effective, cur.coe, cfg) : 0,
      classes: classes.map((c) => {
        let block: string | null = null;
        if (r.level < c.minLevel) block = `需要等級 ${c.minLevel}`;
        else if (c.tier === 0 && cur) block = '已經選了本職';
        else if (c.tier === 1 && cur?.id !== c.parent) block = cur ? `要先是${classById.get(c.parent!)!.name}` : `要先選${classById.get(c.parent!)!.name}`;
        return { id: c.id, name: c.name, family: c.family, tier: c.tier, parent: c.parent ?? null, minLevel: c.minLevel, desc: c.desc, coe: c.coe, role: c.role, passive: c.passive, canChoose: block === null && c.id !== cur?.id, block };
      }),
      points: { total, spent, left: Math.max(0, total - spent) },
      respecCost: respecCost(r.level, cfg),
      skills: skills
        .filter((s) => access.has(skillTree[s.id]!.from) || learned.includes(s.id))
        .map((s) => {
          const node = skillTree[s.id]!;
          const has = learned.includes(s.id);
          const missing = node.need.filter((n) => !learned.includes(n));
          const fromOk = access.has(node.from);
          const left = Math.max(0, total - spent);
          let block: string | null = null;
          if (has) block = '已學會';
          else if (!fromOk) block = '這條路線屬於別的職業';
          else if (missing.length) block = `需要先學「${missing.map((m) => skillById.get(m)!.name).join('、')}」`;
          else if (left < node.cost) block = `技能點不足(需要 ${node.cost})`;
          return { id: s.id, name: s.name, desc: s.desc, sp: s.sp, cd: s.cd ?? 0, school: s.school, cost: node.cost, need: node.need, from: node.from, learned: has, active: usable.includes(s.id), canLearn: block === null, block };
        }),
      mercs: roster.map((m) => {
        const have = this.mercSkills(m);
        return { id: m.id, name: m.name, role: m.role, level: m.level, skills: have, nextUnlock: mercSkillOrder[m.role][have.length] ?? null, nextLevel: (have.length + 1) * cfg.skills.mercUnlockEvery };
      }),
      catalog: skills.map((s) => ({ id: s.id, name: s.name, sp: s.sp, cd: s.cd ?? 0, desc: s.desc })),
    };
  }

  // ------------------------------------------------------------ 動作

  chooseClass(characterId: string, classId: string, key?: string) {
    const c = classById.get(classId);
    if (!c) throw new GameError('NOT_FOUND', '找不到這個職業', 404);
    this.g.run(characterId, key, () => {
      const r = this.g.loadChar(characterId);
      if (r.level < c.minLevel) throw new GameError('LEVEL_TOO_LOW', `需要等級 ${c.minLevel}`);
      const cur = this.classOf(characterId);
      if (c.tier === 0 && cur) throw new GameError('HAS_CLASS', '你已經選了本職');
      if (c.tier === 1 && cur !== c.parent) throw new GameError('WRONG_PARENT', `要先是${classById.get(c.parent!)!.name}才能轉職`);
      const upd = this.g.db.prepare('UPDATE characters SET class_id = ? WHERE id = ? AND (class_id IS ? )').run(classId, characterId, cur);
      if (Number(upd.changes) !== 1) throw new GameError('CONFLICT', '資料已變動,請重試', 409);
      this.g.events.emit({ type: 'ClassChosen', characterId, tier: c.tier });
      return { ok: true };
    });
    return { skills: this.view(characterId), character: this.g.getOverview(characterId) };
  }

  learn(characterId: string, skillId: string, key?: string) {
    const sk = skillById.get(skillId);
    const node = skillTree[skillId];
    if (!sk || !node) throw new GameError('NOT_FOUND', '找不到這個技能', 404);
    this.g.run(characterId, key, () => {
      const r = this.g.loadChar(characterId);
      const cid = this.classOf(characterId);
      if (!cid) throw new GameError('NO_CLASS', '要先選擇職業');
      if (!classAccess(cid).includes(node.from)) throw new GameError('WRONG_CLASS', '這條路線屬於別的職業');
      const learned = this.learnedOf(characterId);
      if (learned.includes(skillId)) throw new GameError('ALREADY', '已經學過了');
      const missing = node.need.filter((n) => !learned.includes(n));
      if (missing.length) throw new GameError('NEED_PREREQ', `要先學「${missing.map((m) => skillById.get(m)!.name).join('、')}」`);
      const left = skillPointsAt(r.level, this.g.cfg) - this.spentPoints(learned);
      if (left < node.cost) throw new GameError('NO_POINTS', `技能點不足(需要 ${node.cost},剩 ${Math.max(0, left)})`);
      this.g.db.prepare('INSERT INTO learned_skills (character_id, skill_id) VALUES (?, ?)').run(characterId, skillId);
      this.g.events.emit({ type: 'SkillLearned', characterId });
      return { ok: true };
    });
    return { skills: this.view(characterId), character: this.g.getOverview(characterId) };
  }

  /** 洗點:花金幣,忘掉所有技能,重新分配。 */
  respec(characterId: string, key?: string) {
    this.g.run(characterId, key, () => {
      const r = this.g.loadChar(characterId);
      if (this.learnedOf(characterId).length === 0) throw new GameError('NOTHING', '你還沒有學任何技能');
      const cost = respecCost(r.level, this.g.cfg);
      const pay = this.g.db.prepare('UPDATE characters SET gold = gold - ? WHERE id = ? AND gold >= ?').run(cost, characterId, cost);
      if (Number(pay.changes) !== 1) throw new GameError('NOT_ENOUGH_GOLD', `金幣不足,洗點需要 ${cost} 金幣`);
      this.g.db.prepare('DELETE FROM learned_skills WHERE character_id = ?').run(characterId);
      return { ok: true };
    });
    return { skills: this.view(characterId), character: this.g.getOverview(characterId) };
  }

}
