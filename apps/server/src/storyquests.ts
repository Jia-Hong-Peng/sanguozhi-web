import { randomUUID } from 'node:crypto';
import { createRng, expToNext, firstFreeCell, generateItem, goldPerFight, itemAvailableAt, type Item } from '@sgz/core';
import { affixes, cities, dungeons, enemies, figureActive, figureById, figureCity, historyEvents, itemTemplates, storyAftermath, storyChoices, storyQuestById, storyQuests, ym, type StoryQuestDef } from '@sgz/data';
import { GameError } from './errors';
import type { GameEvent } from './events';
import type { Game } from './game';
import { delta } from './quests';

type Row = Record<string, any>;
const eventById = new Map(historyEvents.map((e) => [e.id, e]));
const cityName = (id: string): string => cities.find((c) => c.id === id)?.name ?? id;
const enemyName = (id: string): string => enemies.find((e) => e.id === id)?.name ?? id;

/** 劇情任務:歷史人物在歷史大事之後發布,在大事的期限內完成。 */
export class StoryQuestService {
  constructor(private readonly g: Game) {
    g.events.on((e) => this.onEvent(e));
  }

  private nowYm(): number {
    const d = this.g.date();
    return ym(d.year, d.month);
  }

  private startYm(q: StoryQuestDef): number {
    const e = eventById.get(q.eventId)!;
    return ym(e.year, e.month);
  }
  private endYm(q: StoryQuestDef): number {
    return this.startYm(q) + q.windowMonths;
  }

  /** 距離期限還有多少真實毫秒。 */
  private msLeft(q: StoryQuestDef): number {
    const d = this.g.date();
    const monthsLeft = this.endYm(q) - this.nowYm();
    const hoursPerDay = this.g.cfg.calendar.realHoursPerGameDay / Math.max(0.0001, this.g.cfg.gameSpeed);
    return Math.max(0, ((monthsLeft - 1) * 30 + (30 - d.day + 1)) * hoursPerDay * 3_600_000);
  }

  private goal(q: StoryQuestDef): string {
    const n = q.amount;
    switch (q.type) {
      case 'kill': return q.target === 'any' ? `擊敗 ${n} 名敵人` : `擊敗 ${n} 名${enemyName(q.target)}`;
      case 'boss': return `擊敗${enemyName(q.target)}`;
      case 'win': return `贏得 ${n} 場戰鬥`;
      case 'dungeon': return q.target === 'any' ? `通關關隘 ${n} 次` : `通關${dungeons.find((d) => d.id === q.target)?.name ?? q.target}`;
      case 'intrigue': return '施展 1 次謀略(要先仕官)';
      case 'gov': return `下 ${n} 次內政指令(要先仕官)`;
      case 'spar': return `與${figureById.get(q.target)?.name ?? q.target}切磋 ${n} 次`;
      case 'reach': return `抵達${cityName(q.target)}`;
      default: return `${q.type} ×${n}`;
    }
  }

  /** 任務鏈:前置任務的完成情況。met=可接;locked=前置還沒完成(顯示提示);hidden=走了別條分支或要先做才揭露。 */
  private chain(q: StoryQuestDef, rows: Map<string, Row>): { state: 'met' | 'locked' | 'hidden'; choice: string | null; prereq: string | null } {
    if (!q.requires) return { state: 'met', choice: null, prereq: null };
    const pre = storyQuestById.get(q.requires.quest);
    const row = rows.get(q.requires.quest);
    const prereq = pre?.title ?? null;
    if (row?.status === 'claimed') {
      const c = (row.choice as string | null) ?? null;
      if (q.requires.choice && c !== q.requires.choice) return { state: 'hidden', choice: c, prereq };
      return { state: 'met', choice: c, prereq };
    }
    return { state: q.requires.choice ? 'hidden' : 'locked', choice: null, prereq };
  }

  private rowsOf(characterId: string): Map<string, Row> {
    return new Map((this.g.db.prepare('SELECT * FROM story_quests WHERE character_id = ?').all(characterId) as Row[]).map((x) => [x.quest_id as string, x]));
  }

