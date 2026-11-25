import { BOND_TIER_NAMES, GRADE_NAMES, ROLE_NAMES, bondFameGate, bondGain, bondNextAt, bondTier, type Grade } from '@sgz/core';
import { CAMP_COLORS, CAMP_NAMES, cities, figureActive, figureById, figureCamp, figureCity, figures, type Camp, type FigureDef } from '@sgz/data';
import type { Game } from './game';
import type { HistoryService } from './history';

type Row = Record<string, any>;
const cityName = (id: string): string => cities.find((c) => c.id === id)?.name ?? id;

/** 歷史陣營對應到玩家可以仕官的勢力(群雄沒有對應)。 */
const CAMP_FACTION: Partial<Record<Camp, string>> = { wei: 'yu', shu: 'yi', wu: 'jiang' };

export interface BondState {
  points: number;
  tier: number;
  tierName: string;
  nextAt: number | null;
  /** 名望門檻沒過時:需要多少、現在多少;過了就是 null */
  gate: { need: number; have: number } | null;
  todayLeft: number;
  sameFaction: boolean;
}

/**
 * 交情:玩家與歷史人物的關係。
 * 來源都是玩家本來就在做的事:切磋、他發的劇情任務、在他所在的城做行程、見聞。
 * 每位人物每 24 遊戲小時有上限(劇情任務不受限);品級 A、S 的人物要有名望才開始累積。
 */
export class BondService {
  constructor(
    private readonly g: Game,
    private readonly hist: HistoryService,
  ) {
    g.events.on((e) => {
      if (e.type === 'SparDone' && e.targetId.startsWith('fig:')) {
        this.add(e.characterId, e.targetId.slice(4), e.won ? g.cfg.bonds.sparWin : g.cfg.bonds.spar);
      } else if (e.type === 'StoryClaimed') {
        this.add(e.characterId, e.giver, g.cfg.bonds.story, false);
      }
    });
  }

  private row(characterId: string, figureId: string): Row | undefined {
    return this.g.db.prepare('SELECT * FROM bonds WHERE character_id = ? AND figure_id = ?').get(characterId, figureId) as Row | undefined;
  }

  private sameFaction(characterId: string, d: FigureDef): boolean {
    const m = this.g.db.prepare('SELECT faction_id FROM faction_members WHERE character_id = ?').get(characterId) as Row | undefined;
    return !!m && CAMP_FACTION[figureCamp(d, this.g.date().year)] === m.faction_id;
  }

  private gateOf(characterId: string, d: FigureDef): { need: number; have: number } | null {
    const need = bondFameGate(d.grade, this.g.cfg);
    if (need <= 0) return null;
    const have = this.g.loadChar(characterId).fame as number;
    return have >= need ? null : { need, have };
  }

  /** 我和這位人物的交情現況。 */
  state(characterId: string, d: FigureDef): BondState {
    const cfg = this.g.cfg;
    const r = this.row(characterId, d.id);
    const points = (r?.points as number | undefined) ?? 0;
    const today = r && r.day_key === this.g.dayKey() ? (r.day_gain as number) : 0;
    const tier = bondTier(points, cfg);
    return {
      points: Math.round(points * 10) / 10,
      tier,
      tierName: BOND_TIER_NAMES[tier]!,
      nextAt: bondNextAt(points, cfg),
      gate: this.gateOf(characterId, d),
      todayLeft: Math.max(0, Math.round((cfg.bonds.dailyCap - today) * 10) / 10),
      sameFaction: this.sameFaction(characterId, d),
    };
  }

  tierOf(characterId: string, figureId: string): number {
    return bondTier((this.row(characterId, figureId)?.points as number | undefined) ?? 0, this.g.cfg);
  }

  /**
   * 增加交情。回傳實際增加的量(名望門檻沒過、已達每日上限或滿了就是 0)。
   * 就算是 0 也會留下一筆「見過」的紀錄,名將錄才列得出來。必須在交易內呼叫。
   */
  add(characterId: string, figureId: string, base: number, capped = true): number {
    const d = figureById.get(figureId);
    if (!d || this.g.isNpc(characterId)) return 0;
    const cfg = this.g.cfg;
    const now = this.g.now();
    const day = this.g.dayKey(now);
    this.g.db.prepare('INSERT OR IGNORE INTO bonds (character_id, figure_id, points, day_key, day_gain, met_at) VALUES (?, ?, 0, ?, 0, ?)').run(characterId, figureId, day, now);
    if (this.gateOf(characterId, d)) return 0;
    const r = this.row(characterId, figureId)!;
    const today = r.day_key === day ? (r.day_gain as number) : 0;
    const gain = bondGain(base, { sameFaction: this.sameFaction(characterId, d), todayGain: today, points: r.points as number, capped }, cfg);
    if (gain <= 0) return 0;
    const before = bondTier(r.points as number, cfg);
    const points = Math.min(cfg.bonds.max, (r.points as number) + gain);
    this.g.db
      .prepare('UPDATE bonds SET points = ?, day_key = ?, day_gain = ? WHERE character_id = ? AND figure_id = ?')
      .run(points, day, capped ? today + gain : today, characterId, figureId);
    const after = bondTier(points, cfg);
    if (after > before && after >= cfg.bonds.chronicleTier) {
      const name = this.g.loadChar(characterId).name as string;
      this.g.addChronicle('bond', `${name}成為第一位與${d.name}結為${BOND_TIER_NAMES[after]}的人。`, { characterId, uniq: `bond:${d.id}:${after}` });
    }
    return gain;
  }

