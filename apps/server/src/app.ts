import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { balance, figureById } from '@sgz/data';
import type { BalanceConfig } from '@sgz/core';
import { openDb, type Db } from './db';
import { GameError } from './errors';
import { Game } from './game';
import { ArenaService } from './arena';
import { ConsumableService } from './consumables';
import { QuestService } from './quests';
import { ShopService } from './shops';
import { TravelService } from './travel';
import { DungeonService } from './dungeons';
import { ForgeService } from './forge';
import { MercenaryService } from './mercenaries';
import { AchievementService } from './achievements';
import { AuctionService } from './auction';
import { GuildService } from './guild';
import { MailService } from './mail';
import { NpcService } from './npc';
import { ClassService } from './classes';
import { GuildWarService } from './guildwar';
import { CityLifeService } from './citylife';
import { CitySocialService } from './citysocial';
import { HistoryService } from './history';
import { StoryQuestService } from './storyquests';
import { CareService } from './care';
import { MeritService } from './merit';
import { BondService } from './bonds';
import { EncounterService } from './encounters';
import { ChronicleService } from './chronicle';
import { TraitService } from './traits';
import { RelationService } from './relations';
import { ApproachService } from './approaches';
import { ProspectService } from './prospects';
import { AssistService } from './assist';
import { CouncilService } from './council';
import { AmbitionService } from './ambition';
import { IntrigueService } from './intrigue';
import { StrategyService } from './strategy';
import { WarService } from './war';
import { MarketService } from './market';
import { TradeGuard } from './trade';
import { DailyService, JadeService, LeaderboardService } from './social';

export interface AppOptions {
  dbPath: string;
  config?: BalanceConfig;
  clock?: () => number;
  seedSource?: () => number;
  /** 前端建置輸出;存在才會提供靜態檔案 */
  webDist?: string;
  logger?: boolean;
  /** 對外開放時開啟:登入與註冊依來源 IP 限流。測試預設關閉。 */
  /** 開啟 NPC(江湖客)。伺服器入口預設開啟;測試預設關閉。 */
  npc?: boolean;
  /** 開啟見聞(行程、切磋、抵達時的機率小事)。伺服器入口預設開啟;測試預設關閉,免得機率獎勵干擾其他測試的精確數值。 */
  encounters?: boolean;
  /** 人物會不會主動來找玩家(來信、登門、求助)。測試預設關閉 */
  approaches?: boolean;
  authRateLimit?: { loginPerMinute: number; registerPerHour: number };
  /** 放在反向代理後面時設為 true,才會用 X-Forwarded-For 取得真實來源 IP */
  trustProxy?: boolean;
}

export interface BuiltApp {
  app: FastifyInstance;
  game: Game;
  db: Db;
  /** 兵法與招牌特技:把玩家變成隊伍戰鬥單位(測試用) */
  classes: ClassService;
  /** 拔擢(測試用) */
  prospects: ProspectService;
  /** 人物主動來往(測試用:直接讓某位人物來找玩家) */
  approaches: ApproachService;
  close: () => Promise<void>;
}

type Body = Record<string, unknown>;

