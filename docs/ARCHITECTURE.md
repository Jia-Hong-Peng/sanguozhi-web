# 技術架構

版本:0.3(階段 1–13 已實作;階段 8 以後的結構見 §19)。

## 1. 技術選型

repo 目前是空的,沒有既有架構需要遵循,所以採用需求文件建議的 TypeScript 技術棧:

| 層 | 選擇 | 理由 |
|---|---|---|
| 前端 | React + TypeScript + Vite | 元件化,適合背包、戰報等複雜介面 |
| 後端 | Node.js + TypeScript + Fastify | 與前端共用型別與遊戲核心 |
| 資料庫 | SQLite,使用 Node 內建的 `node:sqlite` | 零設定、零原生相依套件,支援交易。需要 Node 22.5 以上(實測 24) |
| 資料存取 | 手寫 SQL + 自己的版本化遷移(`schema_migrations` 表) | 階段 1 只有 6 張表,不需要 ORM;`node:sqlite` 目前是實驗性功能,啟動時會有警告 |
| 測試 | Vitest(單元 + 以 `app.inject` 打 API 的整合測試) | Playwright 端對端測試尚未加入,階段 1 的端對端流程是用瀏覽器手動走過一次 |
| 樣式 | CSS Modules | 不引入大型 UI 套件,方便做復古介面 |

> **與 0.1 版規劃的差異:** 原本寫 Prisma 與 Playwright,實作時改成 `node:sqlite` 與純 Vitest,理由見上表。如果之後要換成 PostgreSQL,資料存取集中在 `apps/server/src/db.ts` 與 `game.ts`,範圍有限。

注意:三國誌NET 是 Perl CGI + 純文字檔,`profile.html` 所屬專案是 ASP.NET。這兩個都只作設計參考,不沿用程式碼或技術。如果你想用 .NET,這一份要重寫。

## 2. 分層

```text
表現層(React)
   ↓ HTTP / JSON
應用服務(Fastify routes + services)
   ↓
遊戲領域(純 TypeScript,無 I/O)
   ↓
持久層(Prisma + SQLite)
```

規則:

- **領域層不依賴任何框架、資料庫、時間或亂數。** 時間與亂數都由外面傳入。
- UI 不放遊戲規則;UI 只顯示伺服器回傳的結果。
- 會改資料的服務呼叫在單一資料庫交易中完成。
- 客戶端不能決定結果。戰鬥、掉落、獎勵、計時都在伺服器算。

## 3. 目錄結構

```text
/
├── apps/
│   ├── web/                 React 前端
│   └── server/              Fastify 後端、版本化遷移(`db.ts`,沒有使用 ORM)
├── packages/
│   ├── game-core/           領域層(純函式):戰鬥、屬性、裝備產生、獎勵、背包格子、計時
│   └── game-data/           內容與平衡:balance.ts、items.ts(範本與詞綴)、world.ts(城池與敵人)
├── tools/
│   └── simulate/            戰鬥與成長模擬
├── scripts/                 dev.mjs(同時啟動前後端)、clean.mjs(刪除資料夾)
└── docs/
```

階段 1 的實際模組:`game-core` 有 `attributes`、`progression`、`timers`、`combat`、`report`、`equipment`、`enemies`、`inventory`;`apps/server` 有 `db.ts`(遷移與交易)、`game.ts`(所有遊戲動作)、`app.ts`(Fastify 路由);`apps/web` 有 `Layout`、`pages/`、`components/`。下面「建議模組」是長期目標,尚未全部建立。

長期目標的 `game-core` 模組:

```text
character/  attributes/  combat/  equipment/  inventory/
expedition/  world/  dungeon/  mercenaries/  arena/
quests/  merchants/  crafting/  economy/  progression/  timers/  events/
```

`game-data` 內容檔(JSON 或 TS 常數,啟動時驗證格式):

```text
balance.json        公式係數、上限、倍率
world/cities.json   城池、相鄰關係、解鎖等級、商店設定
enemies/*.json      敵人
items/*.json        裝備範本、前綴、後綴
quests/*.json       任務
dungeons/*.json     關隘
```

## 4. 資料模型(摘要)

| 表 | 重點欄位 |
|---|---|
| Account | id, username, passwordHash |
| Character | id, accountId, name, level, exp, gold, jade, fame, hp, cityId, 各屬性基本值, 點數與其結算時間 |
| ItemInstance | id, characterId, templateId, 稀有度, 前後綴, **全部已擲出的數值(JSON)**, 位置(背包頁/格 或 裝備欄), 版本 |
| Battle | id(唯一), characterId, 對手, 種子, 戰報(JSON), 結果, 獎勵, 已結算旗標 |
| Quest | id, characterId, templateId, 進度, 狀態(進行中/可領/已領) |
| MerchantStock | id, characterId, merchantId, 內容, 下次刷新時間 |
| Cooldown | characterId, key, 到期時間 |
| Travel | characterId, 目的城池, 到達時間 |
| Event(可選) | 事件紀錄,供除錯 |
| ArenaRival | 擂台 NPC 對手資料 |

重點:

- `ItemInstance` 的數值在產生時寫入,之後只讀。
- `Battle.id` 唯一,用來擋重複結算。
- 時間類欄位都存絕對時間戳,不存「剩餘秒數」。

## 5. 一致性與防作弊

| 風險 | 做法 |
|---|---|
| 金幣變負 | 扣款用條件更新(`gold >= cost`),失敗則整筆回滾 |
| 重複領獎 | 狀態轉換用條件更新(`WHERE status='可領'`),影響筆數為 0 就拒絕 |
| 物品複製 | 物品唯一 ID + 所有權檢查 + 樂觀鎖版本號 |
| 同時請求 | 單角色操作序列化(資料庫交易 + 版本檢查),冪等鍵 |
| 重複送出 | 每個會改資料的請求帶客戶端產生的冪等鍵 |
| 客戶端偽造 | 伺服器重算一切,不信任客戶端傳來的數值 |

SQLite 寫入本身是序列化的,但要寫成能換資料庫仍正確的形式。

## 6. 戰鬥引擎介面

```ts
type CombatInput = {
  seed: number;
  attacker: Combatant;
  defender: Combatant;
  config: CombatConfig;
};

type CombatResult = {
  winner: 'attacker' | 'defender';
  rounds: RoundEvent[];
  finalHp: { attacker: number; defender: number };
};

function runCombat(input: CombatInput): CombatResult;
```

- 內部用以種子初始化的偽隨機數產生器(例如 mulberry32)。
- 隊伍戰鬥(關隘)擴充成 `Combatant[]` 與目標選擇策略,單挑是隊伍戰鬥的特例。
- 獎勵由 `RewardService` 另外根據結果與敵人資料計算,並在交易中套用。

## 7. API 草案

| 路徑 | 說明 |
|---|---|
| `POST /auth/register`、`/auth/login` | 帳號 |
| `GET /character` | 角色總覽(含有效屬性與計時器) |
| `POST /character/train` | 訓練屬性 |
| `GET /world/cities`、`POST /world/travel` | 城池與移動 |
| `GET /expedition/regions`、`POST /expedition/fight` | 出征 |
| `GET /battles`、`GET /battles/:id` | 戰報 |
| `GET /inventory`、`POST /inventory/equip`、`/unequip`、`/sell` | 背包 |
| `GET /merchants/:id`、`POST /merchants/:id/buy` | 商店 |
| `GET /quests`、`POST /quests/:id/accept`、`/claim` | 任務 |
| `POST /arena/challenge` | 擂台 |

