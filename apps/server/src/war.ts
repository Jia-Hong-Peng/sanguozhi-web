import { randomUUID } from 'node:crypto';
import {
  PRIORITIES,
  ROLE_NAMES,
  attackPower,
  averageCities,
  buildEnemyUnit,
  buildMercenaryUnit,
  buildPlayerCombatant,
  commitTroops,
  computeRewards,
  createRng,
  defensePower,
  dominancePenalty,
  rankIndex,
  resolveWar,
  runPartyCombat,
  toPartyUnit,
  troopCap,
  warBonusAfterFight,
  type PartyUnit,
  type Rng,
  type Role,
  type TargetPriority,
} from '@sgz/core';
import { cities, factionById, factions, skillById, type DungeonEnemy } from '@sgz/data';
import { GameError } from './errors';
import type { Game } from './game';
import type { MercenaryService } from './mercenaries';
import type { ClassService } from './classes';
import type { StrategyService } from './strategy';

type Row = Record<string, any>;
const cityById = new Map(cities.map((c) => [c.id, c]));
const cityName = (id: string) => cityById.get(id)?.name ?? id;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const sq = (name: string, art: string, role: Role, hp: number, dmg: number, armor: number, extra: Partial<DungeonEnemy> = {}): DungeonEnemy => ({ name, art, role, hp, dmg, armor, ...extra });

/** 戰場上的小隊。進攻與防守各一種,強度與關隘第三關相近。 */
const SQUADS: Record<'attacker' | 'defender', DungeonEnemy[]> = {
  defender: [sq('守城盾兵', 'soldier', 'tank', 1.1, 0.7, 1.25), sq('守城刀手', 'soldier', 'dps', 0.85, 1.0, 0.95), sq('隨軍醫官', 'ranger', 'healer', 0.8, 0.5, 0.8, { attrs: { int: 1.5 } })],
  attacker: [sq('攻城先鋒', 'soldier', 'tank', 1.1, 0.7, 1.25), sq('衝鋒刀手', 'soldier', 'dps', 0.85, 1.0, 0.95), sq('隨軍醫官', 'ranger', 'healer', 0.8, 0.5, 0.8, { attrs: { int: 1.5 } })],
};

/** 戰爭:勢力之間的城池爭奪。延遲結算,沒有排程器。 */
export class WarService {
  constructor(
    private readonly g: Game,
    private readonly strat: StrategyService,
    private readonly mercs: MercenaryService,
    private readonly classes: ClassService,
  ) {}

  private durationMs(): number {
    return (this.g.cfg.strategy.war.durationHours * 3_600_000) / Math.max(0.0001, this.g.cfg.gameSpeed);
  }
  private cooldownMs(): number {
    return (this.g.cfg.strategy.war.cooldownHours * 3_600_000) / Math.max(0.0001, this.g.cfg.gameSpeed);
  }

  pending(): Row[] {
    return this.g.db.prepare("SELECT * FROM wars WHERE status = 'pending' ORDER BY resolves_at").all() as Row[];
  }

  // ------------------------------------------------------------ 結算

  /** 結算所有到期的戰爭。必須在交易內呼叫。 */
  settleDue(): void {
    const due = this.g.db.prepare("SELECT * FROM wars WHERE status = 'pending' AND resolves_at <= ? ORDER BY resolves_at").all(this.g.now()) as Row[];
    for (const w of due) this.resolve(w);
  }

  private feed(text: string): void {
    this.g.addFeed('war', text);
  }

