import { ROLE_NAMES, npcSays } from '@sgz/core';
import {
  CAMP_COLORS,
  CAMP_NAMES,
  activeEras,
  factionById,
  cities,
  eventsUpTo,
  factions,
  figureActive,
  figureById,
  figureCamp,
  figureCity,
  figures,
  historyEvents,
  nextEvent,
  storyAftermath,
  storyQuests,
  ym,
  type FigureDef,
  type HistoryEvent,
} from '@sgz/data';
import { transaction } from './db';
import { GameError } from './errors';
import type { Game } from './game';

type Row = Record<string, any>;
const cityName = (id: string): string => cities.find((c) => c.id === id)?.name ?? id;

/**
 * 歷史:一條沿著遊戲日曆前進的時間軸。
 * 歷史人物(figures)的登場、退場、所在城與所屬勢力,以及歷史大事、君主與勢力名,全都由「現在的遊戲日期」推算,
 * 不需要排程器也不需要寫資料庫;只有「大事發生時在傳聞裡播報一次」需要記住上次播到哪(meta.history_ym)。
 */
export class HistoryService {
  constructor(private readonly g: Game) {}

  private now() {
    const d = this.g.date();
    return { year: d.year, month: d.month };
  }

  /** 此刻登場中的歷史人物。 */
  activeFigures(): FigureDef[] {
    const n = this.now();
    return figures.filter((d) => figureActive(d, n));
  }

  /** 此刻在某座城的歷史人物。 */
  figuresAt(cityId: string): FigureDef[] {
    const y = this.now().year;
    return this.activeFigures().filter((d) => figureCity(d, y) === cityId);
  }

  /** 人物近來在做什麼:最近兩年內參與的大事,否則就是坐鎮所在城。 */
  doing(d: FigureDef): string {
    const n = this.now();
    const t = ym(n.year, n.month);
    const recent = eventsUpTo(n)
      .filter((e) => e.actors.includes(d.id) && t - ym(e.year, e.month) <= 24)
      .at(-1);
    return recent ? `近來忙於「${recent.title}」` : `坐鎮${cityName(figureCity(d, n.year))}`;
  }

  /** 此刻說的話(依名字與時間決定)。 */
  says(d: FigureDef): string {
    const n = this.now();
    const hours = (n.year * 12 + n.month) * 30 * 24;
    return npcSays(d.id, hours, d.lines, this.g.cfg);
  }

  private card(d: FigureDef) {
    const n = this.now();
    const camp = figureCamp(d, n.year);
    const city = figureCity(d, n.year);
    return {
      id: d.id,
      name: d.name,
      courtesy: d.courtesy,
      role: d.role,
      roleName: ROLE_NAMES[d.role],
      level: d.level,
      grade: d.grade,
      camp,
      campName: CAMP_NAMES[camp],
      campColor: CAMP_COLORS[camp],
      city,
      cityName: cityName(city),
      doing: this.doing(d),
    };
  }

  private eventView(e: HistoryEvent) {
    return { id: e.id, year: e.year, month: e.month, title: e.title, text: e.text, actors: e.actors.map((id) => ({ id, name: figureById.get(id)?.name ?? id })), era: e.era ? { name: e.era.name, goldMult: e.era.goldMult, expMult: e.era.expMult, dropMult: e.era.dropMult, months: e.era.months } : null };
  }

  /** 到下一件大事還要多少真實毫秒。 */
  private msUntil(targetYm: number): number {
    const n = this.now();
    const d = this.g.date();
    const months = targetYm - ym(n.year, n.month);
    const hoursPerDay = this.g.cfg.calendar.realHoursPerGameDay / Math.max(0.0001, this.g.cfg.gameSpeed);
    const daysLeftInMonth = 30 - d.day + 1;
    return Math.max(0, ((months - 1) * 30 + daysLeftInMonth) * hoursPerDay * 3_600_000);
  }

