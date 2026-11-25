import { randomUUID } from 'node:crypto';
import { APPROACH_KIND_NAMES, approachChance, approachWeight, bondTier, createRng, expToNext, goldPerFight, pastKind, recallPick, seedOf, type ApproachKind, type ApproachMemory } from '@sgz/core';
import { APPROACH_RECALLS, APPROACH_TASK_TEXT, approachById, approaches, cities, figureActive, figureById, figureCity, type ApproachDef, type ApproachEffect, type ApproachOption, type FigureDef } from '@sgz/data';
import type { BondService } from './bonds';
import { GameError } from './errors';
import type { GameEvent } from './events';
import type { Game } from './game';
import type { RelationService } from './relations';

type Row = Record<string, any>;
const cityName = (id: string | null | undefined): string => (id ? (cities.find((c) => c.id === id)?.name ?? id) : '');

interface Applied {
  bond: number;
  gold: number;
  exp: number;
  fame: number;
}

/**
 * 人物主動來往:來信、登門、求助。
 *
 * 沒有排程:玩家打開畫面時「順手」做兩件事——把過期的結算掉,以及每個遊戲日擲一次,看今天有沒有人來找你。
 * 會來找你的只有你認識的人(相識以上)、結義的兄弟與宿敵;交情越深越常來。
 * 每一件都要玩家選一個回應:有的當場了結,有的是答應一件事,在期限內做完才有回報,逾期算失信。
 * 答應的事靠遊戲事件累積進度(出征勝利、切磋、抵達城池、拜訪、對決),做滿就自動結算。
 */
export class ApproachService {
  constructor(
    private readonly g: Game,
    private readonly bonds: BondService,
    private readonly rel: RelationService,
    /** 關閉時不會有人主動來(測試預設關閉,要測的時候自己擲) */
    private readonly enabled = true,
  ) {
    g.events.on((e) => this.onEvent(e));
  }

  private dayMs(): number {
    return 86_400_000 / Math.max(0.0001, this.g.cfg.gameSpeed);
  }

  private cityNow(characterId: string): string | null {
    const cs = this.g.cityState(this.g.loadChar(characterId), this.g.now());
    return cs.traveling ? null : cs.cityId;
  }

  private optionOf(def: ApproachDef, optionId: string | null): ApproachOption | undefined {
    return def.options.find((o) => o.id === optionId);
  }

  /** 這一件要用到的數字:第一個帶任務的回應的數量與期限(寫進內文的 {n}、{days})。 */
  private taskOf(def: ApproachDef) {
    return def.options.find((o) => o.task)?.task ?? null;
  }

  private fill(text: string, d: FigureDef, me: string, row: { target_city?: string | null }, def: ApproachDef): string {
    const t = this.taskOf(def);
    return text
      .replaceAll('{name}', d.name)
      .replaceAll('{me}', me)
      .replaceAll('{city}', cityName(figureCity(d, this.g.date().year)))
      .replaceAll('{target}', cityName(row.target_city))
      .replaceAll('{n}', String(t?.amount ?? ''))
      .replaceAll('{days}', String(t?.days ?? ''));
  }

  // ------------------------------------------------------------ 結算

  /** 套用一組結果(交情、金幣、經驗、名望)。必須在交易內呼叫。 */
  private apply(characterId: string, figureId: string, eff: ApproachEffect | undefined): Applied {
    const out: Applied = { bond: 0, gold: 0, exp: 0, fame: 0 };
    if (!eff) return out;
    const cfg = this.g.cfg;
    const me = this.g.loadChar(characterId);
    if (eff.bond && eff.bond > 0) out.bond = this.bonds.add(characterId, figureId, eff.bond, false);
    else if (eff.bond && eff.bond < 0) out.bond = -this.bonds.lose(characterId, figureId, -eff.bond);
    if (eff.goldFights) out.gold = Math.max(1, Math.round(goldPerFight(me.level, cfg) * eff.goldFights));
    if (eff.expPct) out.exp = Math.max(1, Math.round(expToNext(me.level, cfg) * eff.expPct));
    if (eff.fame && eff.fame > 0) out.fame = eff.fame;
    if (out.gold > 0 || out.exp > 0 || out.fame > 0) this.g.award(characterId, { gold: out.gold, exp: out.exp, fame: out.fame });
    if (eff.fame && eff.fame < 0) {
      const lost = Math.min(me.fame as number, -eff.fame);
      if (lost > 0) this.g.db.prepare('UPDATE characters SET fame = fame - ? WHERE id = ?').run(lost, characterId);
      out.fame = -lost;
    }
    return out;
  }

