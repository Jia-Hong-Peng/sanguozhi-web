import { randomUUID } from 'node:crypto';
import {
  arenaCooldownMs,
  buildEnemyCombatant,
  buildPlayerCombatant,
  computeRewards,
  createRng,
  runCombat,
  type Combatant,
} from '@sgz/core';
import { rivals, type Rival } from '@sgz/data';
import { GameError } from './errors';
import type { Game } from './game';

/** 擂台目前只有 NPC 對手。UI 與資料都標明這一點,不假裝成其他玩家。 */
export class ArenaService {
  constructor(private readonly g: Game) {}

  /** 玩家排在第 P 名時,名次 ≥ P 的對手往後移一格。 */
  private displayedRank(rival: Rival, playerRank: number): number {
    return rival.rank >= playerRank ? rival.rank + 1 : rival.rank;
  }

  getArena(characterId: string) {
    const r = this.g.loadChar(characterId);
    const now = this.g.now();
    const equipped = this.g.equippedOf(this.g.loadItems(characterId));
    const live = this.g.liveState(r, equipped, now);
    const player = buildPlayerCombatant(
      { name: r.name, level: r.level, trained: live.trained, equipped, temporary: live.temp, hp: Math.floor(live.hp.hp) },
      this.g.cfg,
    );
    const unlocked = r.level >= this.g.cfg.arena.unlockLevel;
    const playerRank: number = r.arena_rank;
    const minRank = Math.max(1, playerRank - this.g.cfg.arena.maxRanksAbove);
    const list = rivals
      .map((rv) => {
        const rank = this.displayedRank(rv, playerRank);
        const enemy = buildEnemyCombatant(rv, rv.levelMin, this.g.cfg);
        let wins = 0;
        const N = 40;
        for (let i = 0; i < N; i++) {
          if (runCombat({ seed: 7000 + i, attacker: player, defender: enemy, config: this.g.cfg }).winner === 'a') wins++;
        }
        return {
          id: rv.id,
          name: rv.name,
          title: rv.title,
          level: rv.levelMin,
          rank,
          art: rv.art,
          npc: true,
          estimatedWinRate: wins / N,
          challengeable: rank >= minRank,
        };
      })
      .sort((a, b) => a.rank - b.rank);
    return {
      serverTime: now,
      unlocked,
      unlockLevel: this.g.cfg.arena.unlockLevel,
      playerRank,
      totalRanks: rivals.length + 1,
      readyAt: r.arena_ready_at as number,
      onCooldown: now < r.arena_ready_at,
      minHp: Math.ceil(live.max * this.g.cfg.hp.minFightPct),
      rivals: list,
    };
  }

  challenge(characterId: string, rivalId: string, key?: string) {
    const rival = rivals.find((x) => x.id === rivalId);
    if (!rival) throw new GameError('BAD_RIVAL', '找不到這名對手', 404);
    const battleId = this.g.run(characterId, key, () => {
      const r = this.g.loadChar(characterId);
      this.g.requireInCity(r);
      this.g.settleTravel(characterId);
      const cfg = this.g.cfg;
      const now = this.g.now();
      if (r.level < cfg.arena.unlockLevel) throw new GameError('LOCKED', `需要等級 ${cfg.arena.unlockLevel}`);
      if (now < r.arena_ready_at) throw new GameError('COOLDOWN', '還在冷卻中,等一下再來挑戰');
      const playerRank: number = r.arena_rank;
      const rank = this.displayedRank(rival, playerRank);
      if (rank < playerRank - cfg.arena.maxRanksAbove) throw new GameError('TOO_HIGH', `一次最多只能挑戰名次高你 ${cfg.arena.maxRanksAbove} 名的對手`);

      const items = this.g.loadItems(characterId);
      const equipped = this.g.equippedOf(items);
      const live = this.g.liveState(r, equipped, now);
      const minHp = Math.ceil(live.max * cfg.hp.minFightPct);
      if (live.hp.hp < minHp) throw new GameError('HP_TOO_LOW', `生命過低(至少需要 ${minHp} 點),請等待生命回復`);

      const seed = this.g.seedSource();
      const rng = createRng(seed);
      const hpBefore = Math.max(1, Math.floor(live.hp.hp));
      const player: Combatant = buildPlayerCombatant(
        { name: r.name, level: r.level, trained: live.trained, equipped, temporary: live.temp, hp: hpBefore },
        cfg,
      );
      const enemy = buildEnemyCombatant(rival, rival.levelMin, cfg);
      const result = runCombat({ seed, attacker: player, defender: enemy, config: cfg });
      const won = result.winner === 'a';

      // 冷卻:勝利短、失敗長。生命戰後保留至少 1 點。
      const cooldown = arenaCooldownMs(won, cfg);
      const hpAfter = Math.max(1, result.finalHp.a);
      const upd = this.g.db
        .prepare(
          'UPDATE characters SET hp = ?, hp_updated_at = ?, exp_points = ?, exp_points_updated_at = ?, arena_ready_at = ?, wins = wins + ?, losses = losses + ? WHERE id = ? AND arena_ready_at <= ?',
        )
        .run(hpAfter, now, live.ap.points, live.ap.updatedAt, now + cooldown, won ? 1 : 0, won ? 0 : 1, characterId, now);
      if (Number(upd.changes) !== 1) throw new GameError('COOLDOWN', '還在冷卻中');

      let rewards = { exp: 0, gold: 0, fame: 0, item: null as null, levelsGained: 0, newLevel: r.level, rankFrom: playerRank, rankTo: playerRank };
      if (won) {
        const base = computeRewards(rng, cfg, rival, rival.levelMin, r.level);
        const jumped = rank < playerRank;
        const mult = this.g.rewardMult(characterId);
        const exp = Math.round(base.exp * cfg.arena.rewardMult * mult.exp);
        const gold = Math.round(base.gold * cfg.arena.rewardMult * mult.gold);
        const fame = cfg.arena.fameBase + (jumped ? cfg.arena.fameRankJump : 0);
        const g = this.g.award(characterId, { exp, gold, fame });
        if (jumped) {
          this.g.db.prepare('UPDATE characters SET arena_rank = ? WHERE id = ?').run(rank, characterId);
          this.g.events.emit({ type: 'ArenaRank', characterId, rank });
        }
        rewards = { exp, gold, fame, item: null, levelsGained: g.levelsGained, newLevel: g.level, rankFrom: playerRank, rankTo: jumped ? rank : playerRank };
        this.g.events.emit({ type: 'BattleWon', characterId, source: 'arena' });
        this.g.events.emit({ type: 'ArenaWon', characterId });
      }

      const battleId = randomUUID();
      const report = {
        playerName: r.name,
        player,
        enemy,
        enemyInfo: { id: rival.id, name: `${rival.name}(名次 ${rank})`, level: rival.levelMin, art: rival.art, tag: 'NPC 武將' },
        hpBefore,
        result,
        arena: true,
      };
      this.g.db
        .prepare('INSERT INTO battles (id, character_id, enemy_id, enemy_level, seed, won, report, rewards, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(battleId, characterId, `arena:${rival.id}`, rival.levelMin, seed, won ? 1 : 0, JSON.stringify(report), JSON.stringify(rewards), now);
      return battleId;
    });
    return { battle: this.g.getBattle(characterId, battleId), character: this.g.getOverview(characterId), arena: this.getArena(characterId) };
  }
}
