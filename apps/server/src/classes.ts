import {
  MAX_TACTICS,
  TACTIC_CONDS,
  TACTIC_INFO,
  applyTraits,
  defaultTactics,
  maxSpFor,
  normalizeTactic,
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
  schools: { playerSchools(characterId: string): PartyUnit['schools']; mercSchools(ownerId: string, m: Mercenary): PartyUnit['schools'] } | null = null;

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

  private savedTactics(kind: 'char' | 'merc', ownerId: string): Tactic[] | null {
    const r = this.g.db.prepare('SELECT rules FROM tactic_sets WHERE owner_kind = ? AND owner_id = ?').get(kind, ownerId) as Row | undefined;
    if (!r) return null;
    try {
      return (JSON.parse(r.rules) as unknown[]).map((x) => normalizeTactic(x as never)).filter((x): x is Tactic => !!x);
    } catch {
      return null;
    }
  }

  /** 玩家的戰術:自訂的,或依已學技能產生的預設。已經忘記的技能會被忽略。 */
  playerTactics(characterId: string): { tactics: Tactic[]; custom: boolean } {
    const skillsNow = this.usableSkills(characterId);
    const saved = this.savedTactics('char', characterId);
    if (saved) return { tactics: saved.filter((t) => skillsNow.includes(t.skill)), custom: true };
    return { tactics: defaultTactics(skillsNow, skillById), custom: false };
  }

  mercSkills(m: Mercenary): string[] {
    const n = Math.floor(m.level / this.g.cfg.skills.mercUnlockEvery);
    return mercSkillOrder[m.role].slice(0, n);
  }

  mercTactics(m: Mercenary): { tactics: Tactic[]; custom: boolean } {
    const have = this.mercSkills(m);
    const saved = this.savedTactics('merc', m.id);
    if (saved) return { tactics: saved.filter((t) => have.includes(t.skill)), custom: true };
    return { tactics: defaultTactics(have, skillById), custom: false };
  }

  // ------------------------------------------------------------ 交給戰鬥引擎

  /** 玩家的戰鬥單位:套上職業定位、被動、氣力、技能與戰術。沒有職業就維持原樣。 */
  playerUnit(characterId: string, base: PartyUnit): PartyUnit {
    const unit = this.classUnit(characterId, base);
    const out = this.traits ? this.traits.apply(characterId, unit) : unit;
    const schools = this.schools?.playerSchools(characterId);
    return schools ? { ...out, schools } : out;
  }

  private classUnit(characterId: string, base: PartyUnit): PartyUnit {
    const cid = this.classOf(characterId);
    if (!cid) return base;
    const c = classById.get(cid)!;
    const { tactics } = this.playerTactics(characterId);
    return this.decorate(base, c.passive, c.role, maxSpFor(base.level, base.attrs.int, c.coe, this.g.cfg), this.usableSkills(characterId), tactics);
  }

  /** 部將的戰鬥單位。ownerId 是帶他的玩家:有給才會套上師承的特技與師門(NPC 替身不給)。 */
  mercUnit(m: Mercenary, base: PartyUnit, ownerId?: string): PartyUnit {
    const skillsNow = this.mercSkills(m);
    const { tactics } = this.mercTactics(m);
    let unit = this.decorate(base, {}, base.role, maxSpFor(base.level, base.attrs.int, this.g.cfg.skills.roleCoe[m.role], this.g.cfg), skillsNow, tactics);
    if (!ownerId) return unit;
    const t = m.traitId ? traitById.get(m.traitId) : undefined;
    if (t) unit = { ...applyTraits(unit, t.fx), traitNames: [t.name] };
    const schools = this.schools?.mercSchools(ownerId, m);
    return schools ? { ...unit, schools } : unit;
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
    const { tactics, custom } = this.playerTactics(characterId);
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
      tactics: { rules: tactics, custom },
      mercs: roster.map((m) => {
        const have = this.mercSkills(m);
        const t = this.mercTactics(m);
        return { id: m.id, name: m.name, role: m.role, level: m.level, skills: have, tactics: t.tactics, custom: t.custom, nextUnlock: mercSkillOrder[m.role][have.length] ?? null, nextLevel: (have.length + 1) * cfg.skills.mercUnlockEvery };
      }),
      catalog: skills.map((s) => ({ id: s.id, name: s.name, sp: s.sp, cd: s.cd ?? 0, desc: s.desc })),
      conds: TACTIC_CONDS.map((c) => ({ id: c, ...TACTIC_INFO[c] })),
      maxTactics: MAX_TACTICS,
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
      // 換職業後,舊的自訂戰術可能引用失效的技能,清掉讓它重新依預設產生
      this.g.db.prepare("DELETE FROM tactic_sets WHERE owner_kind = 'char' AND owner_id = ?").run(characterId);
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
      // 預設戰術會跟著新技能改變;自訂的不動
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
      this.g.db.prepare("DELETE FROM tactic_sets WHERE owner_kind = 'char' AND owner_id = ?").run(characterId);
      return { ok: true };
    });
    return { skills: this.view(characterId), character: this.g.getOverview(characterId) };
  }

  setTactics(characterId: string, kind: string, ownerId: string, rulesRaw: unknown, key?: string) {
    if (kind !== 'char' && kind !== 'merc') throw new GameError('BAD_KIND', '未知的對象');
    if (!Array.isArray(rulesRaw) || rulesRaw.length > MAX_TACTICS) throw new GameError('BAD_RULES', `戰術最多 ${MAX_TACTICS} 條`);
    this.g.run(characterId, key, () => {
      let allowed: string[];
      let owner: string;
      if (kind === 'char') {
        owner = characterId;
        allowed = this.usableSkills(characterId);
      } else {
        const m = this.mercs.loadMercs(characterId).find((x) => x.id === ownerId);
        if (!m) throw new GameError('NOT_FOUND', '找不到這名部將', 404);
        owner = m.id;
        allowed = this.mercSkills(m);
      }
      const rules: Tactic[] = [];
      for (const raw of rulesRaw) {
        const t = normalizeTactic((raw ?? {}) as never);
        if (!t) throw new GameError('BAD_RULES', '有一條戰術的格式不正確');
        if (!allowed.includes(t.skill)) throw new GameError('BAD_SKILL', `「${skillById.get(t.skill)?.name ?? t.skill}」還不能使用`);
        rules.push(t);
      }
      this.g.db
        .prepare('INSERT INTO tactic_sets (owner_kind, owner_id, rules) VALUES (?, ?, ?) ON CONFLICT(owner_kind, owner_id) DO UPDATE SET rules = excluded.rules')
        .run(kind, owner, JSON.stringify(rules));
      return { ok: true };
    });
    return { skills: this.view(characterId) };
  }

  /** 把自訂戰術還原成預設。 */
  resetTactics(characterId: string, kind: string, ownerId: string, key?: string) {
    if (kind !== 'char' && kind !== 'merc') throw new GameError('BAD_KIND', '未知的對象');
    this.g.run(characterId, key, () => {
      if (kind === 'merc' && !this.mercs.loadMercs(characterId).some((x) => x.id === ownerId)) throw new GameError('NOT_FOUND', '找不到這名部將', 404);
      this.g.db.prepare('DELETE FROM tactic_sets WHERE owner_kind = ? AND owner_id = ?').run(kind, kind === 'char' ? characterId : ownerId);
      return { ok: true };
    });
    return { skills: this.view(characterId) };
  }
}