  private briefOf(q: StoryQuestDef, choice: string | null): string {
    return (choice && q.briefAlt?.[choice]) || q.brief;
  }

  private onEvent(e: GameEvent): void {
    const rows = this.g.db.prepare("SELECT quest_id, progress FROM story_quests WHERE character_id = ? AND status = 'active'").all(e.characterId) as Row[];
    const now = this.nowYm();
    for (const row of rows) {
      const q = storyQuestById.get(row.quest_id as string);
      if (!q || now >= this.endYm(q)) continue;
      const d = delta(q, e);
      if (!d) continue;
      const next = Math.min(q.amount, 'add' in d ? (row.progress as number) + d.add : Math.max(row.progress as number, d.set));
      this.g.db
        .prepare("UPDATE story_quests SET progress = ?, status = ?, done_at = ? WHERE character_id = ? AND quest_id = ? AND status = 'active'")
        .run(next, next >= q.amount ? 'ready' : 'active', next >= q.amount ? this.g.now() : null, e.characterId, row.quest_id);
    }
  }

  /** 依目前狀態整理:抵達類任務在目的地就算完成;逾期未完成的標為錯過。必須在交易內呼叫。 */
  private refresh(characterId: string): void {
    this.g.settleTravel(characterId);
    const r = this.g.loadChar(characterId);
    const here = r.travel_to ? null : (r.city_id as string);
    const now = this.nowYm();
    const rows = this.g.db.prepare("SELECT quest_id FROM story_quests WHERE character_id = ? AND status = 'active'").all(characterId) as Row[];
    for (const row of rows) {
      const q = storyQuestById.get(row.quest_id as string);
      if (!q) continue;
      if (q.type === 'reach' && here === q.target && now < this.endYm(q)) {
        this.g.db.prepare("UPDATE story_quests SET progress = ?, status = 'ready', done_at = ? WHERE character_id = ? AND quest_id = ? AND status = 'active'").run(q.amount, this.g.now(), characterId, q.id);
      } else if (now >= this.endYm(q)) {
        this.g.db.prepare("UPDATE story_quests SET status = 'failed' WHERE character_id = ? AND quest_id = ? AND status = 'active'").run(characterId, q.id);
      }
    }
  }

  private rewardsFor(q: StoryQuestDef, level: number, choiceId?: string | null) {
    const R = q.rewards;
    const c = choiceId ? storyChoices[q.id]?.find((x) => x.id === choiceId) : undefined;
    const m = c?.mult;
    return {
      exp: Math.round(expToNext(level, this.g.cfg) * R.expLevels * (m?.exp ?? 1)),
      gold: Math.round(goldPerFight(level, this.g.cfg) * R.goldFights * (m?.gold ?? 1)),
      fame: Math.round(R.fame * (m?.fame ?? 1)),
      jade: (R.jade ?? 0) + (c?.jade ?? 0),
      item: R.item?.rarity ?? null,
    };
  }

  /** 發布者此刻在哪(登場中才有)。 */
  private giverSpot(q: StoryQuestDef): { name: string; cityId: string } | null {
    const f = figureById.get(q.giver);
    const d = this.g.date();
    if (!f || !figureActive(f, d)) return null;
    return { name: f.name, cityId: figureCity(f, d.year) };
  }

