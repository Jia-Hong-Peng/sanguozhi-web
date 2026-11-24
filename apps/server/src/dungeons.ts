import { randomUUID } from 'node:crypto';
import {
  PRIORITIES,
  ROLE_NAMES,
  buildEnemyUnit,
  buildMercenaryUnit,
  buildPlayerCombatant,
  computeRewards,
  createRng,
  firstFreeCell,
  generateItem,
  goldPerFight,
  itemAvailableAt,
  regenPoints,
  rollRarity,
  runPartyCombat,
  toPartyUnit,
  type Item,
  type Materials,
  type PartyUnit,
  type TargetPriority,
} from '@sgz/core';
import { affixes, skillById, dungeonById, dungeons, itemTemplates, trialById, trials, type DungeonDef } from '@sgz/data';
import { GameError } from './errors';
import type { Game } from './game';
import type { MercenaryService } from './mercenaries';
import type { ClassService } from './classes';
import { ASSIST_PREFIX, isAssist, type AssistService } from './assist';

type Row = Record<string, any>;

interface RunRow {
  dungeon_id: string;
  stage: number;
  level: number;
  tier: number;
  priority: TargetPriority;
  party: Array<{ mercId: string; hp: number }>;
  /** 這趟接受的每週試煉(沒有就是 null) */
  trial: string | null;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** 關隘:連續的隊伍戰鬥。玩家 + 最多 4 名部將,生命在關卡之間不會回復。 */
export class DungeonService {
  constructor(
    private readonly g: Game,
    private readonly mercs: MercenaryService,
    private readonly classes: ClassService,
  ) {}

  /** 助陣:請知交的名將陪闖一趟關隘。由 app 接上;沒接就不能請 */
  assist: AssistService | null = null;

  private loadRun(characterId: string): RunRow | null {
    const r = this.g.db.prepare('SELECT * FROM dungeon_runs WHERE character_id = ?').get(characterId) as Row | undefined;
    if (!r) return null;
    return { dungeon_id: r.dungeon_id, stage: r.stage, level: r.level, tier: r.tier ?? 0, priority: r.priority, party: JSON.parse(r.party), trial: (r.trial as string | null) ?? null };
  }

  private progress(characterId: string, dungeonId: string) {
    const r = this.g.db.prepare('SELECT * FROM dungeon_progress WHERE character_id = ? AND dungeon_id = ?').get(characterId, dungeonId) as Row | undefined;
    return { completions: (r?.completions ?? 0) as number, attempts: (r?.attempts ?? 0) as number, bestStage: (r?.best_stage ?? 0) as number, tierCleared: (r?.tier_cleared ?? 0) as number };
  }

  /** 現在是第幾週(每 trial.weekDays 個遊戲日一週),這一週的試煉是哪一個,這一週什麼時候結束。 */
  private week(now: number = this.g.now()) {
    const days = Math.max(1, this.g.cfg.trial.weekDays);
    const key = Math.floor(this.g.dayKey(now) / days);
    const dayMs = 86_400_000 / Math.max(0.0001, this.g.cfg.gameSpeed);
    const def = trials[((key % trials.length) + trials.length) % trials.length]!;
    return { key, def, endsAt: this.g.worldEpoch() + (key + 1) * days * dayMs };
  }

  /** 每週試煉的獎勵:依關隘的順序遞增。 */
  private trialReward(d: DungeonDef, level: number) {
    const T = this.g.cfg.trial;
    const i = dungeons.indexOf(d);
    return { jade: T.jadeBase + T.jadePerDungeon * i, fame: T.fameBase + T.famePerDungeon * i, gold: Math.round(goldPerFight(level, this.g.cfg) * T.goldFights) };
  }

  private trialView(characterId: string) {
    const w = this.week();
    const done = this.g.db.prepare('SELECT dungeon_id FROM trial_clears WHERE character_id = ? AND week_key = ?').get(characterId, w.key) as { dungeon_id: string } | undefined;
    return { id: w.def.id, name: w.def.name, description: w.def.description, hp: w.def.hp, dmg: w.def.dmg, endsAt: w.endsAt, cleared: !!done, clearedDungeon: done ? (dungeonById.get(done.dungeon_id)?.name ?? null) : null };
  }