  /** 減少交情(失信、怠慢)。不會低於 0;回傳實際減少的量。必須在交易內呼叫。 */
  lose(characterId: string, figureId: string, amount: number): number {
    const r = this.row(characterId, figureId);
    if (!r || amount <= 0) return 0;
    const points = Math.max(0, Math.round(((r.points as number) - amount) * 10) / 10);
    this.g.db.prepare('UPDATE bonds SET points = ? WHERE character_id = ? AND figure_id = ?').run(points, characterId, figureId);
    return Math.round(((r.points as number) - points) * 10) / 10;
  }

  /** 這座城裡,我已相識、且交情最高的那位人物(請教與同城行程用)。 */
  private mentorAt(characterId: string, cityId: string): FigureDef | null {
    let best: FigureDef | null = null;
    let bestPts = -1;
    for (const d of this.hist.figuresAt(cityId)) {
      const pts = (this.row(characterId, d.id)?.points as number | undefined) ?? 0;
      if (bondTier(pts, this.g.cfg) >= 1 && pts > bestPts) {
        best = d;
        bestPts = pts;
      }
    }
    return best;
  }

  /** 請教:這座城有我已相識的人物時,閉關練武的經驗加成(沒有就是 0)。 */
  consultBonus(characterId: string, cityId: string): { bonus: number; name: string } | null {
    const d = this.mentorAt(characterId, cityId);
    return d ? { bonus: this.g.cfg.bonds.consultExpBonus, name: d.name } : null;
  }

  /** 請教:和已相識的人物切磋,經驗加成。 */
  sparBonus(characterId: string, figureId: string): number {
    return this.tierOf(characterId, figureId) >= 1 ? this.g.cfg.bonds.consultExpBonus : 0;
  }

  /** 在某座城領取行程獎勵:和同城交情最高的那位(已相識)增加交情。 */
  onActivity(characterId: string, cityId: string, hours: number): { name: string; gained: number } | null {
    const d = this.mentorAt(characterId, cityId);
    if (!d) return null;
    const gained = this.add(characterId, d.id, this.g.cfg.bonds.activityPerHour * hours);
    return gained > 0 ? { name: d.name, gained } : null;
  }

  private entry(characterId: string, d: FigureDef, hereCity: string | null) {
    const n = this.g.date();
    const active = figureActive(d, n);
    const camp = figureCamp(d, n.year);
    const city = active ? figureCity(d, n.year) : null;
    return {
      id: d.id,
      name: d.name,
      courtesy: d.courtesy,
      grade: d.grade,
      gradeName: GRADE_NAMES[d.grade as Grade],
      roleName: ROLE_NAMES[d.role],
      level: d.level,
      status: active ? ('active' as const) : ('gone' as const),
      campName: CAMP_NAMES[camp],
      campColor: CAMP_COLORS[camp],
      cityName: city ? cityName(city) : null,
      here: !!city && city === hereCity,
      ...this.state(characterId, d),
    };
  }

  /** 名將錄:我見過的人物(有交情紀錄的),加上此刻和我同城的人物。還沒登場的人不會出現。 */
  list(characterId: string) {
    const cfg = this.g.cfg;
    const r = this.g.loadChar(characterId);
    const cs = this.g.cityState(r, this.g.now());
    const hereCity = cs.traveling ? null : cs.cityId;
    const met = new Set((this.g.db.prepare('SELECT figure_id FROM bonds WHERE character_id = ?').all(characterId) as Row[]).map((x) => x.figure_id as string));
    const here = new Set(hereCity ? this.hist.figuresAt(hereCity).map((d) => d.id) : []);
    const list = figures
      .filter((d) => met.has(d.id) || here.has(d.id))
      .map((d) => ({ ...this.entry(characterId, d, hereCity), met: met.has(d.id) }))
      .sort((a, b) => b.points - a.points || Number(b.here) - Number(a.here) || b.level - a.level);
    return {
      serverTime: this.g.now(),
      fame: r.fame as number,
      figures: list,
      rules: {
        tiers: cfg.bonds.tiers.map((need, i) => ({ need, name: BOND_TIER_NAMES[i + 1]! })),
        dailyCap: cfg.bonds.dailyCap,
        spar: cfg.bonds.spar,
        sparWin: cfg.bonds.sparWin,
        story: cfg.bonds.story,
        activityPerHour: cfg.bonds.activityPerHour,
        encounter: cfg.bonds.encounter,
        sameFactionMult: cfg.bonds.sameFactionMult,
        consultPct: Math.round(cfg.bonds.consultExpBonus * 100),
        fameGate: cfg.bonds.fameGate,
      },
    };
  }
}