每個回應都帶伺服器時間,客戶端依此校正倒數計時。

## 8. 前端

- 版面:頁首(統計列與日期)、左側選單、主要內容區,沿用參考截圖的資訊結構。
- 狀態管理以伺服器資料為準,用請求快取(例如 TanStack Query),不在客戶端重算遊戲結果。
- 所有文字經一個 i18n 檔案集中,預設繁體中文(台灣)。
- 圖片素材放 `apps/web/public/assets`,只使用原創或有授權的素材。
- 響應式:桌面為主,窄螢幕選單收合。

## 9. 測試策略

| 類型 | 內容 |
|---|---|
| 單元 | 公式、訓練費用、有效屬性、裝備產生、任務進度、點數回復 |
| 引擎 | 固定種子可重現、40 回合內結束、傷害為有限正整數 |
| 整合 | 交易:金幣不為負、獎勵不重複、任務不重複領、背包容量、併發購買 |
| 持久 | 重啟伺服器後資料仍在 |
| 端對端 | 建角 → 出征 → 看戰報 → 穿裝備 → 訓練 → 再戰 → 完成任務 → 重新整理後進度仍在 |
| 模擬 | `tools/simulate` 跑數千場,檢查 BALANCING 驗收標準 |

## 10. 實作順序

階段 1 的建議順序(每一步都可獨立驗證):

1. 專案骨架(monorepo、型別檢查、測試、lint)
2. `game-core`:屬性、有效值、訓練費用、經驗曲線(含測試)
3. `game-core`:戰鬥引擎與種子測試
4. `game-data`:第一批敵人、裝備範本
5. 資料庫 schema、帳號、建角
6. 出征服務(含獎勵結算交易)與戰報
7. 裝備產生、背包、穿脫
8. 訓練服務
9. 前端:角色頁、出征、戰報、背包、訓練道場
10. 端對端測試與模擬工具

## 11. 限制與假設

- 單人存檔式遊戲,每個帳號一名武將。不做即時多人。
- 任務、商店、擂台、副本會逐階段加入,階段 1 的資料模型要預留。
- 沒有排程器:所有計時都在讀取時補算,不依賴背景工作。
- 在 Windows、Node 24、專案路徑含中文時,`fs.rmSync`(包括 Vite 的 `emptyOutDir`)會讓 Node 程序直接當機。所以建置前改用 `scripts/clean.mjs` 以系統指令清除 `dist`,並把 `emptyOutDir` 關掉。
- 部署方式(本機、雲端)尚未決定。

## 12. 階段 2 的結構

### 服務拆分

`apps/server/src/game.ts` 的 `Game` 類別保留角色、出征、背包、訓練與所有共用的底層(`run` 交易包裝、`liveState`、`award` 發獎、`cityState` 旅行狀態、事件匯流排)。新功能是獨立的服務,各自持有一個 `Game`:

| 檔案 | 責任 |
|---|---|
| `travel.ts` | 馬廄:城池圖、費用、旅行 |
| `shops.ts` | 四種商人、庫存產生與刷新、購買 |
| `consumables.ts` | 道具數量、使用、限時效果 |
| `quests.ts` | 任務清單、接、領獎;訂閱事件更新進度 |
| `arena.ts` | 擂台名次、挑戰、冷卻 |
| `events.ts` | 同步事件匯流排(在發出事件的同一個交易內處理) |

### 資料庫(遷移 2)

`characters` 加了 `travel_to`、`travel_arrives_at`、`arena_rank`、`arena_ready_at`;新表 `merchant_stock`(每角色每城每商人一份)、`quests`、`consumables`、`effects`。

### 核心與資料

- `game-core` 新增:`priceFor` / `itemPrice` / `generateStock`(商店)、`consumables.ts`(回復量、增益量、價格、有效中的暫時加成)、`world.ts`(BFS 跳數、旅行費用與時間、冷卻、官職)。
- `game-data` 新增:`quests.ts`、`arena.ts`、`consumables.ts`;`world.ts` 擴充成 6 座城與 19 種敵人;`items.ts` 擴充高階範本。
- 所有新數值都在 `balance.ts` 的 `shop`、`consumables`、`travel`、`arena`、`quests` 區塊。

### 新增 API

| 路徑 | 說明 |
|---|---|
| `GET /api/world`、`POST /api/world/travel` | 城池與旅行 |
| `GET /api/shops/:merchant`、`POST /api/shops/:merchant/buy` | 商店(`weaponsmith` / `armorsmith` / `general` / `alchemist`) |
| `GET /api/quests`、`POST /api/quests/:id/accept`、`/claim` | 任務 |
| `GET /api/arena`、`POST /api/arena/challenge` | 擂台 |
| `GET /api/items`、`POST /api/items/use` | 道具 |

### 一致性

- 商店購買、任務領獎、擂台冷卻、道具使用全部用條件式 `UPDATE`(例如 `WHERE gold >= ?`、`WHERE status = 'ready'`、`WHERE count >= 1`),影響筆數不是 1 就整筆回滾。
- 所有會改資料的請求照樣支援冪等鍵。

## 13. 階段 3 的結構

### 新增服務

| 檔案 | 責任 |
|---|---|
| `mercenaries.ts` | 部將名冊、招募候選人、訓練、裝備、攻擊優先順序 |
| `dungeons.ts` | 進入、逐關戰鬥、放棄;進行中的關隘存進資料庫 |
| `forge.ts` | 拆解、鍛造、精煉、預覽 |

`Game` 多了:材料(`getMaterials` / `addMaterials` / `spendMaterials`)、關隘點數、`getBattle` 同時支援單挑與隊伍戰報。

### 核心(`game-core`)

- `party.ts`:`runPartyCombat`(隊伍戰鬥)、`describePartyRounds`(戰報文字)、`buildEnemyUnit`、`toPartyUnit`。`combat.ts` 抽出 `resolveAttack`,單挑與隊伍共用。
- `mercenary.ts`:職位係數、`buildMercenaryUnit`(基礎 + 裝備)、招募與訓練費用、部將經驗。
- `crafting.ts`:拆解產出、配方成本、鍛造稀有度、精煉(機率、成本、`applyRefine` 純函式)、材料掉落。
- `Item` 多了選用欄位 `refine`;`ItemTemplate` 多了 `unique`(神器),`itemAvailableAt` 對神器一律回傳 false,所以所有一般池自動排除神器。

### 資料庫(遷移 3)

- **重建 `items` 表**:`location` 允許 `merc`,加 `merc_id`,並用部分唯一索引保證一個部將每個欄位只有一件裝備。遷移裡用「建新表、複製、刪舊表、改名、重建索引」,階段 1、2 的資料完整保留(有測試)。
- 新表:`mercenaries`、`recruit_pool`、`materials`、`dungeon_progress`、`dungeon_runs`。`characters` 加 `dungeon_points`、`dungeon_points_updated_at`。

### 新增 API

| 路徑 | 說明 |
|---|---|
| `GET /api/mercenaries`、`POST .../hire`、`dismiss`、`train`、`priority`、`equip`、`unequip` | 部將 |
| `GET /api/dungeons`、`POST .../enter`、`fight`、`abandon` | 關隘 |
| `GET /api/forge`、`POST .../preview`、`dismantle`、`craft`、`refine`、`GET /api/forge/refine/:itemId` | 鍛造 |

### 重播(冪等)的語意

