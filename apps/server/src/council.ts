import {
  ATTR_NAMES,
  COUNCIL_GRADE_NAMES,
  councilFavorMult,
  councilGrade,
  councilOutcome,
  councilTarget,
  createRng,
  seedOf,
  type Attr,
  type CouncilOutcome,
  type CouncilPledgeId,
} from '@sgz/core';
import { COUNCIL_PLEDGES, COUNCIL_PLEDGE_TEXT, cities, councilMissionById, councilMissions, dungeons, type CouncilMissionDef } from '@sgz/data';
import { GameError } from './errors';
import type { GameEvent } from './events';
import type { Game } from './game';

type Row = Record<string, any>;
const cityById = new Map(cities.map((c) => [c.id, c]));

interface TermRow {
  character_id: string;
  period_key: number;
  mission_id: string;
  pledge: CouncilPledgeId;
  target: number;
  progress: number;
  status: 'active' | 'done';
  taken_at: number;
  settled_at: number | null;
  result: string | null;
  seen: number;
}

interface StoredResult extends CouncilOutcome {
  /** 實際入帳的戰功(罰的時候是負的) */
  meritApplied: number;
  /** 得到歷練的屬性(沒有就是 null) */
  attr: Attr | null;
  favorAfter: number;
  early: boolean;
}

const GOV_NAMES: Record<string, string> = { agri: '農業', commerce: '商業', tech: '技術', training: '訓練', defense: '城防' };

/** 這個事件算不算這件差事的一次。 */
export function councilCounts(m: Pick<CouncilMissionDef, 'kind' | 'target'>, e: GameEvent): boolean {
  switch (m.kind) {
    case 'gov':
      return e.type === 'GovCommand' && e.command === m.target;
    case 'win':
      return e.type === 'BattleWon' && e.source === 'expedition';
    case 'boss':
      return e.type === 'MonsterDefeated' && e.boss;
    case 'dungeon':
      return e.type === 'DungeonCompleted';
    case 'arena':
      return e.type === 'ArenaWon';
    case 'spar':
      return e.type === 'SparDone';
    case 'intrigue':
      return e.type === 'IntrigueDone';
    case 'war':
      return e.type === 'WarFought';
    case 'loot':
      return e.type === 'ItemObtained';
  }
}

/**
 * 評定:每隔幾個遊戲日開一次。主公(沒仕官就是所在城的太守)拿出幾件差事,你挑一件、選一種領命方式;
 * 期末(或提早覆命)依完成比例考核,給戰功、名望、金幣、器重,甲等還有一點屬性歷練。
 * 沒有排程器:期末的考核在你下一次查看或做任何評定動作時補算。進度只訂閱事件。
 */
export class CouncilService {
  /** 志向的本行加成(由 app 接上;沒接就是沒有加成) */
  ambitionBonus: ((characterId: string, kind: CouncilMissionDef['kind']) => number) | null = null;

  private bonusOf(characterId: string, def: CouncilMissionDef | undefined): number {
    if (!def) return 1;
    return (def.weight ?? 1) * (this.ambitionBonus ? this.ambitionBonus(characterId, def.kind) : 1);
  }

  constructor(private readonly g: Game) {
    g.events.on((e) => this.onEvent(e));
  }

  // ------------------------------------------------------------ 期別

  private dayMs(): number {
    return 86_400_000 / Math.max(0.0001, this.g.cfg.gameSpeed);
  }

  /** 現在是第幾期,這一期什麼時候結束。 */
  period(now: number = this.g.now()): { key: number; endsAt: number } {
    const days = Math.max(1, this.g.cfg.council.periodDays);
    const key = Math.floor(this.g.dayKey(now) / days);
    return { key, endsAt: this.g.worldEpoch() + (key + 1) * days * this.dayMs() };
  }

  // ------------------------------------------------------------ 進度(只訂閱事件)

  private onEvent(e: GameEvent): void {
    if (!('characterId' in e)) return;
    const { key } = this.period();
    const row = this.g.db
      .prepare("SELECT mission_id FROM council_terms WHERE character_id = ? AND period_key = ? AND status = 'active'")
      .get(e.characterId, key) as { mission_id: string } | undefined;
    if (!row) return;
    const m = councilMissionById.get(row.mission_id);
    if (!m || !councilCounts(m, e)) return;
    this.g.db.prepare("UPDATE council_terms SET progress = progress + 1 WHERE character_id = ? AND period_key = ? AND status = 'active'").run(e.characterId, key);
  }

  // ------------------------------------------------------------ 主公與器重

