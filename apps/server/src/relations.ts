import { randomUUID } from 'node:crypto';
import {
  ATTR_NAMES,
  BOND_TIER_NAMES,
  ROLE_ATTR,
  VISIT_KINDS,
  VISIT_KIND_NAMES,
  buildPlayerCombatant,
  createRng,
  expToNext,
  goldPerFight,
  rivalAbandonFame,
  rivalResolve,
  runCombat,
  seedOf,
  sparOpponent,
  swornTitle,
  visitBond,
  visitGiftCost,
  visitInsightChance,
  visitLearnExp,
  type Combatant,
  type VisitKind,
} from '@sgz/core';
import {
  RIVAL_DECLARE,
  RIVAL_PRAISE,
  RIVAL_SETTLED,
  RIVAL_TAUNTS,
  SWORN_MOURN,
  SWORN_OATHS,
  VISIT_CHAT,
  VISIT_GIFT,
  VISIT_INSIGHT,
  VISIT_KIND_TEXT,
  VISIT_LEARN,
  VISIT_OPENINGS,
  VISIT_REFUSED,
  VISIT_RUMORS,
  cities,
  figureActive,
  figureById,
  figureCity,
  nextEvent,
  type FigureDef,
} from '@sgz/data';
import type { BondService } from './bonds';
import { GameError } from './errors';
import type { Game } from './game';
import type { HistoryService } from './history';
import type { MailService } from './mail';
import type { StrategyService } from './strategy';

type Row = Record<string, any>;
const cityName = (id: string): string => cities.find((c) => c.id === id)?.name ?? id;

export interface VisitResult {
  figureId: string;
  figureName: string;
  kind: VisitKind;
  kindName: string;
  lines: string[];
  bond: number;
  tierUp: string | null;
  exp: number;
  gold: number;
  insight: string | null;
}

/**
 * 人物事件:拜訪、結義、宿敵。建立在交情(BondService)之上,讓玩家和歷史人物之間有「發生過的事」。
 *
 * - 拜訪:人在他所在的城,花行動力登門。一位人物一個遊戲日一次,一天最多幾位;交情不受每日上限限制。
 * - 結義:交情夠深、同在一城、付得起祭禮,就能結為異姓兄弟。最多兩位;他離世時會留下遺贈。
 * - 宿敵:在切磋中敗給過的人物可以立為宿敵,同時只有一位。對決輸了會累積鬥志(贏了也不會消失),贏夠場數就了結,化敵為友。
 *
 * 所有寫入都在 Game.run 的交易裡,並用條件寫入或主鍵擋掉重複。
 */
export class RelationService {
  constructor(
    private readonly g: Game,
    private readonly hist: HistoryService,
    private readonly bonds: BondService,
    private readonly strat: StrategyService,
    private readonly mail: MailService,
  ) {}

  // ------------------------------------------------------------ 共用

  private dayMs(): number {
    return 86_400_000 / Math.max(0.0001, this.g.cfg.gameSpeed);
  }

  /** 人在城裡(沒在旅途中)才算;回傳所在城。 */
  private cityOf(characterId: string): string {
    this.g.settleTravel(characterId);
    return this.g.requireInCity(this.g.loadChar(characterId));
  }

  /** 不改資料的版本:旅途中回傳 null。 */
  private cityNow(characterId: string): string | null {
    const cs = this.g.cityState(this.g.loadChar(characterId), this.g.now());
    return cs.traveling ? null : cs.cityId;
  }

  private figure(figureId: string): FigureDef {
    const d = figureById.get(figureId);
    if (!d) throw new GameError('NOT_FOUND', '找不到這位人物', 404);
    return d;
  }

  private fill(text: string, d: FigureDef, me: string, city: string, extra: Record<string, string> = {}): string {
    let out = text.replaceAll('{name}', d.name).replaceAll('{me}', me).replaceAll('{city}', cityName(city));
    for (const [k, v] of Object.entries(extra)) out = out.replaceAll(`{${k}}`, v);
    return out;
  }