  private resolve(w: Row): void {
    const cfg = this.g.cfg;
    const now = this.g.now();
    // 條件更新:同一場戰爭只結算一次
    const claim = this.g.db.prepare("UPDATE wars SET status = 'resolved', resolved_at = ? WHERE id = ? AND status = 'pending'").run(now, w.id);
    if (Number(claim.changes) !== 1) return;
    const atkF = factionById.get(w.attacker)!;
    const defF = factionById.get(w.defender)!;
    const src = this.strat.settle(w.from_city);
    const tgt = this.strat.settle(w.target_city);
    const target = cityById.get(w.target_city)!;

    // 目標在這段時間內換了主人:進軍取消,兵回家
    if (tgt.faction_id !== w.defender) {
      this.returnTroops(w, w.troops);
      this.g.db.prepare('UPDATE wars SET result = ? WHERE id = ?').run(JSON.stringify({ cancelled: true }), w.id);
      this.feed(`${this.g.factionName(w.attacker)}進攻${target.name}的行動取消了:那座城已易主。`);
      return;
    }

    const aCities = this.strat.citiesOf(w.attacker).length;
    const dCities = this.strat.citiesOf(w.defender).length;
    const penalty = dominancePenalty(aCities, dCities, cfg);
    // 同時有多場仗打同一個勢力時,不能把它打到滅亡:只剩最後一座城就一定守得住
    const aPowRaw = attackPower(w.troops, src.training, src.tech, w.atk_bonus - penalty);
    const dPow = defensePower(tgt.troops, tgt.training, tgt.tech, tgt.defense, target.size, w.def_bonus, cfg);
    const rng = createRng(this.g.seedSource());
    const aPow = dCities <= 1 ? Math.min(aPowRaw, dPow * 0.8) : aPowRaw;
    const out = resolveWar(aPow, dPow, w.troops, tgt.troops, rng, cfg);
    const W = cfg.strategy.war;

    if (out.attackerWins) {
      const keep = W.captureKeep;
      const lootGold = Math.floor(tgt.gold * W.lootFrac);
      const lootFood = Math.floor(tgt.food * W.lootFrac);
      this.g.db
        .prepare(
          'UPDATE city_state SET faction_id = ?, troops = ?, gold = gold - ?, food = food - ?, agri = agri * ?, commerce = commerce * ?, tech = tech * ?, defense = defense * 0.5, loyalty = 40 WHERE city_id = ?',
        )
        .run(w.attacker, Math.min(out.attackerSurvivors, troopCap(target.size, cfg)), lootGold, lootFood, keep, keep, keep, w.target_city);
      // 戰利品運回來源城(來源城若也被奪走,就留在新城)
      const home = this.g.db.prepare('SELECT faction_id FROM city_state WHERE city_id = ?').get(w.from_city) as Row;
      this.g.db.prepare('UPDATE city_state SET gold = gold + ?, food = food + ? WHERE city_id = ?').run(lootGold, lootFood, home.faction_id === w.attacker ? w.from_city : w.target_city);
      this.retreat(w.defender, w.target_city, out.defenderSurvivors);
      this.feed(`${this.g.factionName(w.attacker)}攻下了${target.name}!${this.g.factionName(w.defender)}失去一座城(${aCities + 1} : ${dCities - 1})。`);
      this.g.addChronicle('capture', `${this.g.factionName(w.attacker)}從${this.g.factionName(w.defender)}手中攻下${target.name}。`, { cityId: w.target_city, factionId: w.attacker });
    } else {
      this.returnTroops(w, out.attackerSurvivors);
      this.g.db.prepare('UPDATE city_state SET troops = ?, defense = MAX(?, defense - 5) WHERE city_id = ?').run(out.defenderSurvivors, cfg.strategy.minDefense, w.target_city);
      this.feed(`${this.g.factionName(w.defender)}守住了${target.name},${this.g.factionName(w.attacker)}退兵。`);
    }
    this.g.db.prepare('UPDATE wars SET result = ? WHERE id = ?').run(JSON.stringify({ ...out, penalty: Math.round(penalty * 100) / 100 }), w.id);

    // 參戰者:勝方每人有貢獻與金幣
    const winnerSide = out.attackerWins ? 'attacker' : 'defender';
    const winners = this.g.db.prepare('SELECT character_id FROM war_fights WHERE war_id = ? AND side = ? AND fights > 0').all(w.id, winnerSide) as Row[];
    for (const p of winners) {
      const m = this.strat.membership(p.character_id);
      if (!m) continue;
      this.g.db.prepare('UPDATE faction_members SET contribution = contribution + ? WHERE character_id = ?').run(W.victoryContribution, p.character_id);
      this.g.events.emit({ type: 'WarWon', characterId: p.character_id });
    }
  }

  /** 兵回到來源城(來源城已被奪就算了)。 */
  private returnTroops(w: Row, troops: number): void {
    const home = this.g.db.prepare('SELECT faction_id FROM city_state WHERE city_id = ?').get(w.from_city) as Row;
    if (home.faction_id !== w.attacker || troops <= 0) return;
    const c = cityById.get(w.from_city)!;
    this.g.db.prepare('UPDATE city_state SET troops = MIN(?, troops + ?) WHERE city_id = ?').run(troopCap(c.size, this.g.cfg), troops, w.from_city);
  }