export async function buildApp(opts: AppOptions): Promise<BuiltApp> {
  const db = openDb(opts.dbPath);
  const game = new Game({ db, config: opts.config ?? balance, clock: opts.clock, seedSource: opts.seedSource });
  const consumablesSvc = new ConsumableService(game);
  const travel = new TravelService(game);
  const shops = new ShopService(game, consumablesSvc);
  const questSvc = new QuestService(game);
  const arena = new ArenaService(game);
  const mercSvc = new MercenaryService(game);
  const classSvc = new ClassService(game, mercSvc);
  const dungeonSvc = new DungeonService(game, mercSvc, classSvc);
  const guildWar = new GuildWarService(game, classSvc);
  const forge = new ForgeService(game);
  const mail = new MailService(game);
  const guard = new TradeGuard(game);
  const strategy = new StrategyService(game);
  strategy.seed();
  const war = new WarService(game, strategy, mercSvc, classSvc);
  const intrigue = new IntrigueService(game, strategy);
  intrigue.seed();
  const history = new HistoryService(game);
  const story = new StoryQuestService(game);
  const care = new CareService(game, mercSvc);
  new MeritService(game);
  const chronicle = new ChronicleService(game);
  const bonds = new BondService(game, history);
  const traitSvc = new TraitService(game, bonds);
  const relations = new RelationService(game, history, bonds, strategy, mail);
  const approachSvc = new ApproachService(game, bonds, relations, opts.approaches === true);
  const assistSvc = new AssistService(game, bonds, classSvc);
  assistSvc.sworn = (c, f) => relations.isSworn(c, f);
  dungeonSvc.assist = assistSvc;
  classSvc.traits = traitSvc;
  const prospectSvc = new ProspectService(game, bonds);
  const council = new CouncilService(game);
  const ambition = new AmbitionService(game);
  council.ambitionBonus = (id, kind) => ambition.councilBonus(id, kind);
  classSvc.schools = prospectSvc;
  const encounterSvc = new EncounterService(game, history, bonds, opts.encounters === true);
  encounterSvc.prospects = prospectSvc;
  const citySocial = new CitySocialService(game, history, bonds, encounterSvc);
  const cityLife = new CityLifeService(game, strategy, citySocial, travel, history, story, bonds, encounterSvc, chronicle);
  const npc = opts.npc ? new NpcService(game, mail, strategy, war) : null;
  npc?.seed();
  const auction = new AuctionService(game, mail, guard);
  const market = new MarketService(game, mail, guard);
  const guild = new GuildService(game);
  const achieve = new AchievementService(game);
  const board = new LeaderboardService(game);
  const daily = new DailyService(game);
  const jade = new JadeService(game, consumablesSvc);
  const app = Fastify({ logger: opts.logger ?? false, trustProxy: opts.trustProxy ?? false });

  // 登入、註冊限流(固定視窗,記在記憶體裡;重啟會清空)
  if (opts.authRateLimit) {
    const lim = opts.authRateLimit;
    const hits = new Map<string, { n: number; resetAt: number }>();
    app.addHook('onRequest', async (req, reply) => {
      const path = req.url.split('?')[0];
      if (req.method !== 'POST' || (path !== '/api/auth/login' && path !== '/api/auth/register')) return;
      const reg = path === '/api/auth/register';
      const key = `${reg ? 'r' : 'l'}:${req.ip}`;
      const windowMs = reg ? 3_600_000 : 60_000;
      const max = reg ? lim.registerPerHour : lim.loginPerMinute;
      const now = Date.now();
      let h = hits.get(key);
      if (!h || h.resetAt <= now) {
        h = { n: 0, resetAt: now + windowMs };
        hits.set(key, h);
        if (hits.size > 10_000) for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
      }
      h.n++;
      if (h.n > max) {
        return reply.status(429).header('retry-after', String(Math.ceil((h.resetAt - now) / 1000))).send({ error: { code: 'RATE_LIMITED', message: '嘗試次數太多,請稍後再試' } });
      }
    });
  }

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof GameError) {
      return reply.status(err.status).send({ error: { code: err.code, message: err.message } });
    }
    const e = err as { statusCode?: number; message?: string };
    if (e.statusCode && e.statusCode < 500) {
      return reply.status(e.statusCode).send({ error: { code: 'BAD_REQUEST', message: '請求格式錯誤' } });
    }
    app.log.error(err);
    return reply.status(500).send({ error: { code: 'INTERNAL', message: '伺服器發生錯誤' } });
  });

  const token = (req: FastifyRequest): string | undefined => {
    const h = req.headers.authorization;
    return h?.startsWith('Bearer ') ? h.slice(7) : undefined;
  };
  const charId = (req: FastifyRequest): string => {
    const id = game.requireCharacterId(game.authenticate(token(req)));
    npc?.maybeTick();
    history.maybeTick();
    return id;
  };
  const idem = (req: FastifyRequest): string | undefined => {
    const k = req.headers['idempotency-key'];
    return typeof k === 'string' && k.length > 0 && k.length <= 100 ? k : undefined;
  };
  const body = (req: FastifyRequest): Body => (req.body && typeof req.body === 'object' ? (req.body as Body) : {});

  // ---- 公開資料
  app.get('/api/health', async () => ({ ok: true, time: game.now() }));

  // ---- 帳號
  app.post('/api/auth/register', async (req) => game.register(String(body(req).username ?? ''), String(body(req).password ?? '')));
  app.post('/api/auth/login', async (req) => game.login(String(body(req).username ?? ''), String(body(req).password ?? '')));
  app.post('/api/auth/logout', async (req) => {
    const t = token(req);
    if (t) game.logout(t);
    return { ok: true };
  });
  app.get('/api/session', async (req) => {
    const accountId = game.authenticate(token(req));
    const id = game.characterIdOf(accountId);
    return { hasCharacter: !!id };
  });

  // ---- 角色
  app.post('/api/character', async (req) => {
    const accountId = game.authenticate(token(req));
    const b = body(req);
    return game.createCharacter(accountId, { name: String(b.name ?? ''), gender: String(b.gender ?? ''), avatar: Number(b.avatar) });
  });
  app.get('/api/character', async (req) => game.getOverview(charId(req)));
  app.post('/api/character/train', async (req) => game.train(charId(req), String(body(req).attr ?? ''), idem(req)));

  // ---- 出征與戰報
  app.get('/api/expedition', async (req) => game.getExpedition(charId(req)));
  app.post('/api/expedition/fight', async (req) => game.fight(charId(req), String(body(req).enemyId ?? ''), idem(req)));
  app.get('/api/battles', async (req) => ({ battles: game.listBattles(charId(req)) }));
  app.get('/api/battles/:id', async (req) => game.getBattle(charId(req), (req.params as { id: string }).id));

  // ---- 世界與馬廄
  app.get('/api/world', async (req) => travel.getWorld(charId(req)));
  app.post('/api/world/home', async (req) => travel.setHome(charId(req), idem(req)));
  app.post('/api/world/travel', async (req) => travel.travel(charId(req), String(body(req).cityId ?? ''), idem(req)));

  // ---- 商店
  app.get('/api/shops/:merchant', async (req) => shops.getShop(charId(req), (req.params as { merchant: string }).merchant));
  app.post('/api/shops/:merchant/buy', async (req) => {
    const b = body(req);
    const merchant = (req.params as { merchant: string }).merchant;
    if (merchant === 'alchemist') return shops.buyConsumable(charId(req), String(b.kind ?? ''), Number(b.count ?? 1), idem(req));
    return shops.buyItem(charId(req), merchant, String(b.itemId ?? ''), idem(req));
  });

  // ---- 任務(酒館)
  app.get('/api/quests', async (req) => questSvc.list(charId(req)));
  app.post('/api/quests/:id/accept', async (req) => questSvc.accept(charId(req), (req.params as { id: string }).id, idem(req)));
  app.post('/api/quests/:id/claim', async (req) => questSvc.claim(charId(req), (req.params as { id: string }).id, idem(req)));

  // ---- 比武擂台
  app.get('/api/arena', async (req) => arena.getArena(charId(req)));
  app.post('/api/arena/challenge', async (req) => arena.challenge(charId(req), String(body(req).rivalId ?? ''), idem(req)));

  // ---- 道具
  app.get('/api/items', async (req) => consumablesSvc.list(charId(req)));
  app.post('/api/items/use', async (req) => consumablesSvc.use(charId(req), String(body(req).kind ?? ''), idem(req)));

  // ---- 部將
  app.get('/api/mercenaries', async (req) => mercSvc.list(charId(req)));
  app.post('/api/mercenaries/hire', async (req) => mercSvc.hire(charId(req), String(body(req).candidateId ?? ''), idem(req)));
  app.post('/api/mercenaries/dismiss', async (req) => mercSvc.dismiss(charId(req), String(body(req).mercId ?? ''), idem(req)));
  app.post('/api/mercenaries/train', async (req) => mercSvc.train(charId(req), String(body(req).mercId ?? ''), idem(req)));
  app.post('/api/mercenaries/priority', async (req) => mercSvc.setPriority(charId(req), String(body(req).mercId ?? ''), String(body(req).priority ?? ''), idem(req)));
  app.post('/api/mercenaries/equip', async (req) => mercSvc.equip(charId(req), String(body(req).mercId ?? ''), String(body(req).itemId ?? ''), idem(req)));
  app.post('/api/mercenaries/unequip', async (req) => mercSvc.unequip(charId(req), String(body(req).mercId ?? ''), String(body(req).slot ?? ''), idem(req)));

  // ---- 關隘
  app.get('/api/dungeons', async (req) => dungeonSvc.list(charId(req)));
  app.post('/api/dungeons/enter', async (req) => {
    const b = body(req);
    const ids = Array.isArray(b.mercIds) ? b.mercIds.map(String) : [];
    const assist = typeof b.assistFigureId === 'string' && b.assistFigureId ? b.assistFigureId : undefined;
    return dungeonSvc.enter(charId(req), String(b.dungeonId ?? ''), ids, String(b.priority ?? 'weakest'), Number(b.tier ?? 0), idem(req), assist, b.trial === true);
  });
  app.post('/api/dungeons/fight', async (req) => dungeonSvc.fight(charId(req), idem(req)));
  app.post('/api/dungeons/abandon', async (req) => dungeonSvc.abandon(charId(req), idem(req)));

  // ---- 鍛造
  app.get('/api/forge', async (req) => forge.state(charId(req)));
  app.post('/api/forge/preview', async (req) => {
    const b = body(req);
    return { gained: forge.previewDismantle(charId(req), Array.isArray(b.itemIds) ? b.itemIds.map(String) : []) };
  });
  app.post('/api/forge/dismantle', async (req) => {
    const b = body(req);
    return forge.dismantle(charId(req), Array.isArray(b.itemIds) ? b.itemIds.map(String) : [], idem(req));
  });
  app.post('/api/forge/craft', async (req) => forge.craft(charId(req), String(body(req).recipeId ?? ''), idem(req)));
  app.get('/api/forge/refine/:itemId', async (req) => forge.refinePreview(charId(req), (req.params as { itemId: string }).itemId));
  app.post('/api/forge/refine', async (req) => forge.refine(charId(req), String(body(req).itemId ?? ''), idem(req)));

  // ---- 郵箱
  app.get('/api/market', async (req) => {
    const q = req.query as Record<string, string>;
    return market.browse(charId(req), q.kind, q.sort, Number(q.offset ?? 0));
  });
  app.get('/api/market/mine', async (req) => market.mine(charId(req)));
  app.post('/api/market', async (req) => market.create(charId(req), String(body(req).kind ?? ''), Number(body(req).qty), Number(body(req).price), idem(req)));
  app.post('/api/market/:id/buy', async (req) => market.buy(charId(req), (req.params as { id: string }).id, idem(req)));
  app.post('/api/market/:id/cancel', async (req) => market.cancel(charId(req), (req.params as { id: string }).id, idem(req)));
  // ---- 天下:大地圖、勢力、內政、戰爭
  app.get('/api/map', async (req) => {
    const id = charId(req);
    return game.run(id, undefined, () => {
      war.settleDue();
      return strategy.worldMap(id, war.pending().map((w) => ({ id: w.id, from: w.from_city, to: w.target_city, attacker: w.attacker, resolvesAt: w.resolves_at })));
    });
  });
  app.get('/api/hall', async (req) => {
    const id = charId(req);
    return game.run(id, undefined, () => {
      war.settleDue();
      return strategy.hall(id);
    });
  });
  // 志向
  app.get('/api/ambition', async (req) => ambition.view(charId(req)));
  app.post('/api/ambition/choose', async (req) => ambition.choose(charId(req), String(body(req).path ?? ''), idem(req)));
  app.post('/api/ambition/claim', async (req) => ambition.claim(charId(req), idem(req)));
  // 目標總表:志向(長期)、評定(這幾天)、接下來可以做的事(現在)
  app.get('/api/goals', async (req) => {
    const id = charId(req);
    const a = ambition.view(id);
    const c = council.view(id);
    return {
      serverTime: game.now(),
      ambition: a.current,
      council: { lord: c.lord.name, endsAt: c.period.endsAt, favor: c.favor.value, term: c.term, proposals: c.proposals.length, unseen: c.unseen },
      approaches: approachSvc.pending(id),
      hints: hintsFor(id).filter((h) => h.id !== 'ambition' && h.id !== 'council'),
    };
  });
  // 評定
  app.get('/api/council', async (req) => council.view(charId(req)));
  app.post('/api/council/take', async (req) => council.take(charId(req), String(body(req).missionId ?? ''), String(body(req).pledge ?? ''), idem(req)));
  app.post('/api/council/report', async (req) => council.report(charId(req), idem(req)));
  app.post('/api/council/reroll', async (req) => council.reroll(charId(req), idem(req)));
  app.post('/api/council/ack', async (req) => council.ack(charId(req)));
  app.post('/api/hall/join', async (req) => strategy.join(charId(req), idem(req)));
  app.post('/api/hall/leave', async (req) => strategy.leave(charId(req), idem(req)));
  app.post('/api/hall/salary', async (req) => strategy.salary(charId(req), idem(req)));
  app.post('/api/hall/command', async (req) => strategy.command(charId(req), String(body(req).command ?? ''), body(req).amount === undefined ? undefined : Number(body(req).amount), idem(req)));
  app.get('/api/wars', async (req) => war.view(charId(req)));
  app.post('/api/wars/declare', async (req) => war.declare(charId(req), String(body(req).from ?? ''), String(body(req).target ?? ''), idem(req)));
  app.post('/api/wars/:id/fight', async (req) => {
    const b = body(req);
    const ids = Array.isArray(b.mercIds) ? b.mercIds.map(String) : [];
    return war.fight(charId(req), (req.params as { id: string }).id, ids, String(b.priority ?? 'weakest'), idem(req));
  });
  // ---- 兵法:職業、技能、戰術
  app.get('/api/skills', async (req) => classSvc.view(charId(req)));
  app.post('/api/skills/class', async (req) => classSvc.chooseClass(charId(req), String(body(req).classId ?? ''), idem(req)));
  app.post('/api/skills/learn', async (req) => classSvc.learn(charId(req), String(body(req).skillId ?? ''), idem(req)));
  app.post('/api/skills/respec', async (req) => classSvc.respec(charId(req), idem(req)));
  app.post('/api/skills/tactics', async (req) => classSvc.setTactics(charId(req), String(body(req).kind ?? ''), String(body(req).ownerId ?? ''), body(req).rules, idem(req)));
  app.post('/api/skills/tactics/reset', async (req) => classSvc.resetTactics(charId(req), String(body(req).kind ?? ''), String(body(req).ownerId ?? ''), idem(req)));
  app.get('/api/guild/war', async (req) => guildWar.view(charId(req)));
  app.post('/api/guild/war/team', async (req) => guildWar.setTeam(charId(req), Array.isArray(body(req).memberIds) ? (body(req).memberIds as unknown[]).map(String) : [], idem(req)));
  app.post('/api/guild/war/challenge', async (req) => guildWar.challenge(charId(req), String(body(req).guildId ?? ''), idem(req)));
  app.get('/api/guild/wars/:id', async (req) => guildWar.report(charId(req), (req.params as { id: string }).id));
  app.get('/api/city', async (req) => cityLife.view(charId(req)));
  app.get('/api/city/care', async (req) => care.view(charId(req)));
  app.post('/api/city/care/clinic', async (req) => care.clinic(charId(req), Number(body(req).pct), idem(req)));
  app.post('/api/city/care/party', async (req) => care.clinicParty(charId(req), Number(body(req).pct), idem(req)));
  app.post('/api/city/care/inn', async (req) => care.inn(charId(req), idem(req)));
  app.post('/api/city/activity', async (req) => cityLife.start(charId(req), String(body(req).kind ?? ''), Number(body(req).hours), idem(req)));
  app.post('/api/city/activity/claim', async (req) => cityLife.claim(charId(req), idem(req)));
  app.post('/api/city/activity/cancel', async (req) => cityLife.cancel(charId(req), idem(req)));
  app.post('/api/city/chat', async (req) => {
    citySocial.say(charId(req), String(body(req).text ?? ''), idem(req));
    return cityLife.view(charId(req));
  });
  app.post('/api/city/companion/invite', async (req) => {
    citySocial.invite(charId(req), String(body(req).targetId ?? ''), idem(req));
    return cityLife.view(charId(req));
  });
  app.post('/api/city/companion/respond', async (req) => {
    citySocial.respond(charId(req), String(body(req).fromId ?? ''), body(req).accept === true, idem(req));
    return cityLife.view(charId(req));
  });
  app.post('/api/city/companion/dissolve', async (req) => {
    citySocial.dissolve(charId(req), idem(req));
    return cityLife.view(charId(req));
  });
  app.post('/api/city/spar', async (req) => {
    const r = citySocial.spar(charId(req), String(body(req).target ?? ''), (c) => cityLife.npcHere(c), idem(req));
    return { ...r, city: cityLife.view(charId(req)), character: game.getOverview(charId(req)) };
  });
  app.get('/api/story', async (req) => story.list(charId(req)));
  app.post('/api/story/:id/accept', async (req) => story.accept(charId(req), (req.params as { id: string }).id, idem(req)));
  app.post('/api/story/:id/claim', async (req) => story.claim(charId(req), (req.params as { id: string }).id, ((req.body ?? {}) as { choice?: string }).choice, idem(req)));
  app.get('/api/history', async (req) => {
    charId(req);
    return { ...history.view(), chronicle: chronicle.list() };
  });
  app.get('/api/history/figures/:id', async (req) => {
    const id = charId(req);
    const f = history.figure((req.params as { id: string }).id);
    const def = figureById.get(f.id);
    // 還沒登場的人不顯示交情(也不會有)
    const known = def && f.status !== 'unborn';
    return { ...f, bond: known ? bonds.state(id, def) : null, trait: known ? traitSvc.ofFigure(id, def.id) : null };
  });
  const bondsView = (id: string) => {
    const v = bonds.list(id);
    const pupils = prospectSvc.pupilCounts(id);
    const rel = relations.view(id, v.figures.map((f) => f.id));
    const { figures: perFigure, ...relRest } = rel;
    return { ...v, figures: v.figures.map((f) => ({ ...f, trait: traitSvc.ofFigure(id, f.id), pupils: pupils.get(f.id) ?? 0, rel: perFigure[f.id] ?? null })), traits: traitSvc.view(id), relations: relRest, approaches: approachSvc.view(id) };
  };
  // 人物主動來往:回應一件事、把結果標成看過
  app.post('/api/approaches/:id/choose', async (req) => {
    const chosen = approachSvc.choose(charId(req), (req.params as { id: string }).id, String(body(req).option ?? ''), idem(req));
    return { chosen, bonds: bondsView(charId(req)), character: game.getOverview(charId(req)) };
  });
  app.post('/api/approaches/ack', async (req) => {
    approachSvc.ack(charId(req), idem(req));
    return { bonds: bondsView(charId(req)) };
  });
  // 人物事件:拜訪、結義、宿敵
  app.post('/api/relations/visit', async (req) => {
    const b = body(req);
    const visit = relations.visit(charId(req), String(b.figureId ?? ''), String(b.kind ?? ''), idem(req));
    return { visit, bonds: bondsView(charId(req)), character: game.getOverview(charId(req)) };
  });
  app.post('/api/relations/swear', async (req) => {
    const sworn = relations.swear(charId(req), String(body(req).figureId ?? ''), idem(req));
    return { sworn, bonds: bondsView(charId(req)), character: game.getOverview(charId(req)) };
  });
  app.post('/api/relations/rival', async (req) => {
    const declared = relations.declare(charId(req), String(body(req).figureId ?? ''), idem(req));
    return { declared, bonds: bondsView(charId(req)) };
  });
  app.post('/api/relations/duel', async (req) => {
    const duel = relations.duel(charId(req), idem(req));
    return { duel, battle: game.getBattle(charId(req), duel.battleId), character: game.getOverview(charId(req)) };
  });
  app.post('/api/relations/abandon', async (req) => {
    const abandoned = relations.abandon(charId(req), idem(req));
    return { abandoned, bonds: bondsView(charId(req)), character: game.getOverview(charId(req)) };
  });
  app.get('/api/bonds', async (req) => bondsView(charId(req)));

  /**
   * 下一步建議:把各系統「現在可以做、但容易漏掉」的事整理成一張清單,給總覽頁顯示。
   * 只讀資料、不改任何東西;每一條附上要去的頁面。最多回傳 HINT_MAX 條,前面的比較急。
   */
  const HINT_MAX = 6;
  const hintsFor = (id: string): Array<{ id: string; text: string; link: string }> => {
    const out: Array<{ id: string; text: string; link: string }> = [];
    const add = (hid: string, text: string, link: string) => out.push({ id: hid, text, link });
    const me = game.getOverview(id);
    const ah = ambition.hint(id);
    if (ah) add('ambition', ah.text, '#/ambition');
    const ch = council.hint(id);
    if (ch) add('council', ch.text, '#/council');
    if (me.dailyAvailable) add('daily', '今天還沒簽到。', '#/overview');
    const pros = prospectSvc.view(id);
    const ready = pros.prospects.filter((x) => x.status === 'training' && x.ready);
    if (ready.length > 0) add('prospect_ready', `門生「${ready[0]!.name}」學成了,可以出師。`, '#/mercenaries');
    const waiting = pros.prospects.filter((x) => x.status === 'found');
    if (waiting.length > 0 && !pros.prospects.some((x) => x.status === 'training')) add('prospect_found', `有 ${waiting.length} 名可造之材還沒開始培養。`, '#/mercenaries');
    const sq = story.list(id).quests.filter((q) => q.state === 'ready');
    if (sq.length > 0) add('story_ready', `劇情任務「${sq[0]!.title}」可以回報領獎。`, '#/story');
    const tq = questSvc.list(id).quests.filter((q) => q.state === 'ready');
    if (tq.length > 0) add('quest_ready', `酒館任務「${tq[0]!.title}」可以回去領獎。`, '#/tavern');
    const un = achieve.list(id).unclaimed;
    if (un > 0) add('achievements', `有 ${un} 個成就可以領獎。`, '#/achievements');
    const ap = approachSvc.pending(id);
    if (ap.open > 0) add('approach', ap.open > 1 ? `${ap.first},另外還有 ${ap.open - 1} 件事等你回應。` : `${ap.first},等你回應。`, '#/bonds');
    else if (ap.unseen > 0) add('approach_result', `你答應別人的事有了結果(${ap.unseen} 件)。`, '#/bonds');
    for (const h of relations.hints(id)) add(h.id, h.text, h.link);
    if (me.mailCount > 0) add('mail', `郵箱有 ${me.mailCount} 封信還沒領。`, '#/mailbox');
    const cls = classSvc.view(id);
    if (!cls.class && cls.classes.some((c) => c.tier === 0 && c.canChoose)) add('class', '你可以選擇本職了,選了才能學技能。', '#/skills');
    else if (cls.class && cls.classes.some((c) => c.tier === 1 && c.canChoose)) add('class_up', '你可以轉職成進階職業了。', '#/skills');
    if (cls.class && cls.points.left > 0) add('skill_points', `還有 ${cls.points.left} 點技能點沒有用。`, '#/skills');
    const bv = bondsView(id);
    const teach = bv.figures.filter((f) => f.trait?.canLearn);
    if (teach.length > 0) add('learn', `可以向${teach[0]!.name}拜師,學「${teach[0]!.trait!.name}」。`, '#/bonds');
    const emptySlot = bv.traits.slots.some((x) => x.open && !x.traitId);
    if (emptySlot && bv.traits.learned.some((t) => t.slot === null)) add('trait_slot', '有空的特技槽,而且你有學過但沒裝上的特技。', '#/bonds');
    const dg = dungeonSvc.list(id);
    const free = dg.assists.filter((x) => x.busyUntil === 0);
    if (!dg.run && free.length > 0) add('assist', `${free[0]!.name}有空,闖關隘時可以請他助陣。`, '#/dungeons');
    const fresh = dg.dungeons.filter((d) => !d.locked && d.completions === 0 && d.attempts === 0);
    if (!dg.run && fresh.length > 0) add('dungeon_new', `關隘「${fresh.at(-1)!.name}」已經開放,你還沒去過。`, '#/dungeons');
    const fs = daily.firsts(id);
    if (!fs.win.done && fs.win.jade > 0) add('first_win', `今天第一場勝利(出征、擂台、關隘、參戰都算)會多 ${fs.win.jade} 玉石。`, '#/expedition');
    if (me.faction && !fs.gov.done && fs.gov.jade > 0) add('first_gov', `今天第一道內政指令會多 ${fs.gov.jade} 玉石。`, '#/hall');
    if (me.points.action.current >= me.points.action.max) add('ap_full', '行動力滿了,再不用就浪費了。', '#/expedition');
    return out.slice(0, HINT_MAX);
  };
  app.get('/api/hints', async (req) => ({ hints: hintsFor(charId(req)) }));
  app.get('/api/prospects', async (req) => prospectSvc.view(charId(req)));
  app.post('/api/prospects/:id/train', async (req) => {
    const b = body(req);
    const mentor = b.mentorId === null || b.mentorId === undefined || b.mentorId === '' ? null : String(b.mentorId);
    return prospectSvc.train(charId(req), (req.params as { id: string }).id, String(b.role ?? ''), mentor, idem(req));
  });
  app.post('/api/prospects/:id/finish', async (req) => {
    const r = prospectSvc.finish(charId(req), (req.params as { id: string }).id, idem(req));
    return { ...r, mercenaries: mercSvc.list(charId(req)) };
  });
  app.post('/api/prospects/:id/dismiss', async (req) => prospectSvc.dismiss(charId(req), (req.params as { id: string }).id, idem(req)));
  app.post('/api/traits/learn', async (req) => {
    const r = traitSvc.learn(charId(req), String(body(req).figureId ?? ''), idem(req));
    return { ...r, bonds: bondsView(charId(req)) };
  });
  app.post('/api/traits/equip', async (req) => {
    const b = body(req);
    traitSvc.equip(charId(req), Number(b.slot), b.traitId === null || b.traitId === undefined || b.traitId === '' ? null : String(b.traitId), idem(req));
    return { bonds: bondsView(charId(req)) };
  });
  app.get('/api/intrigue', async (req) => intrigue.view(charId(req)));
  app.post('/api/intrigue/intel', async (req) => intrigue.intel(charId(req), String(body(req).cityId ?? ''), idem(req)));
  app.post('/api/intrigue/scheme', async (req) => intrigue.scheme(charId(req), String(body(req).kind ?? ''), String(body(req).cityId ?? ''), idem(req)));
  app.post('/api/intrigue/poach', async (req) => intrigue.poach(charId(req), String(body(req).officerId ?? ''), idem(req)));
  app.get('/api/feed', async (req) => {
    charId(req);
    return game.recentFeed(Number((req.query as Record<string, string>).limit ?? 12));
  });
  app.get('/api/mail', async (req) => mail.list(charId(req)));
  app.post('/api/mail/claim', async (req) => mail.claim(charId(req), String(body(req).mailId ?? ''), idem(req)));
  app.post('/api/mail/claim-all', async (req) => mail.claimAll(charId(req), idem(req)));

  // ---- 拍賣
  app.get('/api/auctions', async (req) => {
    const q = req.query as Record<string, string | undefined>;
    return auction.browse(charId(req), {
      slot: q.slot,
      rarity: q.rarity,
      minLevel: q.minLevel !== undefined && q.minLevel !== '' ? Number(q.minLevel) : undefined,
      maxLevel: q.maxLevel !== undefined && q.maxLevel !== '' ? Number(q.maxLevel) : undefined,
      sort: q.sort as never,
      offset: q.offset !== undefined ? Number(q.offset) : 0,
    });
  });
  app.get('/api/auctions/mine', async (req) => auction.mine(charId(req)));
  app.post('/api/auctions', async (req) => {
    const b = body(req);
    return auction.create(charId(req), { itemId: String(b.itemId ?? ''), startPrice: Number(b.startPrice), buyoutPrice: b.buyoutPrice === undefined || b.buyoutPrice === null || b.buyoutPrice === '' ? null : Number(b.buyoutPrice), hours: Number(b.hours) }, idem(req));
  });
  app.post('/api/auctions/:id/bid', async (req) => auction.bid(charId(req), (req.params as { id: string }).id, Number(body(req).amount), idem(req)));
  app.post('/api/auctions/:id/cancel', async (req) => auction.cancel(charId(req), (req.params as { id: string }).id, idem(req)));

  // ---- 小隊
  app.get('/api/guilds', async (req) => guild.list(charId(req), String((req.query as Record<string, string>).q ?? '')));
  app.get('/api/guild', async (req) => guild.mine(charId(req)));
  app.post('/api/guild/create', async (req) => guild.create(charId(req), String(body(req).name ?? ''), idem(req)));
  app.post('/api/guild/join', async (req) => guild.join(charId(req), String(body(req).guildId ?? ''), idem(req)));
  app.post('/api/guild/leave', async (req) => guild.leave(charId(req), idem(req)));
  app.post('/api/guild/disband', async (req) => guild.disband(charId(req), idem(req)));
  app.post('/api/guild/kick', async (req) => guild.kick(charId(req), String(body(req).targetId ?? ''), idem(req)));
  app.post('/api/guild/role', async (req) => guild.setRole(charId(req), String(body(req).targetId ?? ''), String(body(req).role ?? ''), idem(req)));
  app.post('/api/guild/transfer', async (req) => guild.transfer(charId(req), String(body(req).targetId ?? ''), idem(req)));
  app.post('/api/guild/donate', async (req) => guild.donate(charId(req), Number(body(req).amount), idem(req)));
  app.post('/api/guild/notice', async (req) => guild.setNotice(charId(req), String(body(req).text ?? ''), idem(req)));
  app.post('/api/guild/post', async (req) => guild.post(charId(req), String(body(req).text ?? ''), idem(req)));

  // ---- 成就、排行榜、簽到與活動、玉石商人
  app.get('/api/achievements', async (req) => achieve.list(charId(req)));
  app.post('/api/achievements/claim', async (req) => achieve.claim(charId(req), String(body(req).id ?? ''), idem(req)));
  app.get('/api/leaderboard/:board', async (req) => board.top(charId(req), (req.params as { board: string }).board));
  app.get('/api/daily', async (req) => daily.state(charId(req)));
  app.post('/api/daily/claim', async (req) => daily.claim(charId(req), idem(req)));
  app.get('/api/jade', async (req) => jade.list(charId(req)));
  app.post('/api/jade/buy', async (req) => jade.buy(charId(req), String(body(req).skuId ?? ''), { name: String(body(req).name ?? '') }, idem(req)));

  // ---- 背包
  app.get('/api/inventory', async (req) => game.getInventory(charId(req)));
  app.post('/api/inventory/equip', async (req) => game.equip(charId(req), String(body(req).itemId ?? ''), idem(req)));
  app.post('/api/inventory/unequip', async (req) => game.unequip(charId(req), String(body(req).slot ?? ''), idem(req)));
  app.post('/api/inventory/move', async (req) => {
    const b = body(req);
    return game.moveItem(charId(req), String(b.itemId ?? ''), { page: Number(b.page), cell: Number(b.cell) }, idem(req));
  });
  app.post('/api/inventory/sell', async (req) => game.sell(charId(req), String(body(req).itemId ?? ''), idem(req)));

  // ---- 前端靜態檔
  const dist = opts.webDist ? resolve(opts.webDist) : undefined;
  if (dist && existsSync(dist)) {
    await app.register(fastifyStatic, { root: dist });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.status(404).send({ error: { code: 'NOT_FOUND', message: '找不到' } });
      return reply.sendFile('index.html');
    });
  }

  await app.ready();
  return {
    app,
    game,
    db,
    classes: classSvc,
    prospects: prospectSvc, approaches: approachSvc,
    close: async () => {
      await app.close();
      db.close();
    },
  };
}