  private stageLevel(d: DungeonDef, runLevel: number, offset: number): number {
    return runLevel + offset;
  }

  private runView(d: DungeonDef, run: RunRow, characterId: string) {
    const equipment = this.mercs.mercEquipment(characterId);
    const roster = new Map(this.mercs.loadMercs(characterId).map((m) => [m.id, m]));
    const stage = d.stages[run.stage]!;
    return {
      dungeonId: d.id,
      stage: run.stage,
      totalStages: d.stages.length,
      stageName: stage.name,
      boss: !!stage.boss,
      level: run.level,
      tier: run.tier,
      tierName: this.g.cfg.dungeon.tiers[run.tier]?.name ?? '普通',
      trial: run.trial ? (trialById.get(run.trial)?.name ?? null) : null,
      priority: run.priority,
      party: run.party.map((p) => {
        if (isAssist(p.mercId)) {
          const u = this.assist?.unit(characterId, p.mercId.slice(ASSIST_PREFIX.length), this.g.loadChar(characterId).level as number, p.hp);
          const role = u?.role ?? 'dps';
          return { mercId: p.mercId, name: u?.name ?? '?', role, roleName: ROLE_NAMES[role], level: u?.level ?? 0, hp: p.hp, maxHp: u?.maxHp ?? p.hp, assist: true };
        }
        const m = roster.get(p.mercId)!;
        const u = buildMercenaryUnit(m, equipment.get(m.id) ?? {}, this.g.cfg);
        return { mercId: m.id, name: m.name, role: m.role, roleName: ROLE_NAMES[m.role], level: m.level, hp: p.hp, maxHp: u.maxHp, assist: false };
      }),
      nextEnemies: stage.enemies.map((x) => ({ name: x.name, art: x.art, role: x.role, roleName: ROLE_NAMES[x.role], ability: x.ability ?? null })),
    };
  }

  list(characterId: string) {
    const r = this.g.loadChar(characterId);
    const now = this.g.now();
    const live = this.g.liveState(r, this.g.equippedOf(this.g.loadItems(characterId)), now);
    const run = this.loadRun(characterId);
    return {
      serverTime: now,
      points: { current: live.ap.points, max: this.g.cfg.points.action.max, cost: this.g.cfg.points.dungeonStageCost },
      minHp: Math.ceil(live.max * this.g.cfg.hp.minFightPct),
      run: run ? this.runView(dungeonById.get(run.dungeon_id)!, run, characterId) : null,
      trial: this.trialView(characterId),
      assists: this.assist ? this.assist.list(characterId) : [],
      assistRules: this.assist ? this.assist.rules() : null,
      dungeons: dungeons.map((d) => {
        const p = this.progress(characterId, d.id);
        return {
          id: d.id,
          name: d.name,
          description: d.description,
          minLevel: d.minLevel,
          locked: r.level < d.minLevel,
          completions: p.completions,
          attempts: p.attempts,
          bestStage: p.bestStage,
          tiers: this.g.cfg.dungeon.tiers.map((t, i) => ({ name: t.name, unlocked: i <= p.tierCleared, reward: t.reward, loot: t.loot, unique: t.unique, power: t.power })),
          level: clamp(r.level, d.minLevel, d.minLevel + this.g.cfg.dungeon.levelSpan),
          stages: d.stages.map((s) => ({
            name: s.name,
            boss: !!s.boss,
            enemies: s.enemies.map((x) => ({ name: x.name, art: x.art, role: x.role, roleName: ROLE_NAMES[x.role], ability: x.ability ?? null })),
          })),
          trialReward: this.trialReward(d, r.level as number),
          reward: { jade: d.reward.jade, materials: d.reward.materials, itemRarity: d.reward.item.rarity, uniqueChance: d.reward.unique?.chance ?? 0, firstClear: p.completions === 0 ? d.firstClear : null },
        };
      }),
    };
  }