  list(characterId: string) {
    return this.g.run(characterId, undefined, () => {
      this.refresh(characterId);
      const r = this.g.loadChar(characterId);
      const now = this.nowYm();
      const here = r.travel_to ? null : (r.city_id as string);
      const rows = this.rowsOf(characterId);
      const activeCount = [...rows.values()].filter((x) => x.status === 'active' || x.status === 'ready').length;
      const out = storyQuests
        .filter((q) => this.startYm(q) <= now && (rows.has(q.id) || this.chain(q, rows).state !== 'hidden'))
        .map((q) => {
          const row = rows.get(q.id);
          const ch = this.chain(q, rows);
          const giver = this.giverSpot(q);
          const f = figureById.get(q.giver);
          const open = now < this.endYm(q);
          let state: 'available' | 'active' | 'ready' | 'claimed' | 'failed' | 'missed';
          let block: string | null = null;
          if (row) state = row.status as typeof state;
          else if (!open) state = 'missed';
          else {
            state = 'available';
            if (ch.state === 'locked') block = `要先完成「${ch.prereq}」`;
            else if (r.level < q.levelReq) block = `需要等級 ${q.levelReq}`;
            else if (!giver) block = `${f?.name ?? '發布者'}已經不在了`;
            else if (giver.cityId !== here) block = `要到${cityName(giver.cityId)}找${giver.name}`;
            else if (activeCount >= this.g.cfg.quests.storyMaxActive) block = `最多同時進行 ${this.g.cfg.quests.storyMaxActive} 個劇情任務`;
          }
          const showText = state !== 'missed';
          return {
            id: q.id,
            title: q.title,
            event: eventById.get(q.eventId)!.title,
            giver: { id: q.giver, name: f?.name ?? q.giver, city: giver ? cityName(giver.cityId) : null, here: !!giver && giver.cityId === here },
            state,
            block,
            levelReq: q.levelReq,
            type: q.type,
            goal: this.goal(q),
            amount: q.amount,
            progress: row ? (row.progress as number) : 0,
            brief: showText ? this.briefOf(q, ch.choice) : null,
            after: ch.prereq,
            epilogue: state === 'claimed' ? (storyChoices[q.id]?.find((c) => c.id === row?.choice)?.epilogue ?? q.epilogue) : null,
            aftermath: state === 'claimed' || state === 'failed' || state === 'missed' ? (storyAftermath[q.id] ?? null) : null,
            choices: (storyChoices[q.id] ?? []).map((c) => ({ id: c.id, label: c.label, desc: c.desc })),
            choice: state === 'claimed' ? ((row?.choice as string | null) ?? null) : null,
            rewards: this.rewardsFor(q, r.level, state === 'claimed' ? (row?.choice as string | null) : null),
            msLeft: state === 'available' || state === 'active' ? this.msLeft(q) : 0,
          };
        });
      return { serverTime: this.g.now(), maxActive: this.g.cfg.quests.storyMaxActive, activeCount, quests: out };
    });
  }

  /** 這座城裡有哪些劇情任務可以接(「城內」頁用)。 */
  offersAt(characterId: string, cityId: string) {
    const r = this.g.loadChar(characterId);
    const now = this.nowYm();
    const rows = this.rowsOf(characterId);
    return storyQuests
      .filter((q) => this.startYm(q) <= now && now < this.endYm(q) && !rows.has(q.id) && this.chain(q, rows).state === 'met' && this.giverSpot(q)?.cityId === cityId)
      .map((q) => ({ id: q.id, title: q.title, giver: figureById.get(q.giver)!.name, brief: this.briefOf(q, this.chain(q, rows).choice), goal: this.goal(q), levelReq: q.levelReq, ok: r.level >= q.levelReq }));
  }