會改資料的請求用冪等鍵重複送出時,回傳的是第一次的**結果內容**(例如拆解得到的材料、鍛造出的物品),不是重新計算。實作時把這些內容放進 `run()` 的回傳值裡一起存起來。

### 工具

`tools/simulate` 拆成 `lib.ts`(貪心玩家與共用函式)、`simulate.ts`(一般戰鬥驗收)與 `dungeons.ts`(關隘驗收,`npm run dungeons`)。

## 14. 階段 4 的結構

### 新模組
- `game-core/src/social.ts`:拍賣、公會、簽到、活動的純函式(最低加價、手續費、反狙擊、公會等級與加成、簽到獎勵、活動倍率)。
- `game-data/src/social.ts`:成就、季節活動、玉石商品。
- `server/src/`:`mail.ts`、`auction.ts`、`guild.ts`、`achievements.ts`、`social.ts`(排行榜、簽到、玉石商人)。

### 資料庫(migration 4)
- `characters` 新增 `roster_bonus`、`daily_last_at`、`daily_streak`、`daily_best`;`mercenaries` 新增 `grade`。
- 新表:`mailbox`、`auctions`、`guilds`、`guild_members`、`guild_messages`、`achievements`。

### 多玩家一致性
- 所有同時競爭的地方都用條件式更新:出價(`WHERE current_bid < ?` 與狀態)、領信(`WHERE claimed_at IS NULL`)、簽到、玉石與金幣扣款。
- 拍賣採託管:上架時物品離開背包,出價時金幣先扣;所以結算只是搬移,不會憑空產生。
- **延遲結算**:`AuctionService.settleDue` 在任何拍賣或郵箱請求前跑,沒有排程器,伺服器重啟也不會漏結算。
- 單一伺服器、共用一個 SQLite 檔案;交易序列化。水平擴充需要換資料庫。

### API
`/api/mail`、`/api/auctions`(瀏覽、`/mine`、上架、`/:id/bid`、`/:id/cancel`)、`/api/guilds`、`/api/guild/*`、`/api/achievements`、`/api/leaderboard/:board`、`/api/daily`、`/api/jade`。

### 測試
`phase4.test.ts` 有 39 個測試,包含多玩家的拍賣(搶標、反狙擊、直購、流標、託管退款)、公會權限、郵箱的背包已滿情況、成就補算、簽到的重複送出,以及冪等重播。`social.test.ts` 測純函式。

## 15. 階段 5 的結構

- **migration 5**:`dungeon_progress.tier_cleared`、`dungeon_runs.tier`、`market_listings`、`trade_log`。
- **`market.ts`**:`MarketService`。材料託管、購買使用條件更新(`WHERE status = 'active'`)並與付款在同一交易,任何一步失敗整筆回滾。
- **`trade.ts`**:`TradeGuard`,拍賣與市集共用的成交次數限制。拍賣在成交時寫入 `trade_log`,出價時檢查。
- **關隘**:`enter` 多一個 `tier` 參數,`fight` 用 `balance.dungeon.tiers[tier]` 乘上敵人強度與獎勵。
- **端對端冒煙測試**:`npm run build && npm run smoke` 會啟動真正的伺服器程序,用 HTTP 走一遍註冊、出征、簽到、市集、商店、拍賣、郵箱、公會、排行榜,最後重啟伺服器確認資料還在(38 項檢查)。沒有用 Playwright,因為不想為此多一個瀏覽器依賴;畫面本身仍靠手動在瀏覽器檢查。
- `phase5.test.ts`:15 個測試(市集、防洗錢、難度階級、migration)。

## 16. NPC 的結構

- **migration 6**:`characters.is_npc`、`world_feed`。NPC 也有 `accounts` 列,但 `salt` 與 `pass_hash` 是空字串,`login` 看到空雜湊直接拒絕。
- **`game-core/src/npc.ts`**:純函式(等級成長、出價上限、上架價格、輪數)。**`game-data/src/npcs.ts`**:名冊、NPC 公會、留言與傳聞用語。`balance.npc` 是所有數字。
- **`server/src/npc.ts`**:`NpcService`。`seed()` 啟動時建立(可重複呼叫);`maybeTick()` 由 `charId()` 在每個已登入請求呼叫,用 `meta.npc_tick_at` 判斷要不要動,補算輪數有上限,整輪在一個交易裡,出錯只記錄、不影響真人的請求。
- **對既有系統的改動**:拍賣結算時不寄信給 NPC、NPC 得標改寫傳聞;`TradeGuard` 與市集的成交次數限制不套用在 NPC 賣家;排行榜、公會成員、拍賣與市集的回傳多一個 `npc` 欄位。
- **開關**:`AppOptions.npc`(測試預設關閉,伺服器入口預設開啟,環境變數 `NPC=0` 關閉)。
- **測試**:`phase6.test.ts`(25 個),涵蓋建立與重啟、不能登入、排行榜與公會、NPC 拍賣與市集的價格上限、退款、補算上限、傳聞。

## 17. 天下的結構(階段 6)

- **migration 7**:`characters` 多 `gov_points`、`gov_points_updated_at`、`faction_left_at`;新表 `city_state`(城池動態)、`faction_members`、`wars`、`war_fights`、`intel`、`intrigue_cd`、`officers`。靜態資料(城、勢力、武將)在 game-data,**動態狀態在資料庫**。
- **`game-core/src/strategy.ts`**:純函式(指令增量、徵兵、城池自然變化、官階與薪俸、戰力與戰爭結算、追趕機制、謀略與挖角機率)。數字全在 `balance.strategy`。
- **`server/src/strategy.ts`**(`StrategyService`):城池補算(`settle`)、大地圖(準確度依偵察與勢力而定)、官府、仕官、薪俸、內政指令。
- **`server/src/war.ts`**(`WarService`):宣戰、延遲結算(`settleDue`)、參戰、NPC 勢力的決定(`aiConsider`)。
- **`server/src/intrigue.ts`**(`IntrigueService`):情報、謀略、挖角。
- **延遲結算**:戰爭在**任何**相關請求(地圖、官府、戰事、參戰、NPC tick)前先 `settleDue`。結算用條件更新(`WHERE status = 'pending'`)保證只結算一次。
- **一致性**:政務點數用條件更新;挖角用 `WHERE city_id = ? AND available_at <= ?` 保證一位武將只被一個人挖走;薪俸從府庫條件扣款。
- **NPC**:`NpcService.cityRound` 每輪讓城池自己建設、徵兵,並讓各勢力機率性出兵。沒有開 NPC 時勢力靜止。
- **新野開局**屬荊襄府;玩家的出生地沒有改。
- **測試**:`phase7.test.ts`(35 個)、`strategy.test.ts`(13 個)、`data.test.ts` 的地圖測試。

## 18. 兵法與公會戰的結構(階段 7)