  /** 史書:現在的日期、進行中的時代、已發生的大事、登場的人物。 */
  view() {
    const n = this.now();
    const t = ym(n.year, n.month);
    const next = nextEvent(n);
    const eras = activeEras(n).map((e) => ({ id: e.id, name: e.buff.name, goldMult: e.buff.goldMult, expMult: e.buff.expMult, dropMult: e.buff.dropMult, msLeft: this.msUntil(e.endsYm), factions: (e.buff.factions ?? []).map((id) => ({ id, name: factionById.get(id)?.name ?? id })) }));
    const past = eventsUpTo(n).slice(-40).reverse().map((e) => this.eventView(e));
    const active = this.activeFigures().map((d) => this.card(d));
    const camps = (['wei', 'shu', 'wu', 'qun'] as const).map((c) => ({ id: c, name: CAMP_NAMES[c], color: CAMP_COLORS[c], members: active.filter((x) => x.camp === c).length }));
    return {
      serverTime: this.g.now(),
      date: this.g.date(),
      eras,
      events: past,
      total: historyEvents.length,
      done: eventsUpTo(n).length,
      next: next ? { year: next.year, month: next.month, inMs: this.msUntil(ym(next.year, next.month)), monthsAway: ym(next.year, next.month) - t } : null,
      camps,
      figures: active.sort((a, b) => b.level - a.level),
      factions: factions.map((f) => ({ id: f.id, name: this.g.factionName(f.id), lord: this.g.factionLord(f.id), color: f.color })),
    };
  }

  /** 某位人物的詳情:簡介、生卒、現況、參與過的大事。 */
  figure(id: string) {
    const d = figureById.get(id);
    if (!d) throw new GameError('NOT_FOUND', '查無此人', 404);
    const n = this.now();
    const active = figureActive(d, n);
    const t = ym(n.year, n.month);
    const started = t >= ym(d.debut, 1);
    const status = !started ? 'unborn' : active ? 'active' : 'gone';
    return {
      id: d.id,
      name: d.name,
      courtesy: d.courtesy,
      gender: d.gender,
      birth: d.birth,
      death: d.death,
      bio: d.bio,
      role: d.role,
      roleName: ROLE_NAMES[d.role],
      level: d.level,
      grade: d.grade,
      status,
      // 還沒登場的人不洩漏他的去向;退場的人只留下紀錄
      card: active ? this.card(d) : null,
      says: active ? this.says(d) : null,
      events: eventsUpTo(n)
        .filter((e) => e.actors.includes(d.id))
        .reverse()
        .map((e) => ({ id: e.id, year: e.year, month: e.month, title: e.title })),
    };
  }

  /** 大事發生時在傳聞裡播報一次。第一次啟動只補播最近 6 個遊戲月內的大事,不洗版。 */
  maybeTick(): void {
    try {
      const n = this.now();
      const cur = ym(n.year, n.month);
      const row = this.g.db.prepare("SELECT value FROM meta WHERE key = 'history_ym'").get() as Row | undefined;
      const last = row ? Number(row.value) : cur - 6;
      if (row && last >= cur) return;
      transaction(this.g.db, () => {
        for (const e of historyEvents) {
          const t = ym(e.year, e.month);
          if (t > last && t <= cur) this.g.addFeed('history', `【${e.year}年${e.month}月】${e.title}:${e.text.length > 60 ? `${e.text.slice(0, 58)}…` : e.text}`);
        }
        // 劇情任務期限一到,不論有沒有玩家參與,NPC 都依劇本把事情完成
        for (const q of storyQuests) {
          const ev = historyEvents.find((e) => e.id === q.eventId);
          if (!ev) continue;
          const end = ym(ev.year, ev.month) + q.windowMonths;
          const aft = storyAftermath[q.id];
          if (aft && end > last && end <= cur) this.g.addFeed('history', `【劇情】${q.title}:${aft}`);
        }
        this.g.db.prepare("INSERT INTO meta (key, value) VALUES ('history_ym', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(String(cur));
      });
    } catch (e) {
      console.error('history tick failed', e);
    }
  }
}