  accept(characterId: string, questId: string, key?: string) {
    const q = storyQuestById.get(questId);
    if (!q) throw new GameError('NOT_FOUND', '找不到這個任務', 404);
    this.g.run(characterId, key, () => {
      this.g.settleTravel(characterId);
      const r = this.g.loadChar(characterId);
      const cityId = this.g.requireInCity(r);
      const now = this.nowYm();
      if (this.startYm(q) > now) throw new GameError('NOT_YET', '這件事還沒發生', 404);
      const ch = this.chain(q, this.rowsOf(characterId));
      if (ch.state === 'locked') throw new GameError('LOCKED', `要先完成「${ch.prereq}」`);
      if (ch.state === 'hidden') throw new GameError('NOT_FOUND', '找不到這個任務', 404);
      if (now >= this.endYm(q)) throw new GameError('EXPIRED', '這個任務的期限已經過了');
      if (r.level < q.levelReq) throw new GameError('LEVEL_TOO_LOW', `需要等級 ${q.levelReq}`);
      const giver = this.giverSpot(q);
      if (!giver) throw new GameError('GIVER_GONE', '發布這個任務的人已經不在了');
      if (giver.cityId !== cityId) throw new GameError('NOT_HERE', `要到${cityName(giver.cityId)}找${giver.name}才能接`);
      if (this.g.db.prepare('SELECT 1 FROM story_quests WHERE character_id = ? AND quest_id = ?').get(characterId, questId)) throw new GameError('ALREADY', '這個任務你已經接過了');
      const act = (this.g.db.prepare("SELECT COUNT(*) AS n FROM story_quests WHERE character_id = ? AND status IN ('active', 'ready')").get(characterId) as { n: number }).n;
      if (act >= this.g.cfg.quests.storyMaxActive) throw new GameError('TOO_MANY', `最多同時進行 ${this.g.cfg.quests.storyMaxActive} 個劇情任務`);
      this.g.db.prepare("INSERT INTO story_quests (character_id, quest_id, progress, status, accepted_at, done_at) VALUES (?, ?, 0, 'active', ?, NULL)").run(characterId, questId, this.g.now());
      this.refresh(characterId);
      return { ok: true };
    });
    return this.list(characterId);
  }

  claim(characterId: string, questId: string, choice?: string, key?: string) {
    const q = storyQuestById.get(questId);
    if (!q) throw new GameError('NOT_FOUND', '找不到這個任務', 404);
    const options = storyChoices[q.id] ?? [];
    const picked = options.find((c) => c.id === choice);
    if (options.length > 0 && !picked) throw new GameError('CHOICE_REQUIRED', '請先選擇要怎麼回報');
    const res = this.g.run(characterId, key, () => {
      this.refresh(characterId);
      const r = this.g.loadChar(characterId);
      this.g.requireInCity(r);
      let cell = null as ReturnType<typeof firstFreeCell>;
      if (q.rewards.item) {
        cell = firstFreeCell(this.g.bagCells(this.g.loadItems(characterId)), this.g.cfg);
        if (!cell) throw new GameError('BAG_FULL', '背包已滿,請先整理背包再領獎');
      }
      // 條件更新:只有 ready 才能領,同一個任務只會領到一次
      const upd = this.g.db.prepare("UPDATE story_quests SET status = 'claimed', choice = ? WHERE character_id = ? AND quest_id = ? AND status = 'ready'").run(picked?.id ?? null, characterId, questId);
      if (Number(upd.changes) !== 1) throw new GameError('NOT_READY', '這個任務還不能領獎');
      const rw = this.rewardsFor(q, r.level, picked?.id);
      this.g.award(characterId, { exp: rw.exp, gold: rw.gold, fame: rw.fame, jade: rw.jade });
      const contribution = this.g.addMerit(characterId, this.g.cfg.merit.storyQuest);
      this.g.events.emit({ type: 'StoryClaimed', characterId, questId, giver: q.giver });
      let item: Item | null = null;
      if (q.rewards.item && cell) {
        const lvl = this.g.loadChar(characterId).level;
        const rng = createRng(this.g.seedSource());
        const slotPool = itemTemplates.filter((t) => !t.unique);
        let pool = slotPool.filter((t) => itemAvailableAt(t, lvl));
        if (pool.length === 0) pool = slotPool.slice(-3);
        const template = rng.weighted(pool, (t) => t.weight);
        item = generateItem(rng, this.g.cfg, affixes, { id: randomUUID(), template, itemLevel: Math.min(Math.max(lvl, template.minLevel), template.maxLevel), rarity: q.rewards.item.rarity });
        this.g.insertItem(characterId, item, { location: 'bag', page: cell.page, cell: cell.cell });
      }
      this.g.addFeed('story', `${r.name}完成了「${q.title}」${picked ? `,選擇了「${picked.label}」` : ''},${figureById.get(q.giver)?.name ?? ''}向他道謝。`);
      return { item, reward: rw, contribution, epilogue: picked?.epilogue ?? q.epilogue };
    });
    return { ...res, story: this.list(characterId), character: this.g.getOverview(characterId) };
  }
}