  private summary(a: Applied): string {
    const sign = (v: number) => (v > 0 ? `+${v.toLocaleString()}` : `−${Math.abs(v).toLocaleString()}`);
    const parts = [a.bond !== 0 ? `交情 ${sign(a.bond)}` : null, a.gold !== 0 ? `金幣 ${sign(a.gold)}` : null, a.exp !== 0 ? `經驗 ${sign(a.exp)}` : null, a.fame !== 0 ? `名望 ${sign(a.fame)}` : null].filter(Boolean);
    return parts.join('、');
  }

  private end(row: Row, status: 'done' | 'failed' | 'expired' | 'answered', text: string, applied: Applied, seen: boolean, from: 'open' | 'active'): boolean {
    const sum = this.summary(applied);
    const upd = this.g.db
      .prepare('UPDATE approaches SET status = ?, ended_at = ?, result = ?, seen = ?, bond_delta = ? WHERE id = ? AND status = ?')
      .run(status, this.g.now(), sum ? `${text}(${sum})` : text, seen ? 1 : 0, applied.bond, row.id, from);
    return Number(upd.changes) === 1;
  }

  /** 把過期的結算掉:沒回應的、答應了沒做到的、人已經不在的。必須在交易內呼叫。 */
  private settle(characterId: string): void {
    const now = this.g.now();
    const date = this.g.date(now);
    const me = this.g.loadChar(characterId).name as string;
    const rows = this.g.db.prepare("SELECT * FROM approaches WHERE character_id = ? AND status IN ('open', 'active')").all(characterId) as Row[];
    for (const r of rows) {
      const def = approachById.get(r.def_id as string);
      const d = figureById.get(r.figure_id as string);
      const from = r.status as 'open' | 'active';
      if (!def || !d || !figureActive(d, date)) {
        // 人已經不在了:沒有獎懲,安靜地結束
        this.end(r, 'expired', d ? `${d.name}已經不在了,這件事不了了之。` : '這件事不了了之。', { bond: 0, gold: 0, exp: 0, fame: 0 }, true, from);
        continue;
      }
      if (from === 'open' && (r.expires_at as number) <= now) {
        // 先改狀態(條件更新)再給後果,避免重複
        if (!this.end(r, 'expired', '你沒有回應。', { bond: 0, gold: 0, exp: 0, fame: 0 }, !def.ignored, 'open')) continue;
        if (def.ignored) {
          const a = this.apply(characterId, d.id, def.ignored);
          const sum = this.summary(a);
          if (sum) this.g.db.prepare('UPDATE approaches SET result = ?, bond_delta = ? WHERE id = ?').run(`你沒有回應。(${sum})`, a.bond, r.id);
        }
      } else if (from === 'active' && r.due_at !== null && (r.due_at as number) <= now) {
        const task = this.optionOf(def, r.option_id as string)?.task;
        if (!this.end(r, 'failed', '', { bond: 0, gold: 0, exp: 0, fame: 0 }, false, 'active')) continue;
        const a = this.apply(characterId, d.id, task?.fail);
        const text = task ? this.fill(task.failText, d, me, r, def) : '期限過了。';
        const sum = this.summary(a);
        this.g.db.prepare('UPDATE approaches SET result = ?, bond_delta = ? WHERE id = ?').run(sum ? `${text}(${sum})` : text, a.bond, r.id);
      }
    }
  }

  /** 答應的事做滿了:發回報。必須在交易內呼叫。 */
  private complete(r: Row, def: ApproachDef, d: FigureDef): void {
    const task = this.optionOf(def, r.option_id as string)?.task;
    if (!task) return;
    if (!this.end(r, 'done', '', { bond: 0, gold: 0, exp: 0, fame: 0 }, false, 'active')) return;
    const characterId = r.character_id as string;
    const a = this.apply(characterId, d.id, task.reward);
    const text = this.fill(task.doneText, d, this.g.loadChar(characterId).name as string, r, def);
    const sum = this.summary(a);
    this.g.db.prepare('UPDATE approaches SET result = ?, bond_delta = ? WHERE id = ?').run(sum ? `${text}(${sum})` : text, a.bond, r.id);
  }