- **migration 8**:`characters.class_id`、`learned_skills`、`tactic_sets`(戰術存成一份 JSON)。**migration 9**:`guilds` 的戰績與冷卻欄位、`guild_war_team`、`guild_wars`。
- **`game-core/src/skills.ts`**:技能型別(`SkillDef`)、戰術條件與格式整理(`normalizeTactic`)、氣力與技能點公式、預設戰術產生(`defaultTactics`)。
- **`game-core/src/party.ts`**:隊伍引擎加上氣力、冷卻、增益 / 減益、持續傷害與治療、暈眩、嘲諷與戰術判斷。**`PartyUnit` 沒有 `tactics` 的單位走原本的路徑**,亂數消耗順序完全相同,所以舊的戰鬥結果不變(測試:有沒有給技能表,結果 `toEqual`)。新增的亂數只在有技能的單位身上才會被消耗。
- **`game-data/src/skills.ts`**:15 個職業、46 個技能、技能樹與部將技能順序。
- **`server/src/classes.ts`**(`ClassService`):選職業 / 轉職、學技能、洗點、戰術存取,以及 `playerUnit` / `mercUnit` 把職業、被動、氣力、技能與戰術套到戰鬥單位上。關隘、戰場、公會戰都從這裡取得單位。
- **`server/src/guildwar.ts`**(`GuildWarService`):戰隊、挑戰、獎勵、戰報。成員的單位在挑戰當下即時組出來(現在的裝備與技能),NPC 公會用替身。**同一個冪等鍵只打一場**。
- **工具**:`tools/simulate/src/skilled.ts`(貪心學技能的模擬單位)、`guildwar.ts`。
- **測試**:`skills.test.ts`(29 個,含資料完整性、引擎行為、與舊行為相同)、`phase8.test.ts`(17 個)、`phase9.test.ts`(14 個)。

## 19. 階段 8–13 的結構(城內、歷史、劇情任務、醫館)

- **遷移**:10 = `characters.act_*`(城內行程);11 = `city_messages`、`companions`、`companion_invites`、`spars`;12 = `home_city`、`home_set_at`、`travel_log`;13 = `story_quests`;14 = `story_quests.choice`;15 = `characters.inn_at`;16 = 行動力合併(三種點數併入 `exp_points`);17 = `guilds.faction_id`(小隊效力於勢力)。目前最新版本 17。
- **推算而不儲存**:江湖客的位置(`npcSpot`)、歷史人物的登場、位置、勢力與台詞、君主與勢力名、時代加成,全部由「現在的遊戲日期」算出,不寫資料庫、不需要排程。只有 `meta.history_ym` 記錄播報到哪個年月,讓大事與劇情結果只在傳聞播報一次。
- **日曆**:`balance.calendar`(起始年 170、現實 0.25 小時 = 遊戲 1 天,再除以 `GAME_SPEED`);`Game.date()`、`Game.factionName()`、`Game.factionLord()` 取得當下的日期與歷史上的名稱。
- **資料(`game-data`)**:`history.ts`(歷史人物、大事、君主與名稱時間軸)、`storyquests.ts`(24 個劇情任務、分支選擇 `storyChoices`、自動推進結果 `storyAftermath`)、`quests.ts`(任務型別)。數值在 `balance.city`、`balance.care`、`balance.quests.storyMaxActive`。
- **純函式(`game-core/src/citylife.ts`)**:行程獎勵、`npcSpot`、`npcSays`、切磋對手縮放(`sparOpponent`)。
- **服務(`apps/server/src`)**:`citylife.ts`(城內名冊與行程)、`citysocial.ts`(聊天、結伴、切磋)、`travel.ts`(行程日誌、家)、`history.ts`(史書、人物、大事播報)、`storyquests.ts`(劇情任務、分支、任務鏈)、`care.ts`(醫館與客棧)、`merit.ts`(戰功:訂閱戰鬥事件累積官階貢獻)。劇情任務的進度沿用事件匯流排(`EventBus`)與 `quests.ts` 的 `delta()`,抵達類任務在列表、接受、領獎時才檢查位置。
- **一致性**:行程、劇情任務領獎、醫館與客棧的扣款全部用條件更新(例如 `WHERE status = 'ready'`、`WHERE gold >= ?`),並在 `Game.run` 的交易與冪等鍵內執行。領獎先檢查背包空位再寫入。
- **前端**:`pages/City.tsx`(含 `components/Care.tsx`)、`WorldMap.tsx`、`History.tsx`、`Story.tsx`;`components/Replay.tsx` 是單挑與隊伍戰報共用的回放元件;選單 `Layout.tsx` 分組、可收合。
- **測試**:`phase10`(城內,8)、`phase11`(互動,7)、`phase12`(地圖與家,5)、`phase13`(歷史,9)、`phase14`(劇情任務,14)、`phase15`(醫館與客棧,3)、`phase16`(行動力,3)、`phase17`(戰功與特權,3)、`phase18`(小隊與勢力戰,4)、`phase19`(歷史接戰功,4)、`phase20`(交情、見聞、年表,15)、`phase21`(招牌特技與拜師,10)、`phase22`(拔擢、名師、連鎖,12);核心另有 `bonds.test.ts`(5)、`traits.test.ts`(12)、`chain.test.ts`(10);全部共 507 個測試。見聞比照 NPC:`buildApp({ encounters })` 測試預設關閉(機率獎勵會干擾其他測試的精確數值),伺服器入口預設開啟(`ENCOUNTERS=0` 可關)。早期測試裡的遷移版本斷言會隨新遷移更新。
- **已知限制**:冒煙測試未涵蓋階段 8 以後的功能;前端沒有自動化測試,畫面靠手動在瀏覽器檢查。

### 階段 18:交情、見聞、年表(三國人生第一期)

- **純邏輯**(`packages/game-core/src/bonds.ts`):`bondTier`、`bondNextAt`、`bondGain`(同勢力倍率、每日上限、總上限)、`bondFameGate`、`encounterChance`、`seedOf`(把文字變成 32 位元種子)。
- **資料**(`packages/game-data/src/encounters.ts`):見聞的定義(觸發、城池、月份、行程、是否需要名將或仕官、權重、獎勵)。
- **服務**:
  - `BondService`:訂閱 `SparDone`(對象是 `fig:`)與 `StoryClaimed`;`add()` 是唯一的寫入點(名望門檻 → 每日上限 → 寫入 → 跨階時寫年表)。`consultBonus` / `sparBonus` 給行程與切磋用。
  - `EncounterService`:`roll(characterId, trigger, cityId, stamp)`。種子 = `seedOf(角色|觸發|戳記)`,所以同一次觸發的結果固定;`encounter_log` 的 `(character_id, trigger, stamp)` 唯一,先 `INSERT OR IGNORE`、寫成功才發獎勵。訂閱 `Arrived`。
  - `ChronicleService`:訂閱 `DungeonCompleted`、`FameChanged` 寫「第一位」;其餘由 `war.ts`、`guildwar.ts`、`bonds.ts` 直接呼叫 `Game.addChronicle`。
- **Game 的新方法**:`dayKey()`(每 24 遊戲小時一格)、`addChronicle(kind, text, { uniq })`。`settleTravel` 改為條件更新,真的結算時才發 `Arrived`,所以抵達的見聞只會擲一次。
- **API**:`GET /api/bonds`;`GET /api/city` 多了 `consult`、`encounters`、`chronicle`,名冊裡的歷史人物多了 `bond`;`POST /api/city/activity/claim` 與 `POST /api/city/spar` 的回應多了 `encounter`;`GET /api/history` 多了 `chronicle`;`GET /api/history/figures/:id` 多了 `bond`。
- **前端**:`pages/Bonds.tsx`(名將錄)、`api10.ts`;`City.tsx` 與 `History.tsx` 加上見聞、本城紀事、年表與交情顯示。

### 階段 19:招牌特技與拜師(三國人生第二期)