  private factionOf(characterId: string): string | null {
    return (this.g.db.prepare('SELECT faction_id FROM faction_members WHERE character_id = ?').get(characterId) as { faction_id: string } | undefined)?.faction_id ?? null;
  }

  /**
   * 器重是對「現在的主公」的。換了主公(仕官、下野、改投)時只留下一部分(帶著名聲過去)。
   * 必須在交易內呼叫(會寫入)。
   */
  private state(characterId: string): { favor: number; rerollKey: number; rerolls: number } {
    const f = this.factionOf(characterId) ?? '';
    this.g.db.prepare('INSERT OR IGNORE INTO council_state (character_id, faction_id) VALUES (?, ?)').run(characterId, f);
    const row = this.g.db.prepare('SELECT * FROM council_state WHERE character_id = ?').get(characterId) as Row;
    if (row.faction_id !== f) {
      const kept = Math.floor(row.favor * this.g.cfg.council.favor.changeKeep);
      this.g.db.prepare('UPDATE council_state SET faction_id = ?, favor = ? WHERE character_id = ?').run(f, kept, characterId);
      row.favor = kept;
    }
    return { favor: row.favor as number, rerollKey: row.reroll_key as number, rerolls: row.rerolls as number };
  }

  private lord(characterId: string): { name: string; title: string; wanderer: boolean } {
    const f = this.factionOf(characterId);
    if (f) return { name: this.g.factionLord(f), title: '主公', wanderer: false };
    const r = this.g.loadChar(characterId);
    const city = cityById.get(this.g.cityState(r, this.g.now()).cityId);
    return { name: `${city?.name ?? ''}太守`, title: '太守', wanderer: true };
  }

  // ------------------------------------------------------------ 這一期拿出哪幾件差事

  /** 依武將的處境挑差事:同一期、同一次重議的結果固定。 */
  private proposals(characterId: string, key: number, rerolls: number, favor: number): Array<{ def: CouncilMissionDef; situation: string | null }> {
    const cfg = this.g.cfg;
    const r = this.g.loadChar(characterId);
    const f = this.factionOf(characterId);
    const cityId = this.g.cityState(r, this.g.now()).cityId;
    const cityRow = this.g.db.prepare('SELECT * FROM city_state WHERE city_id = ?').get(cityId) as Row | undefined;
    const cityName = cityById.get(cityId)?.name ?? '';
    const atWar = f ? !!this.g.db.prepare("SELECT 1 FROM wars WHERE status = 'pending' AND (attacker = ? OR defender = ?) LIMIT 1").get(f, f) : false;
    const firstDungeon = Math.min(...dungeons.map((d) => d.minLevel));
    // 所在城是自己勢力的城時,最弱的那一項內政最容易被交代
    const own = !!f && cityRow?.faction_id === f;
    const stats = (['agri', 'commerce', 'tech', 'training', 'defense'] as const).map((k) => ({ k, v: Number(cityRow?.[k] ?? 100) })).sort((a, b) => a.v - b.v);
    const weakest = own ? stats[0]! : null;

    const pool: Array<{ def: CouncilMissionDef; weight: number; situation: string | null }> = [];
    for (const def of councilMissions) {
      if (r.level < def.minLevel) continue;
      if (def.faction && !f) continue;
      if (def.kind === 'dungeon' && r.level < firstDungeon) continue;
      if (def.kind === 'war' && !atWar) continue;
      let weight = 1;
      let situation: string | null = null;
      if (def.kind === 'gov') {
        weight = 0.6;
        if (weakest && weakest.k === def.target) {
          weight = 2.5;
          situation = `${cityName}的${GOV_NAMES[weakest.k]}只有 ${Math.round(weakest.v)},是五項裡最弱的。`;
        }
      }
      if (def.kind === 'war') {
        weight = 3;
        situation = '我軍正在打仗。';
      }
      pool.push({ def, weight, situation });
    }
    const want = cfg.council.proposals + (favor >= cfg.council.favor.extraAt ? 1 : 0);
    const rng = createRng(seedOf(`council|${characterId}|${key}|${rerolls}`));
    const out: Array<{ def: CouncilMissionDef; situation: string | null }> = [];
    while (out.length < want && pool.length > 0) {
      const pick = rng.weighted(pool, (x) => x.weight);
      pool.splice(pool.indexOf(pick), 1);
      // 內政類最多兩件,免得三件都是內政
      if (pick.def.kind === 'gov' && out.filter((x) => x.def.kind === 'gov').length >= 2) continue;
      out.push({ def: pick.def, situation: pick.situation });
    }
    return out;
  }

  // ------------------------------------------------------------ 考核