  private onEvent(e: GameEvent): void {
    let type: string;
    let match: (r: Row) => boolean = () => true;
    if (e.type === 'MonsterDefeated') type = 'win';
    else if (e.type === 'SparDone') type = 'spar';
    else if (e.type === 'Arrived') {
      type = 'travel';
      match = (r) => r.target_city === e.cityId;
    } else if (e.type === 'Visited') {
      type = 'visit';
      match = (r) => r.figure_id === e.figureId;
    } else if (e.type === 'RivalDuel') {
      type = 'duel';
      match = (r) => r.figure_id === e.figureId;
    } else return;
    const now = this.g.now();
    const rows = this.g.db.prepare("SELECT * FROM approaches WHERE character_id = ? AND status = 'active'").all(e.characterId) as Row[];
    for (const r of rows) {
      const def = approachById.get(r.def_id as string);
      const d = figureById.get(r.figure_id as string);
      const task = def && this.optionOf(def, r.option_id as string)?.task;
      if (!def || !d || !task || task.type !== type || !match(r)) continue;
      if (r.due_at !== null && (r.due_at as number) <= now) continue; // 已經逾期,留給 settle 處理
      const progress = Math.min(r.amount as number, (r.progress as number) + 1);
      this.g.db.prepare("UPDATE approaches SET progress = ? WHERE id = ? AND status = 'active'").run(progress, r.id);
      if (progress >= (r.amount as number)) this.complete({ ...r, progress }, def, d);
    }
  }

  // ------------------------------------------------------------ 往事

  /** 這位人物記得你們之間的哪些事(全部從既有的紀錄查出來)。 */
  memory(characterId: string, d: FigureDef): { m: ApproachMemory; memo: string | null } {
    const cfg = this.g.cfg;
    const db = this.g.db;
    const now = this.g.now();
    const days = (at: number) => Math.max(0, Math.floor((now - at) / this.dayMs()));
    const last = db
      .prepare("SELECT def_id, status, bond_delta, ended_at FROM approaches WHERE character_id = ? AND figure_id = ? AND status NOT IN ('open', 'active') AND ended_at IS NOT NULL ORDER BY ended_at DESC, rowid DESC LIMIT 1")
      .get(characterId, d.id) as Row | undefined;
    const lastDef = last ? approachById.get(last.def_id as string) : undefined;
    const rival = this.rel.rivalOf(characterId) === d.id;
    const duel = rival ? (db.prepare('SELECT won FROM battles WHERE character_id = ? AND enemy_id = ? ORDER BY created_at DESC LIMIT 1').get(characterId, `rival:${d.id}`) as Row | undefined) : undefined;
    const v = db.prepare("SELECT COUNT(*) AS n, MAX(at) AS last, MAX(CASE WHEN kind = 'gift' THEN at END) AS gift FROM visits WHERE character_id = ? AND figure_id = ?").get(characterId, d.id) as Row;
    const sworn = db.prepare('SELECT at FROM sworn WHERE character_id = ? AND figure_id = ?').get(characterId, d.id) as Row | undefined;
    const bond = db.prepare('SELECT points, met_at FROM bonds WHERE character_id = ? AND figure_id = ?').get(characterId, d.id) as Row | undefined;
    return {
      m: {
        last: last && lastDef ? { kind: pastKind(last.status as string, last.bond_delta as number, cfg), daysAgo: days(last.ended_at as number) } : null,
        duelWon: duel ? !!duel.won : null,
        giftDaysAgo: v.gift != null ? days(v.gift as number) : null,
        visits: v.n as number,
        daysSinceVisit: v.last != null ? days(v.last as number) : null,
        swornDays: sworn ? days(sworn.at as number) : null,
        knownDays: bond ? days(bond.met_at as number) : 0,
        tier: bond ? bondTier(bond.points as number, cfg) : 0,
        rival,
      },
      memo: lastDef?.memo ?? null,
    };
  }

  /** 這次來往要提起的那句往事(沒有可提的就是 null)。來的時候就定下,之後不會變。 */
  private recallLine(characterId: string, d: FigureDef, rng: { pick: <T>(xs: readonly T[]) => T }): string | null {
    const { m, memo } = this.memory(characterId, d);
    const key = recallPick(m, this.g.cfg);
    if (!key) return null;
    const n = key === 'absent' ? (m.daysSinceVisit ?? m.knownDays) : key === 'sworn' ? m.swornDays : key === 'regular' ? m.visits : key === 'old' ? m.knownDays : 0;
    return rng
      .pick(APPROACH_RECALLS[key])
      .replaceAll('{name}', d.name)
      .replaceAll('{memo}', memo ?? '')
      .replaceAll('{n}', String(n ?? 0));
  }

