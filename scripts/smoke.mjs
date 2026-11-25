// 端對端冒煙測試:啟動真正的伺服器程序(含已建置的網頁),用 HTTP 走一遍主要流程。
// 用法:npm run build && npm run smoke
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const root = resolve(import.meta.dirname, '..');
if (!existsSync(join(root, 'apps/web/dist/index.html'))) {
  console.error('找不到 apps/web/dist,請先執行 npm run build');
  process.exit(1);
}
const dir = mkdtempSync(join(tmpdir(), 'sgz-smoke-'));
const dbPath = join(dir, 'smoke.sqlite');
const port = 3200 + Math.floor(Math.random() * 500);
const base = `http://127.0.0.1:${port}`;

const server = spawn('npm', ['run', 'start'], { cwd: root, shell: true, env: { ...process.env, PORT: String(port), DB_PATH: dbPath, GAME_SPEED: '5', HOST: '127.0.0.1' }, stdio: 'ignore' });
const stop = () => {
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { stdio: 'ignore' });
    else server.kill('SIGTERM');
  } catch {}
};

let passed = 0;
const check = (name, cond, extra = '') => {
  if (!cond) throw new Error(`✗ ${name} ${extra}`);
  passed++;
  console.log(`✓ ${name}`);
};
const call = async (token, method, url, body) => {
  const res = await fetch(base + url, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(method === 'POST' ? { 'idempotency-key': crypto.randomUUID() } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null, text };
};

async function waitUp() {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(base + '/')).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('伺服器沒有啟動');
}