  /** 考核一筆差事並入帳。必須在交易內呼叫;狀態轉換是條件更新,同一筆只會結一次。 */
  private settleTerm(t: TermRow, early: boolean): StoredResult | null {
    const characterId = t.character_id;
    const now = this.g.now();
    const st = this.state(characterId);
    const r = this.g.loadChar(characterId);
    const inFaction = !!this.factionOf(characterId);
    const def = councilMissionById.get(t.mission_id);
    const o = councilOutcome({ progress: t.progress, target: t.target, pledge: t.pledge, favor: st.favor, level: r.level, inFaction, bonus: this.bonusOf(characterId, def) }, this.g.cfg);
    const upd = this.g.db
      .prepare("UPDATE council_terms SET status = 'done', settled_at = ? WHERE character_id = ? AND period_key = ? AND status = 'active'")
      .run(now, characterId, t.period_key);
    if (Number(upd.changes) !== 1) return null;

    let meritApplied = 0;
    if (o.merit > 0) meritApplied = this.g.addMerit(characterId, o.merit);
    else if (o.merit < 0 && inFaction) {
      this.g.db.prepare('UPDATE faction_members SET contribution = MAX(0, contribution - ?) WHERE character_id = ?').run(-o.merit, characterId);
      meritApplied = o.merit;
    }
    if (o.gold > 0 || o.fame > 0 || o.jade > 0) this.g.award(characterId, { gold: o.gold, fame: o.fame, jade: o.jade });
    const favorAfter = Math.max(0, Math.min(this.g.cfg.council.favor.max, st.favor + o.favor));
    this.g.db.prepare('UPDATE council_state SET favor = ? WHERE character_id = ?').run(favorAfter, characterId);

    let attr: Attr | null = null;
    if (o.growth && def) {
      const g = this.g.db
        .prepare(`UPDATE characters SET g_${def.attr} = g_${def.attr} + 1 WHERE id = ? AND g_${def.attr} < ?`)
        .run(characterId, this.g.cfg.council.growthCap);
      if (Number(g.changes) === 1) {
        attr = def.attr;
        this.g.settleVitals(characterId);
      }
    }
    if (def && t.pledge === 'vow') {
      const lord = this.lord(characterId);
      this.g.addChronicle(
        'council',
        o.vowFailed ? `${r.name}在${lord.name}面前立下軍令狀「${def.title}」,卻沒有做到,受了責罰。` : `${r.name}在${lord.name}面前立下軍令狀「${def.title}」,如期覆命,考核${COUNCIL_GRADE_NAMES[o.grade]}等。`,
        { characterId, uniq: `council:${characterId}:${t.period_key}` },
      );
    }
    const res: StoredResult = { ...o, meritApplied, attr, favorAfter, early };
    this.g.db.prepare('UPDATE council_terms SET result = ? WHERE character_id = ? AND period_key = ?').run(JSON.stringify(res), characterId, t.period_key);
    return res;
  }

  /** 把已經過期、還沒考核的差事補算掉。必須在交易內呼叫。 */
  private settleDue(characterId: string): void {
    const { key } = this.period();
    const due = this.g.db
      .prepare("SELECT * FROM council_terms WHERE character_id = ? AND status = 'active' AND period_key < ? ORDER BY period_key")
      .all(characterId, key) as unknown as TermRow[];
    for (const t of due) this.settleTerm(t, false);
  }

  // ------------------------------------------------------------ 檢視

  private missionView(characterId: string, def: CouncilMissionDef, situation: string | null, favor: number, level: number, inFaction: boolean, cityName: string) {
    const cfg = this.g.cfg;
    const bonus = this.bonusOf(characterId, def);
    const own = this.ambitionBonus ? this.ambitionBonus(characterId, def.kind) : 1;
    return {
      id: def.id,
      title: def.title,
      brief: def.brief.replaceAll('{city}', cityName),
      situation,
      unit: def.unit,
      link: def.link,
      attr: def.attr,
      attrName: ATTR_NAMES[def.attr],
      /** 是不是志向的本行(賞賜多幾 %;0 = 不是或還沒立名) */
      ambitionBonus: Math.round((own - 1) * 100),
      pledges: COUNCIL_PLEDGES.map((p) => {
        const target = councilTarget(def.amount, p, cfg);
        const best = councilOutcome({ progress: target, target, pledge: p, favor, level, inFaction, bonus }, cfg);
        return { id: p, name: COUNCIL_PLEDGE_TEXT[p].name, description: COUNCIL_PLEDGE_TEXT[p].description, target, merit: best.merit, fame: best.fame, gold: best.gold, jade: best.jade, favor: best.favor, growth: best.growth };
      }),
    };
  }