  // ------------------------------------------------------------ 有人來找你

  private eligible(def: ApproachDef, d: FigureDef, ctx: { tier: number; sworn: boolean; rival: boolean; here: string | null; figCity: string }): boolean {
    if (def.who === 'rival') {
      if (!ctx.rival) return false;
    } else {
      if (ctx.rival) return false;
      if (def.who === 'sworn' && !ctx.sworn) return false;
      if (ctx.tier < def.minTier) return false;
    }
    if (def.roles && !def.roles.includes(d.role)) return false;
    if (def.sameCity && ctx.here !== ctx.figCity) return false;
    if (def.otherCity && ctx.here === ctx.figCity) return false;
    if (def.needTarget && (!ctx.here || (cities.find((c) => c.id === ctx.here)?.neighbors.length ?? 0) === 0)) return false;
    return true;
  }

  /**
   * 讓一位人物來找你(不擲機率)。回傳新的一件,沒有合適的就是 null。必須在交易內呼叫。
   * @param defId 指定哪一件(測試與除錯用);不指定就照權重挑
   */
  spawn(characterId: string, figureId: string, seedText: string, defId?: string): string | null {
    const d = figureById.get(figureId);
    if (!d || !figureActive(d, this.g.date())) return null;
    const cfg = this.g.cfg;
    const now = this.g.now();
    const here = this.cityNow(characterId);
    const ctx = {
      tier: this.bonds.tierOf(characterId, d.id),
      sworn: this.rel.isSworn(characterId, d.id),
      rival: this.rel.rivalOf(characterId) === d.id,
      here,
      figCity: figureCity(d, this.g.date().year),
    };
    const last = this.g.db.prepare('SELECT def_id FROM approaches WHERE character_id = ? AND figure_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1').get(characterId, d.id) as Row | undefined;
    let pool = approaches.filter((x) => (defId ? x.id === defId : true) && this.eligible(x, d, ctx));
    if (!defId && pool.length > 1 && last) pool = pool.filter((x) => x.id !== last.def_id);
    if (pool.length === 0) return null;
    const rng = createRng(seedOf(`approach|${seedText}`));
    const def = rng.weighted(pool, (x) => x.weight);
    let target: string | null = null;
    if (def.needTarget && here) target = rng.pick(cities.find((c) => c.id === here)!.neighbors);
    const recall = this.recallLine(characterId, d, rng);
    const id = randomUUID();
    this.g.db
      .prepare("INSERT INTO approaches (id, character_id, figure_id, def_id, kind, status, day_key, city_id, target_city, created_at, expires_at, seen, recall) VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, 0, ?)")
      .run(id, characterId, d.id, def.id, def.kind, this.g.dayKey(now), here ?? ctx.figCity, target, now, now + cfg.approaches.openDays[def.kind] * this.dayMs(), recall);
    return id;
  }

  /** 每個遊戲日擲一次,看今天有沒有人來找你。必須在交易內呼叫。 */
  private roll(characterId: string): void {
    if (!this.enabled || this.g.isNpc(characterId)) return;
    const cfg = this.g.cfg;
    const A = cfg.approaches;
    const day = this.g.dayKey();
    // 先記下今天擲過了(條件寫入),同一天不會擲第二次
    const mark = this.g.db
      .prepare('INSERT INTO approach_state (character_id, last_day) VALUES (?, ?) ON CONFLICT(character_id) DO UPDATE SET last_day = excluded.last_day WHERE approach_state.last_day <> excluded.last_day')
      .run(characterId, day);
    if (Number(mark.changes) !== 1) return;
    const pending = (this.g.db.prepare("SELECT COUNT(*) AS n FROM approaches WHERE character_id = ? AND status IN ('open', 'active')").get(characterId) as { n: number }).n;
    if (pending >= A.maxOpen) return;

    const date = this.g.date();
    const rival = this.rel.rivalOf(characterId);
    const recent = new Set(
      (this.g.db.prepare('SELECT DISTINCT figure_id FROM approaches WHERE character_id = ? AND created_at > ?').all(characterId, this.g.now() - A.figureCooldownDays * this.dayMs()) as Row[]).map((x) => x.figure_id as string),
    );
    const rows = this.g.db.prepare('SELECT figure_id, points FROM bonds WHERE character_id = ?').all(characterId) as Row[];
    const cands: Array<{ d: FigureDef; w: number; sworn: boolean }> = [];
    let known = 0;
    let anySworn = false;
    const seen = new Set<string>();
    for (const r of rows) {
      const d = figureById.get(r.figure_id as string);
      if (!d || !figureActive(d, date)) continue;
      seen.add(d.id);
      const tier = bondTier(r.points as number, cfg);
      const sworn = this.rel.isSworn(characterId, d.id);
      const isRival = rival === d.id;
      if (tier >= 1 && !isRival) known++;
      if (sworn) anySworn = true;
      const w = approachWeight(tier, { sworn, rival: isRival }, cfg);
      if (w > 0 && !recent.has(d.id)) cands.push({ d, w, sworn });
    }
    const rng = createRng(seedOf(`approach|${characterId}|${day}`));
    if (!rng.chance(approachChance(known, { sworn: anySworn, rival: !!rival && seen.has(rival) }, cfg))) return;
    // 照權重挑人;挑到的人沒有合適的事就換下一位
    while (cands.length > 0) {
      const pick = rng.weighted(cands, (c) => c.w);
      if (this.spawn(characterId, pick.d.id, `${characterId}|${day}|${pick.d.id}`)) return;
      cands.splice(cands.indexOf(pick), 1);
    }
  }