  /** 守城失敗的殘兵撤到相鄰的己方城池,沒有就解散。 */
  private retreat(factionId: string, lostCityId: string, troops: number): void {
    if (troops <= 0) return;
    const mine = new Set(this.strat.citiesOf(factionId));
    const next = cityById.get(lostCityId)!.neighbors.find((n) => mine.has(n));
    if (!next) return;
    const c = cityById.get(next)!;
    this.g.db.prepare('UPDATE city_state SET troops = MIN(?, troops + ?) WHERE city_id = ?').run(troopCap(c.size, this.g.cfg), troops, next);
  }

  // ------------------------------------------------------------ 宣戰

  /** 檢查並建立一場戰爭。必須在交易內呼叫。declaredBy 為 null 代表 NPC 勢力的決定。 */
  declareFor(attackerFaction: string, fromCityId: string, targetCityId: string, declaredBy: string | null): string {
    const cfg = this.g.cfg;
    const W = cfg.strategy.war;
    this.settleDue();
    const from = this.strat.settle(fromCityId);
    const tgt = this.strat.settle(targetCityId);
    const fromDef = cityById.get(fromCityId);
    const tgtDef = cityById.get(targetCityId);
    if (!fromDef || !tgtDef) throw new GameError('BAD_CITY', '找不到這座城池', 404);
    if (from.faction_id !== attackerFaction) throw new GameError('NOT_OWN_CITY', '出兵的城池不是你的勢力所有');
    if (tgt.faction_id === attackerFaction) throw new GameError('OWN_TARGET', '那座城已經是自己人的');
    if (!fromDef.neighbors.includes(targetCityId)) throw new GameError('NOT_ADJACENT', '只能進攻相鄰的城池');
    if (this.strat.citiesOf(tgt.faction_id).length <= 1) throw new GameError('LAST_CITY', '對方只剩最後一座城,不能再進攻');
    const open = this.pending();
    if (open.some((w) => w.target_city === targetCityId)) throw new GameError('ALREADY_UNDER_ATTACK', '那座城已經有人在進攻了');
    if (open.some((w) => w.from_city === fromCityId)) throw new GameError('SOURCE_BUSY', '這座城的兵已經出動了');
    if (open.filter((w) => w.attacker === attackerFaction).length >= W.perFactionActive) throw new GameError('TOO_MANY_WARS', '勢力同時只能打一場仗');
    const last = this.g.db.prepare("SELECT MAX(resolved_at) AS t FROM wars WHERE attacker = ? AND status = 'resolved'").get(attackerFaction) as { t: number | null };
    if (last.t !== null && this.g.now() - last.t < this.cooldownMs()) throw new GameError('WAR_COOLDOWN', '剛打完仗,軍隊還在休整');
    if (from.troops < W.minTroopsToAttack) throw new GameError('TOO_FEW_TROOPS', `來源城的兵力不足 ${W.minTroopsToAttack}`);

    const counts = factions.map((f) => this.strat.citiesOf(f.id).length);
    const commit = commitTroops(from.troops, this.strat.citiesOf(attackerFaction).length, averageCities(counts), cfg);
    const upd = this.g.db.prepare('UPDATE city_state SET troops = troops - ? WHERE city_id = ? AND troops >= ?').run(commit, fromCityId, commit);
    if (Number(upd.changes) !== 1) throw new GameError('CONFLICT', '資料已變動,請重試', 409);
    const id = randomUUID();
    const now = this.g.now();
    this.g.db
      .prepare('INSERT INTO wars (id, attacker, defender, from_city, target_city, troops, declared_by, declared_at, resolves_at, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, attackerFaction, tgt.faction_id, fromCityId, targetCityId, commit, declaredBy, now, now + this.durationMs(), 'pending');
    this.feed(`${this.g.factionName(attackerFaction)}從${fromDef.name}出兵 ${commit.toLocaleString()},進攻${this.g.factionName(tgt.faction_id)}的${tgtDef.name}!`);
    return id;
  }

  declare(characterId: string, fromCityId: string, targetCityId: string, key?: string) {
    this.g.run(characterId, key, () => {
      const m = this.strat.membership(characterId);
      if (!m) throw new GameError('NOT_IN_FACTION', '要先仕官才能發起進軍');
      if (rankIndex(m.contribution, this.g.cfg) < this.g.cfg.strategy.war.declareRank) throw new GameError('RANK_TOO_LOW', '官階不夠,不能發起進軍');
      return this.declareFor(m.faction_id, fromCityId, targetCityId, characterId);
    });
    return this.view(characterId);
  }

  // ------------------------------------------------------------ 檢視

  private warView(w: Row, characterId: string | null) {
    const mine = characterId ? (this.g.db.prepare('SELECT * FROM war_fights WHERE war_id = ? AND character_id = ?').get(w.id, characterId) as Row | undefined) : undefined;
    const mem = characterId ? this.strat.membership(characterId) : null;
    const side = mem ? (mem.faction_id === w.attacker ? 'attacker' : mem.faction_id === w.defender ? 'defender' : null) : null;
    return {
      id: w.id as string,
      attacker: { id: w.attacker as string, name: this.g.factionName(w.attacker as string), color: factionById.get(w.attacker)!.color },
      defender: { id: w.defender as string, name: this.g.factionName(w.defender as string), color: factionById.get(w.defender)!.color },
      from: w.from_city as string,
      fromName: cityName(w.from_city),
      target: w.target_city as string,
      targetName: cityName(w.target_city),
      troops: w.troops as number,
      atkBonus: w.atk_bonus as number,
      defBonus: w.def_bonus as number,
      declaredAt: w.declared_at as number,
      resolvesAt: w.resolves_at as number,
      status: w.status as string,
      result: w.result ? JSON.parse(w.result) : null,
      mySide: side,
      myFights: (mine?.fights ?? 0) as number,
      myWins: (mine?.wins ?? 0) as number,
    };
  }

  /** 進行中與最近結束的戰爭,以及我能從哪些城出兵、進攻哪些城。 */
  view(characterId: string) {
    return this.g.run(characterId, undefined, () => {
      this.settleDue();
      const cfg = this.g.cfg;
      const now = this.g.now();
      const mem = this.strat.membership(characterId);
      const pend = this.pending();
      const recent = this.g.db.prepare("SELECT * FROM wars WHERE status = 'resolved' ORDER BY resolved_at DESC LIMIT 8").all() as Row[];
      const options: Array<{ from: string; fromName: string; troops: number; targets: Array<{ id: string; name: string; faction: string }> }> = [];
      if (mem) {
        const mine = this.strat.citiesOf(mem.faction_id);
        for (const id of mine) {
          const row = this.strat.settle(id);
          const targets = cityById.get(id)!.neighbors
            .map((n) => ({ n, row: this.g.db.prepare('SELECT faction_id FROM city_state WHERE city_id = ?').get(n) as Row }))
            .filter((x) => x.row.faction_id !== mem.faction_id)
            .map((x) => ({ id: x.n, name: cityName(x.n), faction: this.g.factionName(x.row.faction_id) }));
          if (targets.length > 0) options.push({ from: id, fromName: cityName(id), troops: row.troops, targets });
        }
      }
      return {
        serverTime: now,
        pending: pend.map((w) => this.warView(w, characterId)),
        recent: recent.map((w) => this.warView(w, characterId)),
        options,
        canDeclare: !!mem && rankIndex(mem.contribution, cfg) >= cfg.strategy.war.declareRank,
        rules: { maxFights: cfg.strategy.war.maxFightsPerPlayer, fightPoints: cfg.strategy.war.fightPoints, bonusPerWin: cfg.strategy.war.bonusPerWin, bonusCap: cfg.strategy.war.bonusCap, minTroops: cfg.strategy.war.minTroopsToAttack, declareRank: cfg.strategy.war.declareRank },
      };
    });
  }

  // ------------------------------------------------------------ 參戰

  /** 在戰場上打一場小隊戰,贏了替自己的一方增加戰力加成。 */
  fight(characterId: string, warId: string, mercIds: string[], priority: string, key?: string) {
    if (!(PRIORITIES as readonly string[]).includes(priority)) throw new GameError('BAD_PRIORITY', '未知的攻擊優先順序');
    const battleId = this.g.run(characterId, key, () => {
      this.settleDue();
      const cfg = this.g.cfg;
      const W = cfg.strategy.war;
      const w = this.g.db.prepare('SELECT * FROM wars WHERE id = ?').get(warId) as Row | undefined;
      if (!w) throw new GameError('NOT_FOUND', '找不到這場戰爭', 404);
      if (w.status !== 'pending') throw new GameError('WAR_OVER', '這場戰爭已經結束了');
      const m = this.strat.membership(characterId);
      const side: 'attacker' | 'defender' | null = m ? (m.faction_id === w.attacker ? 'attacker' : m.faction_id === w.defender ? 'defender' : null) : null;
      if (!side) throw new GameError('NOT_PARTICIPANT', '你不屬於交戰的任何一方');
      const r = this.g.loadChar(characterId);
      this.g.requireInCity(r);
      this.g.settleTravel(characterId);
      const prev = this.g.db.prepare('SELECT fights FROM war_fights WHERE war_id = ? AND character_id = ?').get(warId, characterId) as Row | undefined;
      if ((prev?.fights ?? 0) >= W.maxFightsPerPlayer) throw new GameError('FIGHT_LIMIT', `每場戰爭最多參戰 ${W.maxFightsPerPlayer} 次`);

      const items = this.g.loadItems(characterId);
      const equipped = this.g.equippedOf(items);
      const now = this.g.now();
      const live = this.g.liveState(r, equipped, now);
      const minHp = Math.ceil(live.max * cfg.hp.minFightPct);
      if (live.hp.hp < minHp) throw new GameError('HP_TOO_LOW', `生命過低(至少需要 ${minHp} 點)`);
      this.strat.spendGov(characterId, W.fightPoints);

      const ids = [...new Set(mercIds)];
      if (ids.length !== mercIds.length) throw new GameError('DUPLICATE', '同一名部將不能重複');
      if (ids.length > cfg.mercenary.maxParty) throw new GameError('PARTY_FULL', `最多帶 ${cfg.mercenary.maxParty} 名部將`);
      const roster = new Map(this.mercs.loadMercs(characterId).map((x) => [x.id, x]));
      const equipment = this.mercs.mercEquipment(characterId);
      const player = buildPlayerCombatant({ name: r.name, level: r.level, trained: live.trained, equipped, temporary: live.temp, hp: Math.max(1, Math.floor(live.hp.hp)) }, cfg);
      const allies: PartyUnit[] = [this.classes.playerUnit(characterId, toPartyUnit(player, 'dps', priority as TargetPriority, player.hp!))];
      for (const id of ids) {
        const mc = roster.get(id);
        if (!mc) throw new GameError('NOT_FOUND', '找不到這名部將', 404);
        allies.push(this.classes.mercUnit(mc, buildMercenaryUnit(mc, equipment.get(id) ?? {}, cfg), characterId));
      }
      // 對手:另一方的小隊。等級取城池出征區域的下限與玩家等級之間,不會比玩家高太多
      const regionLv = cityById.get(w.target_city)!.regions[0]?.unlockLevel ?? 1;
      const lv = clamp(r.level, regionLv, regionLv + 3);
      const enemies = SQUADS[side === 'attacker' ? 'defender' : 'attacker'].map((x) =>
        buildEnemyUnit({ name: x.name, role: x.role, hp: x.hp, dmg: x.dmg, armor: x.armor, attrs: x.attrs, ability: x.ability, priority: x.priority }, lv, cfg, W.squadPower),
      );
      const seed = this.g.seedSource();
      const rng = createRng(seed);
      const result = runPartyCombat({ seed, allies, enemies, config: cfg, skillTable: skillById });
      const won = result.winner === 'a';
      this.g.db.prepare('UPDATE characters SET hp = ?, hp_updated_at = ? WHERE id = ?').run(Math.max(1, result.finalHp.a[0]!), now, characterId);

      const rewards: Record<string, unknown> = { exp: 0, gold: 0, fame: 0, jade: 0, item: null, materials: null, levelsGained: 0, newLevel: r.level, contribution: 0 };
      if (won) {
        const sr = computeRewards(rng, cfg, { expMult: 2.2, goldMult: 2.2, fame: 0 } as Parameters<typeof computeRewards>[2], lv, r.level);
        const mult = this.g.rewardMult(characterId);
        const exp = Math.round(sr.exp * mult.exp);
        const gold = Math.round(sr.gold * mult.gold);
        const g = this.g.award(characterId, { exp, gold });
        Object.assign(rewards, { exp, gold, levelsGained: g.levelsGained, newLevel: g.level, contribution: W.fightContribution });
        this.g.db.prepare('UPDATE faction_members SET contribution = contribution + ? WHERE character_id = ?').run(W.fightContribution, characterId);
        const col = side === 'attacker' ? 'atk_bonus' : 'def_bonus';
        const cur = (this.g.db.prepare(`SELECT ${col} AS v FROM wars WHERE id = ?`).get(warId) as { v: number }).v;
        this.g.db.prepare(`UPDATE wars SET ${col} = ? WHERE id = ?`).run(warBonusAfterFight(cur, cfg), warId);
        this.g.events.emit({ type: 'BattleWon', characterId, source: 'war' });
      }
      this.g.db
        .prepare('INSERT INTO war_fights (war_id, character_id, side, fights, wins) VALUES (?, ?, ?, 1, ?) ON CONFLICT(war_id, character_id) DO UPDATE SET fights = fights + 1, wins = wins + excluded.wins')
        .run(warId, characterId, side, won ? 1 : 0);
      this.g.db.prepare('UPDATE characters SET wins = wins + ?, losses = losses + ? WHERE id = ?').run(won ? 1 : 0, won ? 0 : 1, characterId);
      this.g.events.emit({ type: 'WarFought', characterId, won });

      const battleId = randomUUID();
      const toInfo = (u: PartyUnit) => ({ name: u.name, role: u.role, roleName: ROLE_NAMES[u.role], level: u.level, maxHp: u.maxHp, hpBefore: u.hp, ...(u.traitNames?.length ? { traits: u.traitNames } : {}) });
      const report = {
        party: true,
        title: `${cityName(w.target_city)}之戰 · ${side === 'attacker' ? '攻城' : '守城'}`,
        allies: allies.map(toInfo),
        enemies: enemies.map(toInfo),
        result,
      };
      this.g.db
        .prepare('INSERT INTO battles (id, character_id, enemy_id, enemy_level, seed, won, report, rewards, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(battleId, characterId, `war:${warId}`, lv, seed, won ? 1 : 0, JSON.stringify(report), JSON.stringify(rewards), now);
      return battleId;
    });
    return { battle: this.g.getBattle(characterId, battleId), war: this.view(characterId), character: this.g.getOverview(characterId) };
  }

  // ------------------------------------------------------------ NPC 勢力的決定

  /** 某個 NPC 勢力評估一次是否出兵。回傳是否宣戰。必須在交易內呼叫。 */
  aiConsider(factionId: string, rng: Rng): boolean {
    const cfg = this.g.cfg;
    const open = this.pending();
    if (open.length >= cfg.strategy.ai.maxActiveWars) return false;
    if (open.some((w) => w.attacker === factionId)) return false;
    const mine = this.strat.citiesOf(factionId);
    const cands: Array<{ from: string; to: string; ratio: number }> = [];
    for (const from of mine) {
      const src = this.strat.settle(from);
      if (src.troops < cfg.strategy.war.minTroopsToAttack) continue;
      if (open.some((w) => w.from_city === from)) continue;
      for (const n of cityById.get(from)!.neighbors) {
        const t = this.strat.settle(n);
        if (t.faction_id === factionId) continue;
        if (open.some((w) => w.target_city === n)) continue;
        if (this.strat.citiesOf(t.faction_id).length <= 1) continue;
        const commit = commitTroops(src.troops, mine.length, averageCities(factions.map((f) => this.strat.citiesOf(f.id).length)), cfg);
        const a = attackPower(commit, src.training, src.tech, 0);
        const d = defensePower(t.troops, t.training, t.tech, t.defense, cityById.get(n)!.size, 0, cfg);
        cands.push({ from, to: n, ratio: a / Math.max(1, d) });
      }
    }
    // 只打有把握的仗:實力比不到 0.9 就不出兵
    const good = cands.filter((c) => c.ratio >= 0.9);
    if (good.length === 0) return false;
    const pick = rng.weighted(good, (c) => c.ratio * c.ratio);
    try {
      this.declareFor(factionId, pick.from, pick.to, null);
      return true;
    } catch (e) {
      if (e instanceof GameError) return false;
      throw e;
    }
  }
}