- **純邏輯**(`packages/game-core/src/traits.ts`):`TraitFx`(效果)、`TraitDef`、`mergeFx`(相加;光環取最高;減傷相乘)、`applyTraits`(把常駐數值改在單位上,其餘放進 `PartyUnit.fx`)、`traitSlotsAt`、`describeFx`(由數值產生說明文字,畫面上的字不會和實際效果不一致)。
- **引擎**(`party.ts`):`PartyUnit.fx` 是選用欄位。開戰時算出兩隊的光環;`dmgMult` 加上光環、開場、背水;對低生命敵人的加成與受傷減免包在 `vs()`、`hurt()` 兩個小函式裡,普通攻擊、技能、橫掃都經過;回復在輪到自己時結算;免震懾在技能的震懾判定之後檢查。**沒有 `fx` 的單位不多擲任何亂數**,所以相同種子的結果和以前相同(`traits.test.ts` 有斷言)。
- **資料**(`packages/game-data/src/traits.ts`):`traits`(30 個)、`figureTrait`(人物 → 特技)、`traitOfFigure`。特技不寫在人物資料裡,而是另一張對照表,改特技不用動 `history.ts`。
- **服務**(`apps/server/src/traits.ts`,`TraitService`):`ofFigure`(某人物的特技與我能不能拜師、卡在哪)、`view`(特技槽、學過的、可傳授總表)、`learn`、`equip`、`apply`。拜師條件的戰績直接查現有資料:`characters.wins / fame / level`、`dungeon_progress.completions` 的總和、首領次數取 `achievements` 裡首領類成就的最大進度。
- **接線**:`ClassService.traits` 由 `app.ts` 接上 `TraitService`;`playerUnit` 先套職業再套特技。關隘、參戰、勢力戰都用 `playerUnit`,單挑不用,所以特技自然只在隊伍戰鬥生效。`BuiltApp` 多了 `classes`,測試用它檢查戰鬥單位。
- **遷移 19**:`character_traits(character_id, trait_id, source_figure, learned_at, slot)`;`(character_id, slot)` 在 `slot` 不為空時唯一。
- **API**:`GET /api/bonds` 的每位人物多了 `trait`,另外多了 `traits`;`POST /api/traits/learn { figureId }`、`POST /api/traits/equip { slot, traitId }`(都回傳更新後的名將錄);`GET /api/history/figures/:id` 多了 `trait`。
- **前端**:`pages/Bonds.tsx` 加上特技槽、可傳授總表、人物表的招牌特技欄與拜師按鈕;`History.tsx` 的人物詳情顯示招牌特技。
- **模擬**:`npm run traits`(`tools/simulate/src/traits.ts`)。

### 階段 20:拔擢、名師與連鎖(三國人生第三期)

- **純邏輯**(`packages/game-core/src/traits.ts` 的後半):`mentorKind`、`rollProspectGrade`、`inheritChance`、`chainChance`。`Mercenary` 多了選用欄位 `mentor`、`traitId`。
- **引擎**(`party.ts`):`PartyUnit.schools`(`[{ id, chance }]`)是選用欄位。`chain(u, round)` 在 `actWithTactics` 成功施放招式後呼叫:找出和 `u` 有共同師門、還活著、沒被震懾的隊友;**沒有人選就直接返回、不擲亂數**(所以沒有師門的隊伍結果與以前相同,`chain.test.ts` 有斷言);有人選才用其中最高的機率擲一次,中了隨機挑一人,以 `strike(..., cfg.chain.power, false)` 打一下,並在產生的事件標上 `chainOf`。`describePartyRounds` 看到 `chainOf` 就寫「接著某某的招式」。
- **服務**(`apps/server/src/prospects.ts`,`ProspectService`):
  - 訂閱 `MonsterDefeated`(首領)、`DungeonCompleted`、`BattleWon`(參戰)擲發現。種子是 `seedOf(角色|prospect|來源|時間|勝場)`,不呼叫 `seedSource()`,所以不影響其他地方的亂數。
  - `train` 用條件更新把 `found` 變成 `training`;`finish` 先刪掉 `prospects` 那一筆(條件是還在 `training`)再新增部將,所以不會重複出師。資質與師承的種子是 `seedOf(門生|名師|職位|出師時間)`。
  - `playerSchools`(`character_traits.source_figure` 的相異值)、`mercSchools`、`pupilCounts`。
  - `grant()` 給測試用。