  /** 順手結算與擲今天的份。給會讀取往來的路由在讀之前呼叫。 */
  tick(characterId: string): void {
    this.g.run(characterId, undefined, () => {
      this.settle(characterId);
      this.roll(characterId);
      return null;
    });
  }

  // ------------------------------------------------------------ 回應

  choose(characterId: string, id: string, optionId: string, key?: string) {
    return this.g.run(characterId, key, () => {
      this.settle(characterId);
      const r = this.g.db.prepare('SELECT * FROM approaches WHERE id = ? AND character_id = ?').get(id, characterId) as Row | undefined;
      if (!r) throw new GameError('NOT_FOUND', '找不到這件事', 404);
      if (r.status !== 'open') throw new GameError('CLOSED', '這件事已經過去了');
      const def = approachById.get(r.def_id as string);
      const d = figureById.get(r.figure_id as string);
      const opt = def && this.optionOf(def, optionId);
      if (!def || !d || !opt) throw new GameError('BAD_OPTION', '沒有這個回應');
      const me = this.g.loadChar(characterId);
      const now = this.g.now();
      const cost = opt.costFights ? Math.max(1, Math.round(goldPerFight(me.level, this.g.cfg) * opt.costFights)) : 0;
      if (cost > 0) {
        const paid = this.g.db.prepare('UPDATE characters SET gold = gold - ? WHERE id = ? AND gold >= ?').run(cost, characterId, cost);
        if (Number(paid.changes) !== 1) throw new GameError('NO_GOLD', `這要 ${cost.toLocaleString()} 金幣,你的錢不夠`);
      }
      const said = this.fill(opt.text, d, me.name, r, def);
      if (opt.task) {
        const upd = this.g.db
          .prepare("UPDATE approaches SET status = 'active', option_id = ?, amount = ?, progress = 0, due_at = ?, result = ?, seen = 1 WHERE id = ? AND status = 'open'")
          .run(opt.id, opt.task.amount, now + opt.task.days * this.dayMs(), said, id);
        if (Number(upd.changes) !== 1) throw new GameError('CLOSED', '這件事已經過去了');
        return { id, status: 'active' as const, text: said };
      }
      const upd = this.g.db.prepare("UPDATE approaches SET option_id = ? WHERE id = ? AND status = 'open'").run(opt.id, id);
      if (Number(upd.changes) !== 1) throw new GameError('CLOSED', '這件事已經過去了');
      const a = this.apply(characterId, d.id, opt.effect);
      if (cost > 0) a.gold -= cost;
      this.end(r, 'answered', said, a, true, 'open');
      return { id, status: 'answered' as const, text: said };
    });
  }

  /** 把新的結果標成看過了。 */
  ack(characterId: string, key?: string) {
    return this.g.run(characterId, key, () => {
      this.g.db.prepare("UPDATE approaches SET seen = 1 WHERE character_id = ? AND seen = 0 AND status NOT IN ('open')").run(characterId);
      return null;
    });
  }

  // ------------------------------------------------------------ 檢視