try {
  await waitUp();
  const page = await fetch(base + '/');
  check('首頁可以載入', page.ok && (await page.text()).includes('<div id="root">'));

  const mk = async (u, name) => {
    const r = await call(null, 'POST', '/api/auth/register', { username: u, password: 'secret123' });
    check(`註冊 ${u}`, r.status === 200 && !!r.json.token);
    const c = await call(r.json.token, 'POST', '/api/character', { name, gender: 'male', avatar: 2 });
    check(`建立武將 ${name}`, c.status === 200);
    return { token: r.json.token, id: c.json.id };
  };
  const a = await mk('smoke_a', '甲士一號');
  const b = await mk('smoke_b', '乙士二號');

  // 出征
  const ex = (await call(a.token, 'GET', '/api/expedition')).json;
  const enemy = ex.regions.find((r) => !r.locked).enemies[0];
  const f = await call(a.token, 'POST', '/api/expedition/fight', { enemyId: enemy.id });
  check('出征一場戰鬥並有戰報', f.status === 200 && f.json.battle.rounds.length > 0);

  // 簽到
  const gold0 = (await call(a.token, 'GET', '/api/character')).json.gold;
  const d = await call(a.token, 'POST', '/api/auto');
  check('每日簽到(自動)', d.status === 200 && d.json.notices.some((n) => n.startsWith('每日簽到')) && d.json.character.gold > gold0);
  const d2 = await call(a.token, 'POST', '/api/auto');
  check('同一天不會再簽到', d2.status === 200 && !d2.json.notices.some((n) => n.startsWith('每日簽到')) && d2.json.character.gold === d.json.character.gold);

  // 用資料庫補點資源(只改測試資料庫),其餘全部走 HTTP
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA busy_timeout = 5000');
  db.prepare('UPDATE characters SET gold = 500000, level = 12').run();
  db.prepare("INSERT INTO materials (character_id, kind, count) VALUES (?, 'iron', 40) ON CONFLICT(character_id, kind) DO UPDATE SET count = 40").run(a.id);
  db.close();

  // 市集
  const ml = await call(a.token, 'POST', '/api/market', { kind: 'iron', qty: 20, price: 800 });
  check('市集上架', ml.status === 200);
  const lid = (await call(b.token, 'GET', '/api/market')).json.listings.find((l) => l.sellerName === '甲士一號').id;
  const buy = await call(b.token, 'POST', `/api/market/${lid}/buy`);
  check('市集購買', buy.status === 200 && buy.json.character.materials.iron === 20);

  // 商店買東西 → 拍賣
  const shop = (await call(a.token, 'GET', '/api/shops/weaponsmith')).json;
  const first = shop.items[0];
  const bought = await call(a.token, 'POST', '/api/shops/weaponsmith/buy', { itemId: first.item.id });
  check('商店購買裝備', bought.status === 200);
  const inv = (await call(a.token, 'GET', '/api/inventory')).json;
  const au = await call(a.token, 'POST', '/api/auctions', { itemId: inv.bag[0].item.id, startPrice: 500, buyoutPrice: 2000, hours: 12 });
  check('拍賣上架', au.status === 200);
  const aid = (await call(b.token, 'GET', '/api/auctions')).json.auctions.find((x) => x.sellerName === '甲士一號').id;
  const bid = await call(b.token, 'POST', `/api/auctions/${aid}/bid`, { amount: 2000 });
  check('拍賣直購', bid.status === 200 && bid.json.bought === true);
  const mailA = (await call(a.token, 'GET', '/api/mail')).json.mails;
  check('賣家郵箱收到成交金幣', mailA.some((m) => m.kind === 'gold'));
  const claim = await call(a.token, 'POST', '/api/mail/claim-all');
  check('全部領取', claim.status === 200 && claim.json.mail.mails.length === 0);
  const mailB = (await call(b.token, 'GET', '/api/mail')).json.mails;
  check('買家郵箱收到物品', mailB.some((m) => m.kind === 'item'));
  check('買家領取物品', (await call(b.token, 'POST', '/api/mail/claim-all')).status === 200);

  // 公會
  const gc = await call(a.token, 'POST', '/api/guild/create', { name: '冒煙義軍' });
  check('創立公會', gc.status === 200 && gc.json.guild.name === '冒煙義軍');
  const gid = (await call(b.token, 'GET', '/api/guilds')).json.guilds[0].id;
  check('加入公會', (await call(b.token, 'POST', '/api/guild/join', { guildId: gid })).status === 200);
  check('捐獻', (await call(b.token, 'POST', '/api/guild/donate', { amount: 1000 })).status === 200);

  // 排行榜與成就
  const lb = (await call(a.token, 'GET', '/api/leaderboard/level')).json;
  check('排行榜有兩名玩家(另有 NPC)', lb.entries.filter((e) => !e.npc).length === 2 && lb.entries.some((e) => e.npc));
  const ach = (await call(a.token, 'GET', '/api/achievements')).json;
  check('成就列表', ach.total > 20);

  // 天下:大地圖、仕官、內政、戰爭清單、謀略
  const map = await call(a.token, 'GET', '/api/map');
  check('大地圖有 21 座城與 6 個勢力', map.status === 200 && map.json.cities.length === 21 && map.json.factions.length === 6);
  const join = await call(a.token, 'POST', '/api/hall/join');
  check('仕官', join.status === 200 && join.json.hall.member?.factionId === 'jing');
  const cmd = await call(a.token, 'POST', '/api/hall/command', { command: 'agri' });
  check('內政指令:農業', cmd.status === 200 && cmd.json.result.contribution > 0);
  check('剛仕官領不到薪俸', (await call(a.token, 'POST', '/api/hall/salary')).status === 400);
  check('戰事清單可以讀取', (await call(a.token, 'GET', '/api/wars')).status === 200);
  check('謀略頁可以讀取(含可挖角的武將)', (await call(a.token, 'GET', '/api/intrigue')).json.officers.length >= 1);

  // 兵法:職業、技能、戰術;公會戰
  const sk0 = await call(a.token, 'GET', '/api/skills');
  check('兵法頁可以讀取(15 個職業)', sk0.status === 200 && sk0.json.classes.length === 15 && sk0.json.class === null);
  const cls = await call(a.token, 'POST', '/api/skills/class', { classId: 'wu' });
  check('選擇本職', cls.status === 200 && cls.json.skills.class.id === 'wu');
  check('學習技能', (await call(a.token, 'POST', '/api/skills/learn', { skillId: 'w1' })).status === 200);
  check('自訂戰術', (await call(a.token, 'POST', '/api/skills/tactics', { kind: 'char', ownerId: '', rules: [{ cond: 'always', value: 0, skill: 'w1' }] })).status === 200);
  const gw = await call(a.token, 'GET', '/api/guild/war');
  check('公會戰頁可以讀取,有 NPC 公會', gw.status === 200 && gw.json.rivals.some((r) => r.npc));
  check('設定公會戰戰隊', (await call(a.token, 'POST', '/api/guild/war/team', { memberIds: [a.id] })).status === 200);
  const npcGuild = gw.json.rivals.find((r) => r.npc);
  const war = await call(a.token, 'POST', '/api/guild/war/challenge', { guildId: npcGuild.id });
  check('挑戰 NPC 公會並留下戰報', war.status === 200 && war.json.war.rounds.length > 0);

  // 後來加的系統:市集參考價、奇策、五座關隘與助陣名單、名將錄與拔擢、三國人生的成就
  const ref = (await call(b.token, 'GET', '/api/market')).json.reference;
  check('市集有參考價(公道價與最近成交)', ref?.iron?.fair > 0 && ref.iron.recentCount >= 1 && ref.iron.recent > 0);
  const alch = (await call(a.token, 'GET', '/api/shops/alchemist')).json;
  check('藥鋪有三種奇策', ['boon_exp', 'boon_gold', 'boon_drop'].every((k) => alch.consumables.some((c) => c.kind === k)));
  check('買奇策', (await call(a.token, 'POST', '/api/shops/alchemist/buy', { kind: 'boon_exp', count: 1 })).status === 200);
  const boon = await call(a.token, 'POST', '/api/items/use', { kind: 'boon_exp' });
  check('用奇策後總覽列出效果', boon.status === 200 && boon.json.character.effects.some((e) => e.attr === 'boon_exp'));
  const dg = (await call(a.token, 'GET', '/api/dungeons')).json;
  check('關隘有五座,並附助陣名單與規則', dg.dungeons.length === 5 && Array.isArray(dg.assists) && dg.assistRules?.cooldownDays > 0);
  check('沒有交情的名將請不動', (await call(a.token, 'POST', '/api/dungeons/enter', { dungeonId: 'cao_tomb', tier: 0, assistFigureId: 'luzhi' })).status >= 400);
  const bonds = await call(a.token, 'GET', '/api/bonds');
  check('名將錄可以讀取(含特技槽)', bonds.status === 200 && Array.isArray(bonds.json.traits?.slots));
  const pros = await call(a.token, 'GET', '/api/prospects');
  check('拔擢可以讀取(含見聞的發現機率)', pros.status === 200 && pros.json.rules.find.encounter > 0);
  const lifeAch = (await call(a.token, 'GET', '/api/achievements')).json.achievements;
  check('成就包含三國人生的項目', ['trait_1', 'pupil_1', 'close_1', 'assist_1', 'dungeon_all'].every((id) => lifeAch.some((x) => x.id === id)));
  const bl = await call(a.token, 'GET', '/api/battles');
  check('戰報清單可以讀取', bl.status === 200 && bl.json.battles.length >= 1);

  // 評定:有差事可挑,領命後有進行中的差事
  const cv = await call(a.token, 'GET', '/api/council');
  check('評定可以讀取,有差事可挑', cv.status === 200 && (cv.json.term || cv.json.proposals.length >= 2));
  if (!cv.json.term) {
    const tk = await call(a.token, 'POST', '/api/council/take', { missionId: cv.json.proposals[0].id, pledge: 'safe' });
    check('評定可以領命', tk.status === 200 && tk.json.council.term?.status === 'active');
  }

  // 志向與目標總表
  const am = await call(a.token, 'POST', '/api/ambition/choose', { path: 'valor' });
  check('可以立下志向', am.status === 200 && am.json.ambition.current?.id === 'valor');
  const goals = await call(a.token, 'GET', '/api/goals');
  check('目標總表可以讀取(志向、評定、提示)', goals.status === 200 && goals.json.ambition?.id === 'valor' && !!goals.json.council && Array.isArray(goals.json.hints));

  // NPC:世界有人氣,傳聞可以讀,NPC 不能登入
  const feed = await call(a.token, 'GET', '/api/feed');
  check('江湖傳聞可以讀取', feed.status === 200 && Array.isArray(feed.json.feed));
  check('NPC 不能登入', (await call(null, 'POST', '/api/auth/login', { username: 'npc_1', password: 'secret123' })).status === 401);

  // 重啟後資料還在(持久化)
  stop();
  await new Promise((r) => setTimeout(r, 1500));
  const again = spawn('npm', ['run', 'start'], { cwd: root, shell: true, env: { ...process.env, PORT: String(port), DB_PATH: dbPath, GAME_SPEED: '5', HOST: '127.0.0.1' }, stdio: 'ignore' });
  server.pid = again.pid;
  await waitUp();
  const me = await call(a.token, 'GET', '/api/character');
  check('重啟後登入狀態與角色還在', me.status === 200 && me.json.guild?.name === '冒煙義軍');
  console.log(`\n全部通過:${passed} 項`);
} catch (e) {
  console.error(String(e instanceof Error ? e.message : e));
  process.exitCode = 1;
} finally {
  stop();
  await new Promise((r) => setTimeout(r, 1000));
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {}
}