- **接線**:`ClassService.schools` 由 `app.ts` 接上;`playerUnit` 加上玩家的師門;`mercUnit(m, base, ownerId?)` 只有在給了 `ownerId` 時才套門生的特技與師門——關隘與參戰會給,勢力戰的 NPC 替身不給。
- **遷移 20**:`mercenaries` 加 `mentor`、`trait_id`;新表 `prospects`(`status` 為 `found` 或 `training`)、`mentor_cooldowns`。
- **API**:`GET /api/prospects`;`POST /api/prospects/:id/train { role, mentorId }`、`/finish`、`/dismiss`;`GET /api/mercenaries` 的部將多了 `mentorName`、`trait`;`GET /api/bonds` 的人物多了 `pupils`。
- **前端**:`pages/Mercenaries.tsx` 加上 `ProspectPanel` 與部將卡片上的師承;`Bonds.tsx` 顯示門生數。
- **模擬**:`dungeons.ts`、`guildwar.ts` 支援 `CHAIN=<機率>`。
- **後來補上的**:
  - 戰報寫出特技發動:`PartyEvent.traits?: TraitTag[]`(`open`、`low`、`execute`、`guard`、`regen`、`immune`)。只有帶特技的單位才會有這個欄位,標記不擲亂數、不改數值,所以既有種子的戰鬥結果不變。`describePartyRounds` 用 `TRAIT_TAG_TEXT` 寫成文字。不受震懾時多一個 `kind: 'buff'`、`traits: ['immune']` 的事件。
  - 見聞發現可造之材:`EncounterService.prospects`(由 `app.ts` 接上 `ProspectService.fromEncounter`),在見聞結算的同一個交易裡擲;種子帶見聞的戳記,名字寫進 `reward.prospect`。`balance.prospects.find.encounter`。
  - 模擬:`pvp.ts`(`base`、`mix`、`team`、`more` 四段);`economy.ts` 多一段三國人生的里程碑;`dungeons.ts` 支援 `GRADEW=<四個權重>`。
  - 修正:`GET /api/battles`(戰報清單)在清單裡有隊伍戰(關隘、參戰)時會回 500,因為隊伍戰的戰報沒有 `enemyInfo`。現在隊伍戰回 `party: true`、`enemyName` 用標題。這是在瀏覽器實測新戰報時發現的舊問題。
  - 相依套件:`@fastify/static` 8 → 10、`vitest` 3 → 5(處理 `npm audit` 的 6 個警告,升級後是 0 個)。
  - `economy.ts` 的里程碑另外模擬了交情(每次上線切磋一次,用引擎的 `bondGain`)。`pvp.ts more` 多了兩隊職業組成不同的對戰。
  - 職業平衡與先手(BALANCING §29):`balance.party.initiativeJitter`(先攻的隨機量,重用決定平手的亂數,不多擲)、`balance.party.stackBuffs`(同屬性增益是否相乘,現在是 false)、`balance.skills.magicArmor`(法術吃多少護甲,仍是 0.5);六個傷害法術與靈符的倍率、關隘敵人倍率、勢力戰替身係數、三個拜師條件跟著調整。`pvp.ts` 多了 `class` 這一段與 `MAGIC_ARMOR`、`INIT_JITTER` 兩個環境變數。
  - 第二輪(BALANCING §29):道士的氣力係數 1.8 → 1.4、蠱毒與疫病加強、關隘敵人倍率定在 2.0 / 1.65。`economy.ts` 的交情另外模擬了抵達見聞。瀏覽器實測:用畫面註冊、建角後實際操作了 20 個動作(出戰、訓練、三種商店、簽到、行程、住店、醫館、選職業、接任務、招募、關隘、擂台、仕官、玉石商人),沒有伺服器錯誤。
  - 第二次瀏覽器實測:登入後對 30 個頁面逐一按下所有可按的按鈕,加上地圖旅行,共約 40 種會改資料的操作(簽到、穿脫裝備、醫館、客棧、行程與取消、出征、仕官與離開、挖角、關隘、訓練、接任務、招募與訓練部將、四種商店、玉石商人、建立小隊、捐獻、公告、留言、聊天、成就、旅行),沒有任何 5xx。BALANCING §24–§27 已用調整後的數字整節重寫。
  - 第三次瀏覽器實測(需要前置狀態的流程):把暫用伺服器的日期調到 184 年、角色放到許昌後,從畫面完成了劇情任務的接受與回報領獎(含選擇立場)、仕官、拜師、擂台挑戰、建立小隊、儲存戰隊並挑戰 NPC 小隊、軍務守城、對另一個帳號上架的拍賣品出價。全部 200,沒有 5xx。
  - 後續完善:見聞從 32 件加到 64 件(`bonds.test.ts` 多了內容檢查:代號不重複、佔位符、城池與行程代號、獎勵上限、每種行程至少 4 件);`PartyUnit.traitNames`(只給戰報顯示用)由 `TraitService.apply` 與 `ClassService.mercUnit` 填上,三種隊伍戰的戰報單位多了 `traits`;`guildWar.rewardsPerPerson`(同一個人在 `rewardCooldownHours` 內最多領幾次,從 `guild_wars.rewards` 統計,不用新表);`economy.ts` 的關隘模型修正(出發前補血、每關扣血、行動力不夠一趟就先不去)。
  - 第二批完善:`AssistService`(`assist.ts`;關隘隊伍裡用 `fig:<人物 id>` 當助陣名將的代號,`DungeonService.assist` 由 `app.ts` 接上;遷移 21 的 `assist_cooldowns`,用條件寫入擋重複請);`MarketService.reference()`(公道價、最近 10 筆成交平均、最低上架);奇策道具(`ConsumableDef` 多了 `type: 'boon'`,存在 `effects` 表、代號 `boon_exp` 等,`Game.rewardMult` 讀 `activeBoons`,`activeTemporary` 只認真正的屬性);`balance.party.healRepeat`;`dungeons.ts` 模擬支援 `ASSIST=`。
  - 第三批完善(BALANCING §31):兩座新關隘與兩把神器(資料在 `dungeons.ts`、`items.ts`、`recipes.ts`);`mercenary.roles.support` 與 `mercSkillOrder.support` 調整;`dungeons.ts` 模擬多了 `PARTY=<四個職位>`,預設 `MAX_LEVEL` 改成 44。
  - 職業被動多了 `taken`(受到的傷害減少):`ClassService.decorate` 與模擬的 `skilledPlayer` 把它放進 `unit.fx`;`applyTraits` 改成和既有的 `fx` 合併而不是蓋掉。
  - 三國人生的成就:`AchievementMetric` 多了 `traits`、`pupils`、`close_bonds`、`assists`、`dungeon_kinds`,全部在 `AchievementService.sync` 裡由資料表算出來(不另外發事件)。`scripts/smoke.mjs` 多了 10 項(市集參考價、奇策、五座關隘與助陣、名將錄、拔擢、成就、戰報清單),共 48 項。
  - 下一步建議:`app.ts` 的 `hintsFor(characterId)` 組合各服務既有的查詢(總覽、拔擢、劇情與酒館任務、成就、兵法、名將錄、關隘),回傳 `{ id, text, link }[]`;`GET /api/hints`;前端 `Social.tsx` 的 `HintPanel` 放在總覽頁。設計文件候補清單裡的「部將提案」(引導)用這個方式做掉。
  - 每週試煉:`trials.ts`(資料)、`DungeonService.week()`(第幾週 = `dayKey ÷ trial.weekDays`,用 `worldEpoch` 算結束時間)、遷移 22(`dungeon_runs.trial`、`trial_clears`,主鍵是角色加週次,用 `INSERT OR IGNORE` 保證每週只發一次)。`dungeons.ts` 模擬支援 `TRIAL=`。設計文件候補清單的「限定挑戰」用這個方式做掉。
  - `economy.ts` 多一段玉石收入(關隘通關、首次通關、每週試煉、簽到)。
  - 玉石商人:`JadeSku` 多了 `kind: 'cooldown'`(催請帖),把 `assist_cooldowns`、`mentor_cooldowns` 的 `until` 歸零(不刪,助陣的紀錄還要算成就);另外四項用既有的 `materials`、`consumable` 種類。
  - 每日首勝與首次內政:`DailyService` 訂閱 `BattleWon`、`GovCommand`,用遷移 23 的 `daily_firsts`(主鍵是角色、種類、遊戲日)保證一天只給一次;`GET /api/daily` 多了 `firsts`。`economy.ts` 的玉石那一段加上這兩個來源與奇策的花費。
  - 存檔相容性檢查(遷移 21–23 之後):把試玩伺服器的存檔**複製一份**,在複本裡加一個登入憑證,用暫用伺服器把 35 個查詢介面、最近 30 份戰報、30 個頁面全部打開一遍——全部正常,沒有 4xx/5xx。原本的存檔沒有動,複本與憑證檢查完就刪掉。
  - 測試共 546 個(以下是 519 個時的說明)(新增 `rules29.test.ts`:先攻的隨機量、增益不疊加)。

### 評定(階段 21)

- `packages/game-data/src/council.ts`(差事與領命方式的文字)、`packages/game-core/src/council.ts`(純函式:`councilTarget`、`councilGrade`、`councilOutcome`、`councilFavorMult`)、`apps/server/src/council.ts`(`CouncilService`)、`apps/web/src/pages/Council.tsx`。
- 期別 = `dayKey ÷ council.periodDays`。進度只訂閱事件(`councilCounts`);`GovCommand` 事件多了 `command` 欄位。期末考核沒有排程器,在 `view` / `take` / `report` / `reroll` 開頭用 `settleDue` 補算;狀態轉換是條件更新(`status = 'active'` → `'done'`),同一筆只會結一次。
- 差事的抽選用 `seedOf('council|角色|期別|重議次數')`,同一期看到的固定;領命時伺服器重新抽一次驗證那件差事真的在這一期裡。
- **遷移 24**:`council_terms`(主鍵是角色、期別)、`council_state`(器重、重議)、`characters.g_str` … `g_int`(屬性歷練)。
- 屬性:`Game.liveState` 回傳的 `trained` 是「訓練 + 歷練」(所有戰鬥都拿它組戰鬥員);`attributeDetails` 的明細裡兩者分開(`trained`、`growth`),訓練上限與價錢只看 `trained`。
- 測試:`phase23.test.ts`(16)。冒煙測試 50 項。

### 志向與目標卡(階段 22)

- `packages/game-data/src/ambitions.ts`(四條路、各五階、指標名稱)、`apps/server/src/ambition.ts`(`AmbitionService`:`metrics` 全部從資料庫現況算,不訂閱事件;`claim` 用 `INSERT OR IGNORE` 保證一階只領一次)、`apps/web/src/pages/Ambition.tsx`(志向頁與總覽的 `GoalPanel`,取代原本的 `HintPanel`)。
- `CouncilService.ambitionBonus` 由 `app.ts` 接上 `AmbitionService.councilBonus`;`councilOutcome` 多了 `bonus`(差事權重 × 本行加成)。
- `GET /api/goals`:志向摘要、評定摘要、提示(去掉志向與評定那兩條)。
- **遷移 25**:`ambitions`(目前的路與立志時間)、`ambition_stages`(主鍵是角色、路、階)。
- 測試:`phase24.test.ts`(7)。冒煙測試 52 項。