  private effectText(eff: ApproachEffect | undefined, level: number): string {
    if (!eff) return '';
    const cfg = this.g.cfg;
    const a: Applied = {
      bond: eff.bond ?? 0,
      gold: eff.goldFights ? Math.max(1, Math.round(goldPerFight(level, cfg) * eff.goldFights)) : 0,
      exp: eff.expPct ? Math.max(1, Math.round(expToNext(level, cfg) * eff.expPct)) : 0,
      fame: eff.fame ?? 0,
    };
    return this.summary(a);
  }

  private card(r: Row, me: Row) {
    const def = approachById.get(r.def_id as string);
    const d = figureById.get(r.figure_id as string);
    if (!def || !d) return null;
    const cfg = this.g.cfg;
    const figCity = cityName(figureCity(d, this.g.date().year));
    const taskTarget = (type: string) => (type === 'travel' ? cityName(r.target_city as string) : figCity);
    const chosen = this.optionOf(def, r.option_id as string | null);
    return {
      id: r.id as string,
      kind: def.kind as ApproachKind,
      kindName: APPROACH_KIND_NAMES[def.kind],
      who: def.who,
      figureId: d.id,
      figureName: d.name,
      figureCity: figCity,
      title: this.fill(def.title, d, me.name, r, def),
      text: this.fill(def.text, d, me.name, r, def),
      recall: (r.recall ?? null) as string | null,
      status: r.status as string,
      createdAt: r.created_at as number,
      expiresAt: r.expires_at as number,
      options:
        r.status === 'open'
          ? def.options.map((o) => {
              const cost = o.costFights ? Math.max(1, Math.round(goldPerFight(me.level, cfg) * o.costFights)) : 0;
              return {
                id: o.id,
                label: o.label,
                cost,
                canAfford: (me.gold as number) >= cost,
                effect: o.task ? null : this.effectText(o.effect, me.level) || '沒有影響',
                task: o.task
                  ? { text: `${o.task.days} 個遊戲日內${APPROACH_TASK_TEXT[o.task.type](o.task.amount, taskTarget(o.task.type))}`, reward: this.effectText(o.task.reward, me.level), fail: this.effectText(o.task.fail, me.level) }
                  : null,
              };
            })
          : [],
      ignored: r.status === 'open' ? this.effectText(def.ignored, me.level) || null : null,
      task:
        chosen?.task && (r.status === 'active' || r.status === 'done' || r.status === 'failed')
          ? {
              text: APPROACH_TASK_TEXT[chosen.task.type](r.amount as number, taskTarget(chosen.task.type)),
              progress: r.progress as number,
              amount: r.amount as number,
              dueAt: r.due_at as number,
              reward: this.effectText(chosen.task.reward, me.level),
              fail: this.effectText(chosen.task.fail, me.level),
            }
          : null,
      chosen: chosen?.label ?? null,
      result: (r.result ?? null) as string | null,
      endedAt: (r.ended_at ?? null) as number | null,
      seen: !!r.seen,
    };
  }

  view(characterId: string) {
    this.tick(characterId);
    const me = this.g.loadChar(characterId);
    const rows = this.g.db.prepare('SELECT * FROM approaches WHERE character_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 40').all(characterId) as Row[];
    const cards = rows.map((r) => this.card(r, me)).filter((x): x is NonNullable<typeof x> => !!x);
    const ended = cards.filter((c) => c.status !== 'open' && c.status !== 'active');
    return {
      serverTime: this.g.now(),
      open: cards.filter((c) => c.status === 'open'),
      active: cards.filter((c) => c.status === 'active'),
      recent: ended.slice(0, this.g.cfg.approaches.show),
      unseen: ended.filter((c) => !c.seen).length,
      rules: { maxOpen: this.g.cfg.approaches.maxOpen, openDays: this.g.cfg.approaches.openDays },
    };
  }

  /** 選單紅點與提示用:等你回應的,加上還沒看過的結果。會先結算與擲今天的份。 */
  pending(characterId: string): { open: number; unseen: number; first: string | null } {
    this.tick(characterId);
    const open = this.g.db.prepare("SELECT figure_id, kind FROM approaches WHERE character_id = ? AND status = 'open' ORDER BY created_at").all(characterId) as Row[];
    const unseen = (this.g.db.prepare("SELECT COUNT(*) AS n FROM approaches WHERE character_id = ? AND seen = 0 AND status <> 'open'").get(characterId) as { n: number }).n;
    const f = open[0] ? figureById.get(open[0].figure_id as string) : undefined;
    return { open: open.length, unseen, first: f && open[0] ? `${f.name}${APPROACH_KIND_NAMES[open[0].kind as ApproachKind]}` : null };
  }
}