  enter(characterId: string, dungeonId: string, mercIds: string[], priority: string, tierRaw: number, key?: string, assistId?: string, trial = false) {
    const tier = Math.floor(Number(tierRaw) || 0);
    if (tier < 0 || tier >= this.g.cfg.dungeon.tiers.length) throw new GameError('BAD_TIER', '未知的難度');
    const d = dungeonById.get(dungeonId);
    if (!d) throw new GameError('NOT_FOUND', '找不到這個關隘', 404);
    if (!(PRIORITIES as readonly string[]).includes(priority)) throw new GameError('BAD_PRIORITY', '未知的攻擊優先順序');
    this.g.run(characterId, key, () => {
      const r = this.g.loadChar(characterId);
      this.g.requireInCity(r);
      this.g.settleTravel(characterId);
      const cfg = this.g.cfg;
      if (r.level < d.minLevel) throw new GameError('LOCKED', `需要等級 ${d.minLevel}`);
      if (tier > this.progress(characterId, dungeonId).tierCleared) throw new GameError('TIER_LOCKED', '要先通關上一個難度');
      if (this.loadRun(characterId)) throw new GameError('RUN_ACTIVE', '你已經在一個關隘裡了,先打完或放棄');
      const ids = [...new Set(mercIds)];
      if (ids.length !== mercIds.length) throw new GameError('DUPLICATE', '同一名部將不能重複');
      // 助陣的名將佔一個部將的位置
      if (ids.length + (assistId ? 1 : 0) > cfg.mercenary.maxParty) throw new GameError('PARTY_FULL', `最多帶 ${cfg.mercenary.maxParty} 名部將(助陣的名將也算一名)`);
      const roster = new Map(this.mercs.loadMercs(characterId).map((m) => [m.id, m]));
      const equipment = this.mercs.mercEquipment(characterId);
      const party = ids.map((id) => {
        const m = roster.get(id);
        if (!m) throw new GameError('NOT_FOUND', '找不到這名部將', 404);
        return { mercId: id, hp: buildMercenaryUnit(m, equipment.get(id) ?? {}, cfg).maxHp };
      });
      if (assistId) {
        if (!this.assist) throw new GameError('NOT_FOUND', '找不到這位人物', 404);
        this.assist.take(characterId, assistId);
        party.push({ mercId: `${ASSIST_PREFIX}${assistId}`, hp: this.assist.unit(characterId, assistId, r.level as number)!.maxHp });
      }
      const level = clamp(r.level, d.minLevel, d.minLevel + cfg.dungeon.levelSpan);
      this.g.db
        .prepare('INSERT INTO dungeon_runs (character_id, dungeon_id, stage, level, priority, party, started_at, tier, trial) VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?)')
        .run(characterId, dungeonId, level, priority, JSON.stringify(party), this.g.now(), tier, trial ? this.week().def.id : null);
      return { ok: true };
    });
    return { dungeons: this.list(characterId), character: this.g.getOverview(characterId) };
  }

  abandon(characterId: string, key?: string) {
    this.g.run(characterId, key, () => {
      const run = this.loadRun(characterId);
      if (!run) throw new GameError('NO_RUN', '你不在任何關隘裡');
      this.g.db.prepare('DELETE FROM dungeon_runs WHERE character_id = ?').run(characterId);
      return { ok: true };
    });
    return { dungeons: this.list(characterId), character: this.g.getOverview(characterId) };
  }