## 37. 介面與回饋的結構(階段 23)

這一階段幾乎都在 `apps/web`,伺服器只多了一個欄位。

- **稱號**:`Game.ambitionTitle(characterId)` 直接查 `ambitions` 與 `ambition_stages`,放進 `getOverview` 的 `title`。所有回傳 `character` 的路由因此都帶著稱號,不必另外問。
- **浮動提示**:放在 `GameProvider`(`apps/web/src/game.tsx`)。`setChar` 每次拿到新的角色資料就跟上一份比,金幣、玉石、名望、經驗、等級、稱號有變化就推一則提示。各頁面不需要自己處理。`setChar(c, true)` 是安靜模式,只更新不提示,給「打完直接進戰報」的地方用,避免先洩漏結果。
- **戰報播放**:`components/Replay.tsx` 管播放進度、速度(存在 `localStorage` 的 `sgz.replaySpeed`)、鍵盤略過,播完呼叫 `onDone`。勝負與獎勵由外面在 `onDone` 之後才畫。`ResultBanner` 也放在這個檔案,單挑與隊伍戰報共用。
- **對陣畫面**:`pages/Battles.tsx` 的 `Duel` 從已播出的回合文字算雙方生命與最新一回合的受傷量。文字格式來自 `packages/game-core/src/report.ts`(一般攻擊與致命一擊兩種句型),改那邊的句型時這裡的正規表示式要一起改。
- **選單紅點**:`Layout.tsx` 的 `useBadges` 在換頁、勝場、等級、名望有變化時問一次 `/api/goals`。
- **樣式**:`styles.css` 最後一段「視覺翻新」統一了紙面、按鈕、進度條、標頭與手機版面,蓋過前面各階段的零散樣式。新的顏色與圓角用 CSS 變數(`--paper-hi`、`--seal`、`--radius` 等)。
- **圖示與場景**:`components/Icons.tsx` 是介面小圖示;`Scenes2.tsx` 多了 `HallScene` 與 `PeakScene`。全部是自己畫的 SVG,沒有外部素材。

## 38. 人物事件的結構(階段 24)

- **純函式**:`packages/game-core/src/relations.ts`。拜訪的交情、贈禮花費、請益經驗、領悟機率、結義稱呼、鬥志、認輸的名望。`ROLE_ATTR` 把人物的定位對應到屬性。
- **文字**:`packages/game-data/src/relations.ts`。開場、敘談、請益、贈禮、誓詞、宿敵的對話,每一類好幾句。佔位符是 `{name}`、`{me}`、`{city}`、`{line}`、`{title}`、`{event}`。
- **服務**:`apps/server/src/relations.ts` 的 `RelationService`,建立在 `BondService` 之上。
  - 行動力用 `StrategyService.spendGov` 扣;金幣用條件更新(`gold >= ?`)扣。
  - 拜訪先寫 `visits`(主鍵是角色、人物、遊戲日),寫成功才加交情,所以連點或重送不會拜訪兩次。
  - 對決用條件更新(`last_day <> 今天`)擋掉同一天第二場。
  - 屬性歷練寫進 `characters.g_<屬性>`,和評定共用上限。
  - 義兄弟離世的遺贈、宿敵退場,是在 `view()` 裡「順手結算」(沒有排程),各用條件更新確保只做一次。
- **資料表**(遷移 26):`visits`、`sworn`、`rivals`。`rivals` 有一個部分唯一索引(`status = 'active'`),保證同時只有一位宿敵。
- **路由**:`POST /api/relations/visit | swear | rival | duel | abandon`。人物事件的現況併在 `GET /api/bonds` 裡:每位人物多一個 `rel`(能不能拜訪、結義、立為宿敵,以及原因),整體多一個 `relations`。
- **戰報**:對決存成一般的單挑戰報,`enemy_id` 是 `rival:<人物>`,報告裡多一個 `epilogue`(戰後的幾句話)。`Game.getBattle` 把它帶出來,戰報頁在揭曉勝負之後顯示。
- **助陣**:`AssistService.sworn` 是一個由 `app.ts` 接上的函式,用來判斷冷卻要用哪個天數;沒接就是原本的行為。
- **事件**:對決會發 `SparDone`(目標是 `fig:<人物>`),所以交情、評定的切磋差事、酒館任務不用改就會算到。
- **網頁**:`pages/Relations.tsx` 放三塊(做完之後的那一幕、義兄弟與宿敵、城裡的人物)與 `useRelationActions`;`pages/Bonds.tsx` 把它們接進名將錄。
- **模擬**:`npm run rival` 量對決勝率與平均幾場了結。

## 39. 人物主動來往的結構(階段 25)

- **純函式**:`packages/game-core/src/approaches.ts`。今天有人來的機率、挑人的權重。
- **內容**:`packages/game-data/src/approaches.ts`。每一件(`ApproachDef`)有種類、誰會來、條件、內文與幾個回應。回應要嘛帶 `effect`(當場了結),要嘛帶 `task`(答應一件事:類型、數量、期限、做到與沒做到的後果)。測試會檢查每個回應恰好是其中一種、佔位符都認得。
- **服務**:`apps/server/src/approaches.ts` 的 `ApproachService`。
  - **沒有排程**。`tick()` 在讀取之前呼叫,做兩件事:`settle()` 把過期的結算掉;`roll()` 每個遊戲日擲一次。`roll()` 先用條件寫入在 `approach_state` 記下「今天擲過了」,寫成功才往下做,所以同一天不會擲兩次。
  - **進度靠事件**。建構時訂閱事件匯流排:`MonsterDefeated`(出征勝利)、`SparDone`、`Arrived`、`Visited`、`RivalDuel`。後兩個是這一階段新增的事件,由 `RelationService` 在拜訪與對決時發出。做滿就在同一個交易裡結算。
  - **狀態轉換都用條件更新**(`WHERE status = 'open'` 或 `'active'`),先改狀態、改成功才發獎懲,所以重複的請求或重複的結算不會發兩次。
  - `spawn()` 是「讓某位人物來找你」的單一入口,`roll()` 與測試都用它;可以指定哪一件。
- **資料表**(遷移 27):`approaches`(一件一列,含狀態、進度、期限、結果文字、是否看過)與 `approach_state`。
- **路由**:`POST /api/approaches/:id/choose`、`POST /api/approaches/ack`。現況併在 `GET /api/bonds` 的 `approaches`;`GET /api/goals` 多一個 `approaches: { open, unseen }` 給選單紅點用;提示多了 `approach` 與 `approach_result`。
- **開關**:`buildApp({ approaches: true })` 才會自動擲(測試預設關閉,和見聞一樣);伺服器預設開,環境變數 `APPROACHES=0` 可以關掉。
- **`BondService.lose()`**:扣交情(不低於 0)。之前交情只會增加。
- **網頁**:`pages/Approaches.tsx` 的 `ApproachPanel`,放在名將錄最上面。

### 39.1 往事(階段 26,遷移 28)