  private termView(t: TermRow) {
    const cfg = this.g.cfg;
    const def = councilMissionById.get(t.mission_id);
    const g = councilGrade(t.progress, t.target, cfg);
    return {
      periodKey: t.period_key,
      missionId: t.mission_id,
      title: def?.title ?? t.mission_id,
      unit: def?.unit ?? '',
      link: def?.link ?? 'overview',
      attrName: def ? ATTR_NAMES[def.attr] : '',
      pledge: t.pledge,
      pledgeName: COUNCIL_PLEDGE_TEXT[t.pledge].name,
      target: t.target,
      progress: t.progress,
      overAt: Math.ceil(t.target * cfg.council.over.at),
      greatAt: Math.ceil(t.target * cfg.council.great.at),
      overNow: g.over,
      greatNow: g.great,
      status: t.status,
      /** 現在覆命會拿到的等第 */
      gradeNow: g.grade,
      gradeNowName: COUNCIL_GRADE_NAMES[g.grade],
      canReport: t.status === 'active' && t.progress >= t.target,
      result: t.result ? this.resultView(JSON.parse(t.result) as StoredResult) : null,
    };
  }

  private resultView(res: StoredResult) {
    return {
      grade: res.grade,
      gradeName: COUNCIL_GRADE_NAMES[res.grade],
      over: res.over,
      great: !!res.great,
      vowFailed: res.vowFailed,
      merit: res.meritApplied,
      fame: res.fame,
      gold: res.gold,
      jade: res.jade ?? 0,
      favor: res.favor,
      favorAfter: res.favorAfter,
      attrName: res.attr ? ATTR_NAMES[res.attr] : null,
      early: res.early,
    };
  }

  view(characterId: string) {
    // 先把過期的差事考核掉(寫入),再組畫面
    this.g.run(characterId, undefined, () => {
      this.settleDue(characterId);
      this.state(characterId);
      return null;
    });
    const cfg = this.g.cfg;
    const C = cfg.council;
    const now = this.g.now();
    const p = this.period(now);
    const r = this.g.loadChar(characterId);
    const st = this.g.db.prepare('SELECT * FROM council_state WHERE character_id = ?').get(characterId) as Row;
    const favor = st.favor as number;
    const inFaction = !!this.factionOf(characterId);
    const lord = this.lord(characterId);
    const cityName = cityById.get(this.g.cityState(r, now).cityId)?.name ?? '';
    const cur = this.g.db.prepare('SELECT * FROM council_terms WHERE character_id = ? AND period_key = ?').get(characterId, p.key) as unknown as TermRow | undefined;
    const rerolls = st.reroll_key === p.key ? (st.rerolls as number) : 0;
    const last = this.g.db
      .prepare("SELECT * FROM council_terms WHERE character_id = ? AND status = 'done' ORDER BY period_key DESC LIMIT 6")
      .all(characterId) as unknown as TermRow[];
    const unseen = last.find((t) => t.seen === 0 && t.period_key !== p.key) ?? null;
    const growth = this.g.growthOf(r);
    return {
      serverTime: now,
      period: { key: p.key, endsAt: p.endsAt, days: C.periodDays },
      lord,
      favor: {
        value: favor,
        max: C.favor.max,
        rewardBonus: Math.round((councilFavorMult(favor, cfg) - 1) * 100),
        rerollAt: C.favor.rerollAt,
        extraAt: C.favor.extraAt,
        canReroll: !cur && favor >= C.favor.rerollAt && rerolls < 1,
      },
      term: cur ? this.termView(cur) : null,
      proposals: cur ? [] : this.proposals(characterId, p.key, rerolls, favor).map((x) => this.missionView(characterId, x.def, x.situation, favor, r.level, inFaction, cityName)),
      /** 上一期的考核結果還沒看過 */
      unseen: unseen ? this.termView(unseen) : null,
      history: last.map((t) => this.termView(t)),
      growth: { cap: C.growthCap, attrs: (Object.keys(growth) as Attr[]).map((a) => ({ attr: a, name: ATTR_NAMES[a], points: growth[a] })) },
      rules: {
        grades: [
          { name: '甲', min: Math.round(C.grades.a.min * 100), mult: C.grades.a.mult },
          { name: '乙', min: Math.round(C.grades.b.min * 100), mult: C.grades.b.mult },
          { name: '丙', min: Math.round(C.grades.c.min * 100), mult: C.grades.c.mult },
        ],
        overAt: Math.round(C.over.at * 100),
        overMult: C.over.mult,
        greatAt: Math.round(C.great.at * 100),
        greatMult: C.great.mult,
        vowFail: C.vowFail,
        wanderer: !inFaction,
      },
    };
  }