  fight(characterId: string, key?: string) {
    const battleId = this.g.run(characterId, key, () => {
      const r = this.g.loadChar(characterId);
      this.g.requireInCity(r);
      this.g.settleTravel(characterId);
      const cfg = this.g.cfg;
      const run = this.loadRun(characterId);
      if (!run) throw new GameError('NO_RUN', '你不在任何關隘裡,先進入一個關隘');
      const d = dungeonById.get(run.dungeon_id)!;
      const stage = d.stages[run.stage]!;
      const tierCfg = cfg.dungeon.tiers[run.tier] ?? cfg.dungeon.tiers[0]!;
      const last = run.stage === d.stages.length - 1;
      const now = this.g.now();
      const items = this.g.loadItems(characterId);
      const equipped = this.g.equippedOf(items);
      const live = this.g.liveState(r, equipped, now);

      // 驗證:行動力、生命、背包(通關要給裝備)
      if (live.ap.points < this.g.cfg.points.dungeonStageCost) throw new GameError('NO_POINTS', `行動力不足(每關需要 ${this.g.cfg.points.dungeonStageCost} 點)`);
      const minHp = Math.ceil(live.max * cfg.hp.minFightPct);
      if (live.hp.hp < minHp) throw new GameError('HP_TOO_LOW', `生命過低(至少需要 ${minHp} 點),請等待生命回復`);
      let cell = null as ReturnType<typeof firstFreeCell>;
      if (last) {
        cell = firstFreeCell(this.g.bagCells(items), cfg);
        if (!cell) throw new GameError('BAG_FULL', '背包已滿,通關後要有位置放獎勵裝備');
      }

      // 組隊
      const roster = new Map(this.mercs.loadMercs(characterId).map((m) => [m.id, m]));
      const equipment = this.mercs.mercEquipment(characterId);
      const playerCombatant = buildPlayerCombatant(
        { name: r.name, level: r.level, trained: live.trained, equipped, temporary: live.temp, hp: Math.max(1, Math.floor(live.hp.hp)) },
        cfg,
      );
      const hpBefore = playerCombatant.hp!;
      const allies: PartyUnit[] = [this.classes.playerUnit(characterId, toPartyUnit(playerCombatant, 'dps', run.priority, hpBefore))];
      for (const p of run.party) {
        if (isAssist(p.mercId)) {
          const u = this.assist?.unit(characterId, p.mercId.slice(ASSIST_PREFIX.length), r.level as number, p.hp);
          if (u) allies.push(u);
          continue;
        }
        const m = roster.get(p.mercId);
        if (!m) continue;
        allies.push(this.classes.mercUnit(m, buildMercenaryUnit(m, equipment.get(m.id) ?? {}, cfg, p.hp), characterId));
      }
      const stageLevel = this.stageLevel(d, run.level, stage.levelOffset);
      const baseEnemies = stage.enemies.map((x) => buildEnemyUnit({ name: x.name, role: x.role, hp: x.hp, dmg: x.dmg, armor: x.armor, attrs: x.attrs, ability: x.ability, priority: x.priority }, stageLevel, cfg, d.power * tierCfg.power));
      // 每週試煉:敵人的生命與傷害乘上這趟接受的試煉的倍率
      const tr = run.trial ? trialById.get(run.trial) : undefined;
      const enemies = tr
        ? baseEnemies.map((u) => ({ ...u, maxHp: Math.round(u.maxHp * tr.hp), hp: Math.round(u.maxHp * tr.hp), minDamage: Math.max(1, Math.round(u.minDamage * tr.dmg)), maxDamage: Math.max(1, Math.round(u.maxDamage * tr.dmg)) }))
        : baseEnemies;

      const seed = this.g.seedSource();
      const rng = createRng(seed);
      const result = runPartyCombat({ seed, allies, enemies, config: cfg, skillTable: skillById });
      const won = result.winner === 'a';

      // 消耗行動力(條件更新)並寫回玩家生命
      const cost = cfg.points.dungeonStageCost;
      const upd = this.g.db
        .prepare('UPDATE characters SET hp = ?, hp_updated_at = ?, exp_points = ? WHERE id = ? AND exp_points_updated_at = ?')
        .run(Math.max(1, result.finalHp.a[0]!), now, live.ap.points - cost, characterId, r.exp_points_updated_at);
      if (Number(upd.changes) !== 1 || live.ap.points < cost) throw new GameError('CONFLICT', '資料已變動,請重試', 409);

      // 結果
      const rewards: Record<string, unknown> = { exp: 0, gold: 0, fame: 0, jade: 0, item: null, materials: null, levelsGained: 0, newLevel: r.level, completed: false, firstClear: null, unique: false };
      const prog = this.progress(characterId, d.id);
      let nextStage = run.stage;
      if (won) {
        const synth = { expMult: stage.expMult, goldMult: stage.goldMult, fame: 0 } as Parameters<typeof computeRewards>[2];
        const sr = computeRewards(rng, cfg, synth, stageLevel, r.level);
        const mult = this.g.rewardMult(characterId);
        const jadeBonus = tierCfg.loot;
        let exp = sr.exp;
        let gold = sr.gold;
        let fame = 0;
        let jade = 0;
        if (last) {
          const cr = computeRewards(rng, cfg, { expMult: d.reward.expMult, goldMult: d.reward.goldMult, fame: 0 } as Parameters<typeof computeRewards>[2], stageLevel, r.level);
          exp += cr.exp;
          gold += cr.gold;
          jade += Math.round(d.reward.jade * jadeBonus);
          fame += 10 + dungeons.indexOf(d) * 5;
          if (prog.completions === 0) {
            jade += d.firstClear.jade;
            rewards.firstClear = d.firstClear;
          }
          // 每週試煉:這一週第一次通關才有額外獎勵(先寫紀錄,寫得進去才給;試煉要是「這一週」的那一個)
          if (run.trial && run.trial === this.week().def.id) {
            const wk = this.week();
            const ins = this.g.db.prepare('INSERT OR IGNORE INTO trial_clears (character_id, week_key, trial_id, dungeon_id, cleared_at) VALUES (?, ?, ?, ?, ?)').run(characterId, wk.key, run.trial, d.id, this.g.now());
            if (Number(ins.changes) === 1) {
              const tw = this.trialReward(d, r.level as number);
              jade += tw.jade;
              fame += tw.fame;
              gold += tw.gold;
              rewards.trial = { name: wk.def.name, ...tw };
              this.g.addChronicle('trial', `${r.name}成為這一週第一位通過試煉「${wk.def.name}」的人(${d.name})。`, { characterId, uniq: `trial:${wk.key}` });
            }
          }
          const mats = Object.fromEntries(Object.entries(d.reward.materials).map(([k, v]) => [k, Math.round((v as number) * jadeBonus)])) as Partial<Materials>;
          this.g.addMaterials(characterId, mats);
          rewards.materials = mats;
          // 保證裝備(稀有度至少指定值),另有機率掉神器
          const pool = itemTemplates.filter((t) => itemAvailableAt(t, stageLevel));
          const template = rng.weighted(pool, (t) => t.weight * cfg.loot.slotWeight[t.slot]);
          let item: Item = generateItem(rng, cfg, affixes, { id: randomUUID(), template, itemLevel: stageLevel, rarity: d.reward.item.rarity });
          if (d.reward.unique && rng.chance(Math.min(1, d.reward.unique.chance * tierCfg.unique))) {
            const tid = rng.pick(d.reward.unique.templateIds);
            const ut = itemTemplates.find((t) => t.id === tid)!;
            item = generateItem(rng, cfg, affixes, { id: randomUUID(), template: ut, itemLevel: clamp(stageLevel, ut.minLevel, ut.maxLevel), rarity: 'legendary' });
            rewards.unique = true;
            this.g.events.emit({ type: 'UniqueObtained', characterId });
          }
          this.g.insertItem(characterId, item, { location: 'bag', page: cell!.page, cell: cell!.cell });
          rewards.item = item;
        }
        exp = Math.round(exp * mult.exp * tierCfg.reward);
        gold = Math.round(gold * mult.gold * tierCfg.reward);
        if (last && prog.completions === 0) gold += d.firstClear.gold;
        const g = this.g.award(characterId, { exp, gold, fame, jade });
        Object.assign(rewards, { exp, gold, fame, jade, levelsGained: g.levelsGained, newLevel: g.level });
        // 部將分得經驗
        for (const p of run.party.filter((x) => !isAssist(x.mercId))) this.mercs.grantExp(characterId, p.mercId, Math.round(exp * cfg.mercenary.expShare), this.g.loadChar(characterId).level);
        this.g.events.emit({ type: 'BattleWon', characterId, source: 'dungeon' });
        if (stage.boss) this.g.events.emit({ type: 'MonsterDefeated', characterId, enemyId: `${d.id}:boss`, boss: true });
        nextStage = run.stage + 1;
      }

      // 進度與隊伍狀態
      this.g.db.prepare('INSERT INTO dungeon_progress (character_id, dungeon_id, completions, attempts, best_stage) VALUES (?, ?, 0, 0, 0) ON CONFLICT(character_id, dungeon_id) DO NOTHING').run(characterId, d.id);
      if (won && last) {
        this.g.db.prepare('UPDATE dungeon_progress SET completions = completions + 1, attempts = attempts + 1, tier_cleared = MAX(tier_cleared, ?), best_stage = ? WHERE character_id = ? AND dungeon_id = ?').run(Math.min(cfg.dungeon.tiers.length - 1, run.tier + 1), d.stages.length, characterId, d.id);
        this.g.db.prepare('DELETE FROM dungeon_runs WHERE character_id = ?').run(characterId);
        rewards.completed = true;
        this.g.events.emit({ type: 'DungeonCompleted', characterId, dungeonId: d.id });
      } else if (won) {
        // 倒下的部將被救起,帶著少許生命繼續;活著的保留剩下的生命
        const hpNow = run.party.map((p, i) => {
          const after = result.finalHp.a[i + 1] ?? 0;
          const maxHp = allies[i + 1]!.maxHp;
          return { mercId: p.mercId, hp: after > 0 ? after : Math.max(1, Math.floor(maxHp * cfg.dungeon.reviveHpPct)) };
        });
        this.g.db.prepare('UPDATE dungeon_runs SET stage = ?, party = ? WHERE character_id = ?').run(nextStage, JSON.stringify(hpNow), characterId);
        this.g.db.prepare('UPDATE dungeon_progress SET best_stage = MAX(best_stage, ?) WHERE character_id = ? AND dungeon_id = ?').run(nextStage, characterId, d.id);
      } else {
        this.g.db.prepare('UPDATE dungeon_progress SET attempts = attempts + 1, best_stage = MAX(best_stage, ?) WHERE character_id = ? AND dungeon_id = ?').run(run.stage, characterId, d.id);
        this.g.db.prepare('DELETE FROM dungeon_runs WHERE character_id = ?').run(characterId);
      }
      this.g.db.prepare('UPDATE characters SET wins = wins + ?, losses = losses + ? WHERE id = ?').run(won ? 1 : 0, won ? 0 : 1, characterId);

      // 戰報
      const battleId = randomUUID();
      const toInfo = (u: PartyUnit, hp: number | undefined) => ({ name: u.name, role: u.role, roleName: ROLE_NAMES[u.role], level: u.level, maxHp: u.maxHp, hpBefore: hp ?? u.hp, ...(u.traitNames?.length ? { traits: u.traitNames } : {}) });
      const report = {
        party: true,
        title: `${d.name}${run.tier > 0 ? `(${tierCfg.name})` : ''} · 第 ${run.stage + 1} 關 ${stage.name}`,
        allies: allies.map((u) => toInfo(u, u.hp)),
        enemies: enemies.map((u) => toInfo(u, u.hp)),
        result,
      };
      this.g.db
        .prepare('INSERT INTO battles (id, character_id, enemy_id, enemy_level, seed, won, report, rewards, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(battleId, characterId, `dungeon:${d.id}:${run.stage}`, stageLevel, seed, won ? 1 : 0, JSON.stringify(report), JSON.stringify(rewards), now);
      return battleId;
    });
    return { battle: this.g.getBattle(characterId, battleId), dungeons: this.list(characterId), character: this.g.getOverview(characterId) };
  }
}