- 純函式在 `packages/game-core/src/approaches.ts`:`pastKind`(上一次來往留下什麼)、`recallHolds`、`recallPick`(照優先順序挑一件)。
- 句庫 `APPROACH_RECALLS` 與每件事的簡稱 `memo` 在 `packages/game-data/src/approaches.ts`。
- `ApproachService.memory()` 從既有的表查出事實(`approaches`、`battles` 的宿敵對決、`visits`、`sworn`、`bonds`),沒有另外的「記憶表」。
- 遷移 28 在 `approaches` 加兩欄:`recall`(來的時候定下的那句話)、`bond_delta`(了結時交情的增減,日後判斷「待他很厚」或「讓他不好受」用)。

## 40. 簡化(階段 27,遷移 29)

- **選單**:`apps/web/src/Layout.tsx` 的 `GROUPS` 每一項可以帶 `tabs`;頁面仍然用原本的 hash(`#/dungeons`、`#/story`…)決定,頁籤只是同一項底下幾個 hash 的連結。
- **酒館任務**:`QuestService`、`/api/quests*`、資料 `quests` 都刪了。`apps/server/src/quests.ts` 只剩 `delta()`(劇情任務還在用)。`quests` 表保留但清空;遷移 29 先把進行中任務的金幣補發。
- **每週試煉**:`balance.trial`、`packages/game-data/src/trials.ts` 與 `DungeonService` 裡的試煉都刪了。`dungeon_runs.trial` 欄與 `trial_clears` 表保留,不再讀寫。
- **自動發放**:`POST /api/auto` 在一個交易裡呼叫 `DailyService.settle()` 與 `AchievementService.settle()`,回傳要顯示的通知。網頁在換頁時呼叫它。`/api/daily/claim` 與 `/api/achievements/claim` 刪了。
- **評定**:`councilOutcome` 多回傳 `jade`。

## 41. 拿掉整個系統(階段 28,遷移 30)

- **刪掉的服務**:`intrigue.ts`、`encounters.ts`、`prospects.ts`、`market.ts`、`guildwar.ts`,以及它們的路由(`/api/intrigue*`、`/api/prospects*`、`/api/market*`、`/api/guild/war*`、`/api/guild/wars/:id`、`/api/city/activity*`)。
- **`CityLifeService`** 只剩 `view()`、`roster()`、`npcHere()`。江湖客在名冊上「正在做什麼」那句話改由核心的 `NPC_DOING` 提供(`npcSpot()` 回傳 `{ cityId, doing }`)。
- **`BondService`** 拿掉 `consultBonus()`、`onActivity()`;`sparBonus()` 還在。
- **`ClassService`** 不再有 `schools`:玩家與部將的戰鬥單位都不帶師門,所以引擎(`party.ts`)裡的連鎖不會觸發。引擎本身與 `balance.chain` 沒有動。部將的 `trait_id` 仍然會套用。
- **`StrategyService`**:`worldMap()` 不再讀 `intel`;`officersAt()` 刪除;資料 `officers` 刪除。
- **事件**:`IntrigueDone`、`OfficerRecruited`、`GuildWar` 刪除。`Arrived` 還在(人物來往的承諾在用)。
- **資料表**:`intel`、`intrigue_cd`、`officers`、`encounter_log`、`prospects`、`mentor_cooldowns`、`market_listings`、`guild_wars`、`guild_war_team` 都留著不再讀寫;`characters.act_*`、`guilds.war_wins`、`mercenaries.mentor` 也留著。遷移 30 只做了結(見 GAME_MECHANICS 41.4)。
- **網頁**:`pages/Market.tsx`、`pages/GuildWar.tsx` 與 `Strategy.tsx` 裡的 `Intrigue` 刪除;`City.tsx`、`Mercenaries.tsx`、`Bonds.tsx`、`Relations.tsx`、`WorldMap.tsx`、`PartyReport.tsx` 拿掉對應的區塊。
- **伺服器參數**:`ENCOUNTERS` 環境變數與 `buildApp` 的 `encounters` 選項刪除。

## 42. 拿掉結伴與定居(階段 29,遷移 31)

- **`CitySocialService`** 只剩聊天與切磋;`partnerOf()`、`companionView()`、`invite()`、`respond()`、`dissolve()` 刪除。
- **`TravelService`** 拿掉 `homeOf()`、`setHome()`;`getWorld()` 不再回傳 `home`(`born` 還在)。行程日誌只會有 `travel` 一種。
- **`CareService`**:客棧免費的條件從「在家」改成「在出生地(`startCityId`)」。
- **`CityLifeService.view()`** 不再回傳 `companion`、`isHome`。
- **路由**:`/api/world/home`、`/api/city/companion/*` 刪除。
- **資料表**:`companions`、`companion_invites`、`characters.home_city`、`home_set_at` 留著不再讀寫;遷移 31 清掉資料並退回定居花過的金幣。`travel_log.kind` 的檢查條件仍然允許 `home`,只是不會再寫入。

## 43. 清掉沒用的程式與資料(階段 30,遷移 32)

- **`party.ts`**:刪掉 `chain()`、`PartyUnit.schools`、`PartyEvent.chainOf`;`traits.ts` 刪掉 `chainChance()`;`balance.chain` 與 `chain.test.ts` 刪除。沒有師門時 `chain()` 本來就不消耗亂數,所以同一個種子的戰鬥結果不變。
- **遷移 32** 刪掉 13 張表:`quests`、`trial_clears`、`market_listings`、`intel`、`intrigue_cd`、`officers`、`guild_war_team`、`guild_wars`、`companions`、`companion_invites`、`encounter_log`、`prospects`、`mentor_cooldowns`;以及欄位 `characters.dungeon_points`、`dungeon_points_updated_at`、`gov_points`、`gov_points_updated_at`、`act_kind`、`act_city`、`act_started_at`、`act_ends_at`、`act_hours`、`home_city`、`home_set_at`,`dungeon_runs.trial`,`guilds.war_wins`、`war_losses`、`war_last_at`、`war_shield_until`。
- 判斷「沒有用」的方法:表名或欄名在 `apps/server/src` 的非測試程式裡(`db.ts` 的遷移除外)完全沒有出現。`mercenaries.mentor` 還有程式在讀,所以留著。
- 舊版本的遷移(建立這些表的那些)沒有改;新資料庫會照順序建立再刪掉。本文件與 BALANCING 前面各節提到這些表與 `balance.chain` 的地方只留作紀錄。
- **模擬工具**:`npm run pvp` 與 `npm run dungeons` 裡量連鎖的選項(`CHAIN` 環境變數、帶連鎖的組合)刪除。

## 44. 戰術改成全自動(階段 31,遷移 33)

- **`ClassService`**:`playerTactics()`、`mercTactics()` 直接回傳核心的 `defaultTactics()`(回傳型別從 `{ tactics, custom }` 改成 `Tactic[]`);`savedTactics()`、`setTactics()`、`resetTactics()` 刪除。`view()` 不再回傳 `tactics`、`conds`、`maxTactics`,`mercs[]` 不再帶 `tactics`、`custom`。
- **路由**:`/api/skills/tactics`、`/api/skills/tactics/reset` 刪除。
- **核心**:`normalizeTactic()`、`TACTIC_INFO`、`TacticCondInfo` 刪除(只有自訂介面在用)。`Tactic`、`TACTIC_CONDS`、`MAX_TACTICS`、`defaultTactics()` 與引擎的 `condOk()` 沒有動。
- **遷移 33**:`DROP TABLE tactic_sets`。
- **網頁**:`Skills.tsx` 的 `TacticsTab`、`RuleEditor` 刪除,新增唯讀的 `MercSkills`。