  /** 屬性歷練 +n(和評定的歷練共用上限)。回傳實際增加的量。 */
  private grow(characterId: string, d: FigureDef, n: number): number {
    const attr = ROLE_ATTR[d.role];
    const cap = this.g.cfg.council.growthCap;
    const before = this.g.growthOf(this.g.loadChar(characterId))[attr];
    const after = Math.min(cap, before + n);
    if (after <= before) return 0;
    this.g.db.prepare(`UPDATE characters SET g_${attr} = ? WHERE id = ?`).run(after, characterId);
    return after - before;
  }

  private attrName(d: FigureDef): string {
    return ATTR_NAMES[ROLE_ATTR[d.role]];
  }

  // ------------------------------------------------------------ 拜訪

  private visitsToday(characterId: string): string[] {
    return (this.g.db.prepare('SELECT figure_id FROM visits WHERE character_id = ? AND day_key = ?').all(characterId, this.g.dayKey()) as Row[]).map((x) => x.figure_id as string);
  }

  /** 拜訪同城的一位人物。 */
  visit(characterId: string, figureId: string, kindRaw: string, key?: string): VisitResult {
    if (!(VISIT_KINDS as readonly string[]).includes(kindRaw)) throw new GameError('BAD_KIND', '沒有這種拜訪方式');
    const kind = kindRaw as VisitKind;
    return this.g.run(characterId, key, () => {
      const cfg = this.g.cfg;
      const V = cfg.relations.visit;
      const d = this.figure(figureId);
      const cityId = this.cityOf(characterId);
      if (!this.hist.figuresAt(cityId).some((x) => x.id === d.id)) throw new GameError('NOT_HERE', `${d.name}不在這座城裡`);
      const day = this.g.dayKey();
      const rng = createRng(seedOf(`visit|${characterId}|${d.id}|${day}|${kind}`));
      const st = this.bonds.state(characterId, d);
      if (st.gate) throw new GameError('REFUSED', `${rng.pick(VISIT_REFUSED)}(${d.name}要名望 ${st.gate.need.toLocaleString()} 才肯見你,現在 ${st.gate.have.toLocaleString()})`);
      const today = this.visitsToday(characterId);
      if (today.includes(d.id)) throw new GameError('VISITED', `今天已經拜訪過${d.name}了,明天再來`);
      if (today.length >= V.perDay) throw new GameError('DAILY_LIMIT', `今天已經拜訪了 ${V.perDay} 位,明天再登門`);

      const me = this.g.loadChar(characterId);
      const sworn = this.isSworn(characterId, d.id);
      let gold = 0;
      if (kind === 'gift') {
        gold = visitGiftCost(goldPerFight(me.level, cfg), cfg);
        const paid = this.g.db.prepare('UPDATE characters SET gold = gold - ? WHERE id = ? AND gold >= ?').run(gold, characterId, gold);
        if (Number(paid.changes) !== 1) throw new GameError('NO_GOLD', `備一份禮要 ${gold.toLocaleString()} 金幣,你的錢不夠`);
      }
      if (!sworn && V.ap > 0) this.strat.spendGov(characterId, V.ap);

      const lines: string[] = [this.fill(rng.pick(VISIT_OPENINGS[st.tier]!), d, me.name, cityId)];
      let exp = 0;
      let insight: string | null = null;
      if (kind === 'chat') {
        lines.push(this.fill(rng.pick(VISIT_CHAT), d, me.name, cityId, { line: rng.pick(d.lines) }));
        const next = nextEvent(this.g.date());
        if (st.tier >= 1 && next && rng.chance(V.rumor)) lines.push(this.fill(rng.pick(VISIT_RUMORS), d, me.name, cityId, { event: next.title }));
      } else if (kind === 'learn') {
        lines.push(this.fill(rng.pick(VISIT_LEARN[d.role]), d, me.name, cityId));
        exp = visitLearnExp(expToNext(me.level, cfg), st.tier, cfg);
        this.g.award(characterId, { exp });
        if (rng.chance(visitInsightChance(st.tier, cfg)) && this.grow(characterId, d, 1) > 0) {
          insight = this.attrName(d);
          lines.push(VISIT_INSIGHT);
        }
      } else {
        lines.push(this.fill(rng.pick(VISIT_GIFT[st.tier]!), d, me.name, cityId));
      }

      // 先寫紀錄(主鍵擋掉同一天重複),再加交情
      const ins = this.g.db
        .prepare('INSERT OR IGNORE INTO visits (character_id, figure_id, day_key, kind, text, at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(characterId, d.id, day, kind, lines.join('\n'), this.g.now());
      if (Number(ins.changes) !== 1) throw new GameError('VISITED', `今天已經拜訪過${d.name}了,明天再來`);
      const bond = this.bonds.add(characterId, d.id, visitBond(kind, cfg), false);
      const after = this.bonds.tierOf(characterId, d.id);
      this.g.events.emit({ type: 'Visited', characterId, figureId: d.id });
      return {
        figureId: d.id,
        figureName: d.name,
        kind,
        kindName: VISIT_KIND_NAMES[kind],
        lines,
        bond,
        tierUp: after > st.tier ? BOND_TIER_NAMES[after]! : null,
        exp,
        gold,
        insight,
      };
    });
  }

  // ------------------------------------------------------------ 結義

  private swornRows(characterId: string): Row[] {
    return this.g.db.prepare('SELECT * FROM sworn WHERE character_id = ? ORDER BY at').all(characterId) as Row[];
  }

  /** 進行中的宿敵是誰(沒有就是 null)。 */
  rivalOf(characterId: string): string | null {
    return (this.activeRival(characterId)?.figure_id as string | undefined) ?? null;
  }

  isSworn(characterId: string, figureId: string): boolean {
    return !!this.g.db.prepare('SELECT 1 FROM sworn WHERE character_id = ? AND figure_id = ?').get(characterId, figureId);
  }

  private swornCost(level: number): number {
    return Math.max(1, Math.round(goldPerFight(level, this.g.cfg) * this.g.cfg.relations.sworn.goldFights));
  }

  /** 現在能不能和他結義;不能的話回傳原因。 */
  private swearBlock(characterId: string, d: FigureDef, cityId: string | null, ctx: { swornCount: number; rivalId: string | null; gold: number; level: number }): string | null {
    const S = this.g.cfg.relations.sworn;
    const pts = this.bonds.state(characterId, d).points;
    if (pts < S.minPoints) return `交情要到 ${S.minPoints}(現在 ${pts})`;
    if (ctx.swornCount >= S.max) return `最多只能結義 ${S.max} 位`;
    if (ctx.rivalId === d.id) return '他是你的宿敵';
    if (!figureActive(d, this.g.date())) return '他已經不在了';
    if (!cityId || figureCity(d, this.g.date().year) !== cityId) return '要和他在同一座城';
    const cost = this.swornCost(ctx.level);
    if (ctx.gold < cost) return `祭禮要 ${cost.toLocaleString()} 金幣`;
    return null;
  }

  swear(characterId: string, figureId: string, key?: string) {
    return this.g.run(characterId, key, () => {
      const S = this.g.cfg.relations.sworn;
      const d = this.figure(figureId);
      const cityId = this.cityOf(characterId);
      const me = this.g.loadChar(characterId);
      if (this.isSworn(characterId, d.id)) throw new GameError('ALREADY', `你和${d.name}已經是結義兄弟了`);
      const block = this.swearBlock(characterId, d, cityId, { swornCount: this.swornRows(characterId).length, rivalId: this.activeRival(characterId)?.figure_id ?? null, gold: me.gold, level: me.level });
      if (block) throw new GameError('CANNOT_SWEAR', `還不能和${d.name}結義:${block}`);
      const cost = this.swornCost(me.level);
      const paid = this.g.db.prepare('UPDATE characters SET gold = gold - ? WHERE id = ? AND gold >= ?').run(cost, characterId, cost);
      if (Number(paid.changes) !== 1) throw new GameError('NO_GOLD', '金幣不夠');
      const elder = d.level >= me.level;
      const ins = this.g.db
        .prepare('INSERT OR IGNORE INTO sworn (character_id, figure_id, elder, city_id, at) VALUES (?, ?, ?, ?, ?)')
        .run(characterId, d.id, elder ? 1 : 0, cityId, this.g.now());
      if (Number(ins.changes) !== 1) throw new GameError('ALREADY', `你和${d.name}已經是結義兄弟了`);
      const title = swornTitle(d.gender, elder);
      const growth = this.grow(characterId, d, S.growth);
      const rng = createRng(seedOf(`sworn|${characterId}|${d.id}`));
      this.g.addChronicle('sworn', `${me.name}與${d.name}在${cityName(cityId)}結為異姓${d.gender === 'female' ? '姊弟' : '兄弟'}。`, { characterId, cityId });
      this.g.addFeed('sworn', `${me.name}與${d.name}在${cityName(cityId)}結義。`);
      return {
        figureId: d.id,
        figureName: d.name,
        title,
        text: this.fill(rng.pick(SWORN_OATHS), d, me.name, cityId, { title }),
        gold: cost,
        growth: growth > 0 ? { attrName: this.attrName(d), points: growth } : null,
      };
    });
  }

  /** 義兄弟離世:寄出遺贈、記上年表。只會做一次。必須在交易內呼叫。 */
  private mournDue(characterId: string): void {
    const S = this.g.cfg.relations.sworn;
    const n = this.g.date();
    for (const r of this.swornRows(characterId)) {
      if (r.mourned_at !== null) continue;
      const d = figureById.get(r.figure_id as string);
      if (!d || figureActive(d, n)) continue;
      const done = this.g.db.prepare('UPDATE sworn SET mourned_at = ? WHERE character_id = ? AND figure_id = ? AND mourned_at IS NULL').run(this.g.now(), characterId, d.id);
      if (Number(done.changes) !== 1) continue;
      const me = this.g.loadChar(characterId);
      const gold = Math.max(1, Math.round(goldPerFight(me.level, this.g.cfg) * S.mournGoldFights));
      this.mail.send(characterId, { kind: 'gold', gold, note: this.fill(SWORN_MOURN, d, me.name, r.city_id as string) });
      if (S.mournFame > 0) this.g.award(characterId, { fame: S.mournFame });
      this.g.addChronicle('sworn', `${d.name}去世,結義的${me.name}為他服喪。`, { characterId });
    }
  }

  // ------------------------------------------------------------ 宿敵

  private activeRival(characterId: string): Row | undefined {
    return this.g.db.prepare("SELECT * FROM rivals WHERE character_id = ? AND status = 'active'").get(characterId) as Row | undefined;
  }

  /** 宿敵已經不在場上:這段恩怨無從了結,自動結束(沒有懲罰)。必須在交易內呼叫。 */
  private lapseDue(characterId: string): void {
    const r = this.activeRival(characterId);
    if (!r) return;
    const d = figureById.get(r.figure_id as string);
    if (d && figureActive(d, this.g.date())) return;
    this.g.db.prepare("UPDATE rivals SET status = 'lapsed', ended_at = ? WHERE id = ? AND status = 'active'").run(this.g.now(), r.id);
  }

  /** 在切磋裡敗給他幾次(立為宿敵的條件)。 */
  private lostTo(characterId: string, d: FigureDef): number {
    return (this.g.db.prepare('SELECT COUNT(*) AS n FROM spars WHERE a_id = ? AND b_id IS NULL AND b_name = ? AND a_won = 0').get(characterId, d.name) as { n: number }).n;
  }

  private rivalReadyAt(characterId: string): number {
    const last = this.g.db.prepare("SELECT MAX(ended_at) AS t FROM rivals WHERE character_id = ? AND status IN ('settled', 'abandoned')").get(characterId) as { t: number | null };
    return last.t === null ? 0 : last.t + this.g.cfg.relations.rival.cooldownDays * this.dayMs();
  }

  private declareBlock(characterId: string, d: FigureDef, ctx: { rival: Row | undefined; met: boolean; sworn: boolean; readyAt: number }): string | null {
    if (ctx.rival) return ctx.rival.figure_id === d.id ? '他已經是你的宿敵' : '你已經有一位宿敵了';
    if (ctx.sworn) return '他是你的結義兄弟';
    if (!figureActive(d, this.g.date())) return '他已經不在了';
    if (this.g.db.prepare("SELECT 1 FROM rivals WHERE character_id = ? AND figure_id = ? AND status = 'settled'").get(characterId, d.id)) return '你們的恩怨已經了結';
    if (!ctx.met || this.lostTo(characterId, d) < 1) return '要先在切磋裡敗給他一次';
    if (ctx.readyAt > this.g.now()) return '剛結束一段恩怨,過幾天再說';
    return null;
  }

  declare(characterId: string, figureId: string, key?: string) {
    return this.g.run(characterId, key, () => {
      this.lapseDue(characterId);
      const d = this.figure(figureId);
      const me = this.g.loadChar(characterId);
      const met = !!this.g.db.prepare('SELECT 1 FROM bonds WHERE character_id = ? AND figure_id = ?').get(characterId, d.id);
      const block = this.declareBlock(characterId, d, { rival: this.activeRival(characterId), met, sworn: this.isSworn(characterId, d.id), readyAt: this.rivalReadyAt(characterId) });
      if (block) throw new GameError('CANNOT_RIVAL', `不能把${d.name}立為宿敵:${block}`);
      const ins = this.g.db
        .prepare("INSERT OR IGNORE INTO rivals (character_id, figure_id, status, started_at) VALUES (?, ?, 'active', ?)")
        .run(characterId, d.id, this.g.now());
      if (Number(ins.changes) !== 1) throw new GameError('CANNOT_RIVAL', '你已經有一位宿敵了');
      const rng = createRng(seedOf(`rival|${characterId}|${d.id}`));
      this.g.addFeed('rival', `${me.name}把${d.name}視為宿敵。`);
      return { figureId: d.id, figureName: d.name, text: this.fill(rng.pick(RIVAL_DECLARE), d, me.name, this.cityNow(characterId) ?? '') };
    });
  }

  private combatantOf(characterId: string): Combatant {
    const r = this.g.loadChar(characterId);
    const equipped = this.g.equippedOf(this.g.loadItems(characterId));
    const live = this.g.liveState(r, equipped, this.g.now());
    return buildPlayerCombatant({ name: r.name, level: r.level, trained: live.trained, equipped, temporary: live.temp, hp: live.max }, this.g.cfg);
  }

  /** 和宿敵對決。對手的算法和切磋一樣(依雙方等級比例縮放的鏡像),自己多了鬥志的加成。 */
  duel(characterId: string, key?: string) {
    return this.g.run(characterId, key, () => {
      this.lapseDue(characterId);
      const cfg = this.g.cfg;
      const R = cfg.relations.rival;
      const row = this.activeRival(characterId);
      if (!row) throw new GameError('NO_RIVAL', '你現在沒有宿敵');
      const d = this.figure(row.figure_id as string);
      const cityId = this.cityOf(characterId);
      if (!this.hist.figuresAt(cityId).some((x) => x.id === d.id)) throw new GameError('NOT_HERE', `${d.name}不在這座城裡,他在${cityName(figureCity(d, this.g.date().year))}`);
      const day = this.g.dayKey();
      if (row.last_day === day) throw new GameError('COOLDOWN', '今天已經對決過了,明天再來');
      this.strat.spendGov(characterId, R.ap);

      const me = this.g.loadChar(characterId);
      const base = this.combatantOf(characterId);
      const resolve = rivalResolve(row.streak as number, cfg);
      const up = (v: number) => Math.max(1, Math.round(v * (1 + resolve)));
      const mine: Combatant = { ...base, maxHp: up(base.maxHp), hp: up(base.maxHp), minDamage: up(base.minDamage), maxDamage: up(base.maxDamage) };
      const opp = sparOpponent(base, d.name, d.level, me.level, cfg).combatant;
      const seed = this.g.seedSource();
      const result = runCombat({ seed, attacker: mine, defender: opp, config: cfg });
      const won = result.winner === 'a';
      const now = this.g.now();

      const wins = (row.wins as number) + (won ? 1 : 0);
      const settled = wins >= R.winsNeeded;
      const upd = this.g.db
        .prepare("UPDATE rivals SET wins = ?, losses = losses + ?, streak = ?, last_day = ?, status = ?, ended_at = ? WHERE id = ? AND status = 'active' AND last_day <> ?")
        .run(wins, won ? 0 : 1, (row.streak as number) + (won ? 0 : 1), day, settled ? 'settled' : 'active', settled ? now : null, row.id, day);
      if (Number(upd.changes) !== 1) throw new GameError('COOLDOWN', '今天已經對決過了,明天再來');

      const exp = Math.max(1, Math.round(expToNext(me.level, cfg) * cfg.city.sparExpPct * R.expMult * (won ? 1 : cfg.city.sparLossFactor)));
      const rng = createRng(seedOf(`duel|${characterId}|${d.id}|${day}`));
      const epilogue: string[] = [];
      const rw: { exp: number; fame?: number; jade?: number } = { exp };
      let growth = 0;
      let bond = 0;
      if (settled) {
        rw.fame = R.settle.fame;
        rw.jade = R.settle.jade;
        epilogue.push(this.fill(rng.pick(RIVAL_SETTLED), d, me.name, cityId));
      } else {
        epilogue.push(this.fill(rng.pick(won ? RIVAL_PRAISE : RIVAL_TAUNTS), d, me.name, cityId));
        epilogue.push(won ? `對決 ${wins} / ${R.winsNeeded} 勝。` : `你記下了這一敗。之後和他對決,鬥志 +${Math.round(rivalResolve((row.streak as number) + 1, cfg) * 100)}%。`);
      }
      const g = this.g.award(characterId, rw);
      if (settled) {
        growth = this.grow(characterId, d, R.settle.growth);
        bond = this.bonds.add(characterId, d.id, R.settle.bond, false);
        epilogue.push(`宿怨了結:名望 +${R.settle.fame}、玉石 +${R.settle.jade}${growth > 0 ? `、${this.attrName(d)}歷練 +${growth}` : ''}${bond > 0 ? `、和${d.name}的交情 +${bond}` : ''}。`);
        this.g.addChronicle('rival', `${me.name}${R.winsNeeded}勝${d.name},兩人不打不相識。`, { characterId, cityId });
        this.g.addFeed('rival', `${me.name}在${cityName(cityId)}勝了宿敵${d.name},了結一段恩怨。`);
      }

      const bid = randomUUID();
      const report = {
        playerName: me.name,
        player: mine,
        enemy: opp,
        enemyInfo: { id: `rival:${d.id}`, name: `${d.name}(宿敵)`, level: opp.level, art: 'officer', tag: '宿敵對決' },
        hpBefore: mine.maxHp,
        result,
        spar: true,
        epilogue,
      };
      this.g.db
        .prepare('INSERT INTO battles (id, character_id, enemy_id, enemy_level, seed, won, report, rewards, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(bid, characterId, `rival:${d.id}`, opp.level, seed, won ? 1 : 0, JSON.stringify(report), JSON.stringify({ exp, gold: 0, fame: rw.fame ?? 0, item: null, levelsGained: g.levelsGained, newLevel: g.level }), now);
      this.g.events.emit({ type: 'SparDone', characterId, targetId: `fig:${d.id}`, won });
      this.g.events.emit({ type: 'RivalDuel', characterId, figureId: d.id, won });
      return { battleId: bid, won, settled, wins, need: R.winsNeeded };
    });
  }

  /** 認輸:放棄這位宿敵,賠一點名望。 */
  abandon(characterId: string, key?: string) {
    return this.g.run(characterId, key, () => {
      const row = this.activeRival(characterId);
      if (!row) throw new GameError('NO_RIVAL', '你現在沒有宿敵');
      const d = this.figure(row.figure_id as string);
      const me = this.g.loadChar(characterId);
      const fame = rivalAbandonFame(me.fame as number, this.g.cfg);
      const upd = this.g.db.prepare("UPDATE rivals SET status = 'abandoned', ended_at = ? WHERE id = ? AND status = 'active'").run(this.g.now(), row.id);
      if (Number(upd.changes) !== 1) throw new GameError('NO_RIVAL', '你現在沒有宿敵');
      if (fame > 0) this.g.db.prepare('UPDATE characters SET fame = MAX(0, fame - ?) WHERE id = ?').run(fame, characterId);
      return { figureName: d.name, fame };
    });
  }

  // ------------------------------------------------------------ 檢視

  /** 人物事件的總覽,以及每位人物現在能做什麼(名將錄用)。 */
  view(characterId: string, figureIds: string[]) {
    // 先把該結算的事做掉:義兄弟離世的遺贈、宿敵退場
    this.g.run(characterId, undefined, () => {
      this.mournDue(characterId);
      this.lapseDue(characterId);
      return null;
    });
    const cfg = this.g.cfg;
    const X = cfg.relations;
    const now = this.g.now();
    const date = this.g.date(now);
    const me = this.g.loadChar(characterId);
    const cityId = this.cityNow(characterId);
    const today = this.visitsToday(characterId);
    const sworn = this.swornRows(characterId);
    const rival = this.activeRival(characterId);
    const readyAt = this.rivalReadyAt(characterId);
    const here = new Set(cityId ? this.hist.figuresAt(cityId).map((d) => d.id) : []);
    const giftCost = visitGiftCost(goldPerFight(me.level, cfg), cfg);
    const metSet = new Set((this.g.db.prepare('SELECT figure_id FROM bonds WHERE character_id = ?').all(characterId) as Row[]).map((x) => x.figure_id as string));
    const settledSet = new Set((this.g.db.prepare("SELECT figure_id FROM rivals WHERE character_id = ? AND status = 'settled'").all(characterId) as Row[]).map((x) => x.figure_id as string));

    const perFigure: Record<string, {
      visit: { can: boolean; block: string | null; free: boolean };
      swear: { can: boolean; block: string | null };
      rival: { can: boolean; block: string | null };
      relation: 'sworn' | 'rival' | 'settled' | null;
      relationText: string | null;
    }> = {};
    for (const id of figureIds) {
      const d = figureById.get(id);
      if (!d) continue;
      const isSworn = sworn.some((s) => s.figure_id === id);
      const st = this.bonds.state(characterId, d);
      let vb: string | null = null;
      if (!here.has(id)) vb = figureActive(d, date) ? '不在這座城' : '已經不在了';
      else if (st.gate) vb = `名望要 ${st.gate.need.toLocaleString()}`;
      else if (today.includes(id)) vb = '今天拜訪過了';
      else if (today.length >= X.visit.perDay) vb = '今天拜訪夠多了';
      const sb = isSworn ? '已經結義' : this.swearBlock(characterId, d, cityId, { swornCount: sworn.length, rivalId: (rival?.figure_id as string | undefined) ?? null, gold: me.gold, level: me.level });
      const rb = this.declareBlock(characterId, d, { rival, met: metSet.has(id), sworn: isSworn, readyAt });
      const s = sworn.find((x) => x.figure_id === id);
      perFigure[id] = {
        visit: { can: vb === null, block: vb, free: isSworn },
        swear: { can: sb === null, block: sb },
        rival: { can: rb === null, block: rb },
        relation: isSworn ? 'sworn' : rival?.figure_id === id ? 'rival' : settledSet.has(id) ? 'settled' : null,
        relationText: s ? swornTitle(d.gender, !!s.elder) : rival?.figure_id === id ? '宿敵' : settledSet.has(id) ? '好敵手' : null,
      };
    }

    let rivalView = null;
    if (rival) {
      const d = figureById.get(rival.figure_id as string)!;
      const rc = figureCity(d, date.year);
      const isHere = here.has(d.id);
      const dueled = rival.last_day === this.g.dayKey(now);
      rivalView = {
        figureId: d.id,
        name: d.name,
        level: d.level,
        wins: rival.wins as number,
        losses: rival.losses as number,
        need: X.rival.winsNeeded,
        resolvePct: Math.round(rivalResolve(rival.streak as number, cfg) * 100),
        cityName: cityName(rc),
        here: isHere,
        canDuel: isHere && !dueled,
        block: !isHere ? `他在${cityName(rc)}` : dueled ? '今天已經對決過了' : null,
        abandonFame: rivalAbandonFame(me.fame as number, cfg),
      };
    }

    return {
      visit: {
        ap: X.visit.ap,
        perDay: X.visit.perDay,
        left: Math.max(0, X.visit.perDay - today.length),
        giftCost,
        kinds: VISIT_KINDS.map((k) => ({ id: k, name: VISIT_KIND_NAMES[k], text: VISIT_KIND_TEXT[k], bond: visitBond(k, cfg) })),
      },
      sworn: sworn.map((s) => {
        const d = figureById.get(s.figure_id as string)!;
        return { figureId: d.id, name: d.name, title: swornTitle(d.gender, !!s.elder), cityName: cityName(s.city_id as string), at: s.at as number, alive: figureActive(d, date), attrName: this.attrName(d) };
      }),
      rival: rivalView,
      rivalReadyAt: readyAt > now ? readyAt : null,
      settled: [...settledSet].map((id) => figureById.get(id)?.name ?? id),
      figures: perFigure,
      rules: {
        sworn: { max: X.sworn.max, minPoints: X.sworn.minPoints, cost: this.swornCost(me.level), growth: X.sworn.growth, assistCooldownDays: X.sworn.assistCooldownDays, normalAssistDays: cfg.assist.cooldownDays },
        rival: { need: X.rival.winsNeeded, ap: X.rival.ap, resolvePct: Math.round(X.rival.resolvePerLoss * 100), resolveMaxPct: Math.round(X.rival.resolveMax * 100), expMult: X.rival.expMult, settle: X.rival.settle, cooldownDays: X.rival.cooldownDays },
        insightPct: X.visit.insight.map((p) => Math.round(p * 100)),
      },
    };
  }

  /** 總覽「接下來可以做的事」用的提醒。只讀。 */
  hints(characterId: string): Array<{ id: string; text: string; link: string }> {
    const out: Array<{ id: string; text: string; link: string }> = [];
    const cityId = this.cityNow(characterId);
    if (!cityId) return out;
    const X = this.g.cfg.relations;
    const rival = this.activeRival(characterId);
    const here = this.hist.figuresAt(cityId);
    if (rival && rival.last_day !== this.g.dayKey() && here.some((d) => d.id === rival.figure_id)) {
      out.push({ id: 'rival_duel', text: `宿敵${figureById.get(rival.figure_id as string)?.name ?? ''}就在城裡,今天還沒對決(${rival.wins} / ${X.rival.winsNeeded} 勝)。`, link: '#/bonds' });
    }
    const today = this.visitsToday(characterId);
    if (today.length < X.visit.perDay) {
      const best = here
        .filter((d) => !today.includes(d.id) && !this.bonds.state(characterId, d).gate)
        .sort((a, b) => this.bonds.state(characterId, b).points - this.bonds.state(characterId, a).points)[0];
      if (best) out.push({ id: 'visit', text: `${best.name}在城裡,今天還沒去拜訪。`, link: '#/bonds' });
    }
    return out;
  }
}
