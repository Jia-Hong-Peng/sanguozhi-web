/** 模擬用的「有兵法」單位:玩家依職業貪心學技能、部將依等級學技能,都用預設戰術。 */
import { defaultTactics, maxSpFor, skillPointsAt, type PartyUnit, type Role } from '@sgz/core';
import { balance as cfg, classAccess, classById, mercSkillOrder, skillById, skillTree, skills } from '@sgz/data';

export const ARCHETYPES = ['wu_hu', 'wu_xian', 'fang_yin', 'gong_shen', 'yi_tai'];

export function learnGreedy(classId: string, level: number): string[] {
  const access = new Set(classAccess(classId));
  let points = skillPointsAt(level, cfg);
  const learned: string[] = [];
  const pool = skills.filter((sk) => access.has(skillTree[sk.id]!.from)).sort((a, b) => skillTree[a.id]!.cost - skillTree[b.id]!.cost);
  for (let changed = true; changed; ) {
    changed = false;
    for (const sk of pool) {
      const node = skillTree[sk.id]!;
      if (learned.includes(sk.id) || node.cost > points || !node.need.every((n) => learned.includes(n))) continue;
      learned.push(sk.id);
      points -= node.cost;
      changed = true;
    }
  }
  return learned;
}

/** want = 想走的職業 id;等級不夠就退回本職,本職也不夠就不給技能 */
export function skilledPlayer(base: PartyUnit, level: number, want: string): PartyUnit {
  let cls = classById.get(want)!;
  if (level < cls.minLevel) cls = classById.get(cls.parent ?? cls.id)!;
  if (level < cls.minLevel) return base;
  const learned = learnGreedy(cls.id, level);
  const dm = 1 + (cls.passive.dmg ?? 0);
  return {
    ...base,
    role: cls.role,
    minDamage: Math.round(base.minDamage * dm),
    maxDamage: Math.round(base.maxDamage * dm),
    armor: Math.round(base.armor * (1 + (cls.passive.armor ?? 0))),
    maxSp: maxSpFor(level, base.attrs.int, cls.coe, cfg),
    skills: learned,
    tactics: defaultTactics(learned, skillById),
    ...(cls.passive.taken ? { fx: { taken: cls.passive.taken } } : {}),
  };
}

export function skilledMerc(base: PartyUnit, role: Role): PartyUnit {
  const have = mercSkillOrder[role].slice(0, Math.floor(base.level / cfg.skills.mercUnlockEvery));
  return { ...base, maxSp: maxSpFor(base.level, base.attrs.int, cfg.skills.roleCoe[role], cfg), skills: have, tactics: defaultTactics(have, skillById) };
}