  // ------------------------------------------------------------ 動作

  take(characterId: string, missionId: string, pledgeRaw: string, key?: string) {
    if (!(COUNCIL_PLEDGES as readonly string[]).includes(pledgeRaw)) throw new GameError('BAD_PLEDGE', '沒有這種領命方式');
    const pledge = pledgeRaw as CouncilPledgeId;
    this.g.run(characterId, key, () => {
      this.settleDue(characterId);
      const st = this.state(characterId);
      const p = this.period();
      const rerolls = st.rerollKey === p.key ? st.rerolls : 0;
      const offered = this.proposals(characterId, p.key, rerolls, st.favor);
      const pick = offered.find((x) => x.def.id === missionId);
      if (!pick) throw new GameError('NOT_OFFERED', '這一期沒有這件差事');
      const target = councilTarget(pick.def.amount, pledge, this.g.cfg);
      const ins = this.g.db
        .prepare("INSERT OR IGNORE INTO council_terms (character_id, period_key, mission_id, pledge, target, progress, status, taken_at) VALUES (?, ?, ?, ?, ?, 0, 'active', ?)")
        .run(characterId, p.key, missionId, pledge, target, this.g.now());
      if (Number(ins.changes) !== 1) throw new GameError('ALREADY_TAKEN', '這一期你已經領過差事了');
      return { ok: true };
    });
    return { council: this.view(characterId), character: this.g.getOverview(characterId) };
  }

  /** 提早覆命:做滿了就可以回去交差,當場考核。 */
  report(characterId: string, key?: string) {
    this.g.run(characterId, key, () => {
      this.settleDue(characterId);
      const p = this.period();
      const t = this.g.db.prepare("SELECT * FROM council_terms WHERE character_id = ? AND period_key = ? AND status = 'active'").get(characterId, p.key) as unknown as TermRow | undefined;
      if (!t) throw new GameError('NO_TERM', '你現在沒有進行中的差事');
      if (t.progress < t.target) throw new GameError('NOT_DONE', '還沒做滿,不能覆命(期末會自動考核)');
      if (!this.settleTerm(t, true)) throw new GameError('CONFLICT', '資料已變動,請重試', 409);
      this.g.db.prepare('UPDATE council_terms SET seen = 1 WHERE character_id = ? AND period_key = ?').run(characterId, p.key);
      return { ok: true };
    });
    return { council: this.view(characterId), character: this.g.getOverview(characterId) };
  }

  /** 重議:器重夠的人,每一期可以請主公換一批差事(一次)。 */
  reroll(characterId: string, key?: string) {
    this.g.run(characterId, key, () => {
      this.settleDue(characterId);
      const st = this.state(characterId);
      const p = this.period();
      if (st.favor < this.g.cfg.council.favor.rerollAt) throw new GameError('LOW_FAVOR', `器重要到 ${this.g.cfg.council.favor.rerollAt} 才能請主公重議`);
      if (this.g.db.prepare('SELECT 1 FROM council_terms WHERE character_id = ? AND period_key = ?').get(characterId, p.key)) throw new GameError('ALREADY_TAKEN', '已經領命了,不能重議');
      const upd = this.g.db
        .prepare('UPDATE council_state SET reroll_key = ?, rerolls = 1 WHERE character_id = ? AND NOT (reroll_key = ? AND rerolls >= 1)')
        .run(p.key, characterId, p.key);
      if (Number(upd.changes) !== 1) throw new GameError('NO_REROLL', '這一期已經重議過了');
      return { ok: true };
    });
    return { council: this.view(characterId) };
  }

  /** 看過上一期的考核結果了。 */
  ack(characterId: string) {
    this.g.db.prepare("UPDATE council_terms SET seen = 1 WHERE character_id = ? AND status = 'done'").run(characterId);
    return { council: this.view(characterId) };
  }

  /** 給總覽的提示用:現在評定這邊最該做的一件事。 */
  hint(characterId: string): { text: string } | null {
    const v = this.view(characterId);
    if (v.unseen?.result) return { text: `上一期的差事「${v.unseen.title}」考核出來了:${v.unseen.result.gradeName}等。` };
    if (!v.term) return { text: `${v.lord.name}開了評定,有 ${v.proposals.length} 件差事等你挑一件領命。` };
    if (v.term.canReport) return { text: `差事「${v.term.title}」已經做滿,可以回去覆命(或繼續做到超額、大功)。` };
    if (v.term.status === 'active') return { text: `這一期的差事「${v.term.title}」:${v.term.progress} / ${v.term.target}。` };
    return null;
  }
}
