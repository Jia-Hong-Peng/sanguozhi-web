import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

/** 版本化的資料庫遷移。只能往後加,不改已發佈的項目。 */
const MIGRATIONS: Array<{ version: number; sql: string }> = [
  {
    version: 1,
    sql: `
      CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

      CREATE TABLE accounts (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE,
        salt TEXT NOT NULL,
        pass_hash TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE sessions (
        token TEXT PRIMARY KEY,
        account_id TEXT NOT NULL REFERENCES accounts(id),
        created_at INTEGER NOT NULL
      );

      CREATE TABLE characters (
        id TEXT PRIMARY KEY,
        account_id TEXT NOT NULL UNIQUE REFERENCES accounts(id),
        name TEXT NOT NULL UNIQUE,
        gender TEXT NOT NULL,
        avatar INTEGER NOT NULL,
        level INTEGER NOT NULL CHECK (level >= 1),
        exp INTEGER NOT NULL CHECK (exp >= 0),
        gold INTEGER NOT NULL CHECK (gold >= 0),
        jade INTEGER NOT NULL CHECK (jade >= 0),
        fame INTEGER NOT NULL CHECK (fame >= 0),
        hp REAL NOT NULL CHECK (hp >= 0),
        hp_updated_at INTEGER NOT NULL,
        exp_points INTEGER NOT NULL CHECK (exp_points >= 0),
        exp_points_updated_at INTEGER NOT NULL,
        city_id TEXT NOT NULL,
        t_str INTEGER NOT NULL DEFAULT 0 CHECK (t_str >= 0),
        t_dex INTEGER NOT NULL DEFAULT 0 CHECK (t_dex >= 0),
        t_agi INTEGER NOT NULL DEFAULT 0 CHECK (t_agi >= 0),
        t_con INTEGER NOT NULL DEFAULT 0 CHECK (t_con >= 0),
        t_cha INTEGER NOT NULL DEFAULT 0 CHECK (t_cha >= 0),
        t_int INTEGER NOT NULL DEFAULT 0 CHECK (t_int >= 0),
        wins INTEGER NOT NULL DEFAULT 0,
        losses INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE items (
        id TEXT PRIMARY KEY,
        character_id TEXT NOT NULL REFERENCES characters(id),
        data TEXT NOT NULL,
        location TEXT NOT NULL CHECK (location IN ('bag', 'equip')),
        slot TEXT,
        page INTEGER,
        cell INTEGER,
        created_at INTEGER NOT NULL
      );
      -- 同一個裝備欄只能放一件;同一個背包格只能放一件。資料庫層面防止重疊與複製。
      CREATE UNIQUE INDEX items_equip_slot ON items(character_id, slot) WHERE location = 'equip' AND slot IS NOT NULL;
      CREATE UNIQUE INDEX items_bag_cell ON items(character_id, page, cell) WHERE location = 'bag';
      CREATE INDEX items_character ON items(character_id);

      CREATE TABLE battles (
        id TEXT PRIMARY KEY,
        character_id TEXT NOT NULL REFERENCES characters(id),
        enemy_id TEXT NOT NULL,
        enemy_level INTEGER NOT NULL,
        seed INTEGER NOT NULL,
        won INTEGER NOT NULL,
        report TEXT NOT NULL,
        rewards TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX battles_character ON battles(character_id, created_at DESC);

      CREATE TABLE idempotency (
        key TEXT NOT NULL,
        character_id TEXT NOT NULL,
        response TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (key, character_id)
      );
    `,
  },
  {
    version: 2,
    sql: `
      ALTER TABLE characters ADD COLUMN travel_to TEXT;
      ALTER TABLE characters ADD COLUMN travel_arrives_at INTEGER;
      ALTER TABLE characters ADD COLUMN arena_rank INTEGER NOT NULL DEFAULT 21;
      ALTER TABLE characters ADD COLUMN arena_ready_at INTEGER NOT NULL DEFAULT 0;

      -- 商店庫存:每個角色、每座城、每種商人各一份,定時刷新
      CREATE TABLE merchant_stock (
        character_id TEXT NOT NULL REFERENCES characters(id),
        merchant_key TEXT NOT NULL,
        refresh_at INTEGER NOT NULL,
        stock_level INTEGER NOT NULL,
        items TEXT NOT NULL,
        PRIMARY KEY (character_id, merchant_key)
      );

      CREATE TABLE quests (
        character_id TEXT NOT NULL REFERENCES characters(id),
        template_id TEXT NOT NULL,
        progress INTEGER NOT NULL DEFAULT 0 CHECK (progress >= 0),
        status TEXT NOT NULL CHECK (status IN ('active', 'ready', 'claimed')),
        accepted_at INTEGER NOT NULL,
        claimed_at INTEGER,
        PRIMARY KEY (character_id, template_id)
      );

      CREATE TABLE consumables (
        character_id TEXT NOT NULL REFERENCES characters(id),
        kind TEXT NOT NULL,
        count INTEGER NOT NULL CHECK (count >= 0),
        PRIMARY KEY (character_id, kind)
      );

      CREATE TABLE effects (
        character_id TEXT NOT NULL REFERENCES characters(id),
        attr TEXT NOT NULL,
        amount INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        PRIMARY KEY (character_id, attr)
      );
    `,
  },
  {
    version: 3,
    sql: `
      -- 物品可以裝備在部將身上:重建 items 表以放寬 location 的限制並加入 merc_id
      CREATE TABLE items_new (
        id TEXT PRIMARY KEY,
        character_id TEXT NOT NULL REFERENCES characters(id),
        data TEXT NOT NULL,
        location TEXT NOT NULL CHECK (location IN ('bag', 'equip', 'merc')),
        slot TEXT,
        page INTEGER,
        cell INTEGER,
        created_at INTEGER NOT NULL,
        merc_id TEXT
      );
      INSERT INTO items_new (id, character_id, data, location, slot, page, cell, created_at)
        SELECT id, character_id, data, location, slot, page, cell, created_at FROM items;
      DROP TABLE items;
      ALTER TABLE items_new RENAME TO items;
      CREATE UNIQUE INDEX items_equip_slot ON items(character_id, slot) WHERE location = 'equip' AND slot IS NOT NULL;
      CREATE UNIQUE INDEX items_bag_cell ON items(character_id, page, cell) WHERE location = 'bag';
      CREATE UNIQUE INDEX items_merc_slot ON items(merc_id, slot) WHERE location = 'merc' AND slot IS NOT NULL;
      CREATE INDEX items_character ON items(character_id);

      ALTER TABLE characters ADD COLUMN dungeon_points INTEGER NOT NULL DEFAULT 6 CHECK (dungeon_points >= 0);
      ALTER TABLE characters ADD COLUMN dungeon_points_updated_at INTEGER NOT NULL DEFAULT 0;

      CREATE TABLE mercenaries (
        id TEXT PRIMARY KEY,
        character_id TEXT NOT NULL REFERENCES characters(id),
        name TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('tank', 'dps', 'healer', 'support')),
        level INTEGER NOT NULL CHECK (level >= 1),
        exp INTEGER NOT NULL DEFAULT 0 CHECK (exp >= 0),
        priority TEXT NOT NULL DEFAULT 'weakest',
        recruited_at INTEGER NOT NULL
      );
      CREATE INDEX mercenaries_character ON mercenaries(character_id);

      CREATE TABLE recruit_pool (
        character_id TEXT PRIMARY KEY REFERENCES characters(id),
        refresh_at INTEGER NOT NULL,
        level INTEGER NOT NULL,
        candidates TEXT NOT NULL
      );

      CREATE TABLE materials (
        character_id TEXT NOT NULL REFERENCES characters(id),
        kind TEXT NOT NULL,
        count INTEGER NOT NULL CHECK (count >= 0),
        PRIMARY KEY (character_id, kind)
      );

      CREATE TABLE dungeon_progress (
        character_id TEXT NOT NULL REFERENCES characters(id),
        dungeon_id TEXT NOT NULL,
        completions INTEGER NOT NULL DEFAULT 0,
        attempts INTEGER NOT NULL DEFAULT 0,
        best_stage INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (character_id, dungeon_id)
      );

      -- 進行中的關隘。每個角色最多一個;生命與進度都存在這裡,重新整理後仍在。
      CREATE TABLE dungeon_runs (
        character_id TEXT PRIMARY KEY REFERENCES characters(id),
        dungeon_id TEXT NOT NULL,
        stage INTEGER NOT NULL,
        level INTEGER NOT NULL,
        priority TEXT NOT NULL,
        party TEXT NOT NULL,
        started_at INTEGER NOT NULL
      );
    `,
  },
  {
    version: 4,
    sql: `
      ALTER TABLE characters ADD COLUMN roster_bonus INTEGER NOT NULL DEFAULT 0 CHECK (roster_bonus >= 0);
      ALTER TABLE characters ADD COLUMN daily_last_at INTEGER;
      ALTER TABLE characters ADD COLUMN daily_streak INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE characters ADD COLUMN daily_best INTEGER NOT NULL DEFAULT 0;

      -- 郵箱:拍賣成交、流標、退回的物品與金幣都先進郵箱,背包滿了也不會遺失
      ALTER TABLE mercenaries ADD COLUMN grade TEXT NOT NULL DEFAULT 'B' CHECK (grade IN ('C', 'B', 'A', 'S'));

      CREATE TABLE mailbox (
        id TEXT PRIMARY KEY,
        character_id TEXT NOT NULL REFERENCES characters(id),
        kind TEXT NOT NULL CHECK (kind IN ('gold', 'item')),
        gold INTEGER NOT NULL DEFAULT 0 CHECK (gold >= 0),
        item TEXT,
        note TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        claimed_at INTEGER
      );
      CREATE INDEX mailbox_character ON mailbox(character_id, claimed_at);

      -- 拍賣:真人之間的交易。物品與金幣都在拍賣期間託管。
      CREATE TABLE auctions (
        id TEXT PRIMARY KEY,
        seller_id TEXT NOT NULL REFERENCES characters(id),
        item TEXT NOT NULL,
        item_name TEXT NOT NULL,
        slot TEXT NOT NULL,
        rarity TEXT NOT NULL,
        item_level INTEGER NOT NULL,
        start_price INTEGER NOT NULL CHECK (start_price >= 1),
        buyout_price INTEGER,
        current_bid INTEGER NOT NULL DEFAULT 0 CHECK (current_bid >= 0),
        high_bidder TEXT REFERENCES characters(id),
        bid_count INTEGER NOT NULL DEFAULT 0,
        extends INTEGER NOT NULL DEFAULT 0,
        ends_at INTEGER NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('active', 'sold', 'expired', 'cancelled')),
        created_at INTEGER NOT NULL,
        settled_at INTEGER
      );
      CREATE INDEX auctions_active ON auctions(status, ends_at);
      CREATE INDEX auctions_seller ON auctions(seller_id, status);
      CREATE INDEX auctions_bidder ON auctions(high_bidder, status);

      CREATE TABLE guilds (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        leader_id TEXT NOT NULL REFERENCES characters(id),
        notice TEXT NOT NULL DEFAULT '',
        donated_total INTEGER NOT NULL DEFAULT 0 CHECK (donated_total >= 0),
        created_at INTEGER NOT NULL
      );

      -- character_id 是主鍵:一個角色同時只能在一個小隊
      CREATE TABLE guild_members (
        character_id TEXT PRIMARY KEY REFERENCES characters(id),
        guild_id TEXT NOT NULL REFERENCES guilds(id),
        role TEXT NOT NULL CHECK (role IN ('leader', 'officer', 'member')),
        joined_at INTEGER NOT NULL,
        donated INTEGER NOT NULL DEFAULT 0 CHECK (donated >= 0)
      );
      CREATE INDEX guild_members_guild ON guild_members(guild_id);

      CREATE TABLE guild_messages (
        id TEXT PRIMARY KEY,
        guild_id TEXT NOT NULL REFERENCES guilds(id),
        character_id TEXT NOT NULL REFERENCES characters(id),
        text TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX guild_messages_guild ON guild_messages(guild_id, created_at DESC);

      CREATE TABLE achievements (
        character_id TEXT NOT NULL REFERENCES characters(id),
        achievement_id TEXT NOT NULL,
        progress INTEGER NOT NULL DEFAULT 0 CHECK (progress >= 0),
        done_at INTEGER,
        claimed_at INTEGER,
        PRIMARY KEY (character_id, achievement_id)
      );
    `,
  },
  {
    version: 5,
    sql: `
      ALTER TABLE dungeon_progress ADD COLUMN tier_cleared INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE dungeon_runs ADD COLUMN tier INTEGER NOT NULL DEFAULT 0;

      -- 材料市集:固定數量的一批材料,材料在上架時託管
      CREATE TABLE market_listings (
        id TEXT PRIMARY KEY,
        seller_id TEXT NOT NULL REFERENCES characters(id),
        kind TEXT NOT NULL,
        qty INTEGER NOT NULL CHECK (qty > 0),
        price INTEGER NOT NULL CHECK (price > 0),
        status TEXT NOT NULL CHECK (status IN ('active', 'sold', 'cancelled')),
        buyer_id TEXT,
        created_at INTEGER NOT NULL,
        settled_at INTEGER
      );
      CREATE INDEX market_active ON market_listings(status, kind, created_at);

      -- 成交紀錄:用來限制同一組買賣雙方的往來次數
      CREATE TABLE trade_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        seller_id TEXT NOT NULL,
        buyer_id TEXT NOT NULL,
        gold INTEGER NOT NULL,
        at INTEGER NOT NULL
      );
      CREATE INDEX trade_log_pair ON trade_log(seller_id, buyer_id, at);
    `,
  },
  {
    version: 6,
    sql: `
      ALTER TABLE characters ADD COLUMN is_npc INTEGER NOT NULL DEFAULT 0;

      -- 江湖傳聞:NPC 與世界發生的事,首頁顯示最近幾筆
      CREATE TABLE world_feed (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        at INTEGER NOT NULL,
        kind TEXT NOT NULL,
        text TEXT NOT NULL
      );
    `,
  },
  {
    version: 7,
    sql: `
      ALTER TABLE characters ADD COLUMN gov_points INTEGER NOT NULL DEFAULT 12;
      ALTER TABLE characters ADD COLUMN gov_points_updated_at INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE characters ADD COLUMN faction_left_at INTEGER;

      -- 城池的動態狀態。勢力與城池的靜態資料在 game-data
      CREATE TABLE city_state (
        city_id TEXT PRIMARY KEY,
        faction_id TEXT NOT NULL,
        gold INTEGER NOT NULL CHECK (gold >= 0),
        food INTEGER NOT NULL CHECK (food >= 0),
        troops INTEGER NOT NULL CHECK (troops >= 0),
        agri REAL NOT NULL,
        commerce REAL NOT NULL,
        tech REAL NOT NULL,
        training REAL NOT NULL,
        defense REAL NOT NULL,
        loyalty REAL NOT NULL,
        updated_at INTEGER NOT NULL
      );

      -- 仕官:一個武將同時只能屬於一個勢力
      CREATE TABLE faction_members (
        character_id TEXT PRIMARY KEY REFERENCES characters(id),
        faction_id TEXT NOT NULL,
        joined_at INTEGER NOT NULL,
        contribution INTEGER NOT NULL DEFAULT 0 CHECK (contribution >= 0),
        salary_at INTEGER NOT NULL
      );
      CREATE INDEX faction_members_faction ON faction_members(faction_id);

      -- 戰爭:進軍後等時間到才結算(延遲結算,沒有排程器)
      CREATE TABLE wars (
        id TEXT PRIMARY KEY,
        attacker TEXT NOT NULL,
        defender TEXT NOT NULL,
        from_city TEXT NOT NULL,
        target_city TEXT NOT NULL,
        troops INTEGER NOT NULL CHECK (troops >= 0),
        atk_bonus REAL NOT NULL DEFAULT 0,
        def_bonus REAL NOT NULL DEFAULT 0,
        declared_by TEXT,
        declared_at INTEGER NOT NULL,
        resolves_at INTEGER NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('pending', 'resolved')),
        result TEXT,
        resolved_at INTEGER
      );
      CREATE INDEX wars_status ON wars(status, resolves_at);

      CREATE TABLE war_fights (
        war_id TEXT NOT NULL REFERENCES wars(id),
        character_id TEXT NOT NULL REFERENCES characters(id),
        side TEXT NOT NULL,
        fights INTEGER NOT NULL DEFAULT 0,
        wins INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (war_id, character_id)
      );

      -- 情報:偵察過的城池,在期限內可以看到準確數字
      CREATE TABLE intel (
        character_id TEXT NOT NULL REFERENCES characters(id),
        city_id TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        PRIMARY KEY (character_id, city_id)
      );

      -- 謀略冷卻:同一座城同一種謀略不能連續進行
      CREATE TABLE intrigue_cd (
        city_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        at INTEGER NOT NULL,
        PRIMARY KEY (city_id, kind)
      );

      -- 可挖角的武將:平常待在原本的城,被挖走後會離開一陣子
      CREATE TABLE officers (
        id TEXT PRIMARY KEY,
        city_id TEXT NOT NULL,
        available_at INTEGER NOT NULL DEFAULT 0
      );
    `,
  },
  {
    version: 8,
    sql: `
      -- 兵法:職業、技能、戰術。class_id 為空代表還沒選職業
      ALTER TABLE characters ADD COLUMN class_id TEXT;

      CREATE TABLE learned_skills (
        character_id TEXT NOT NULL REFERENCES characters(id),
        skill_id TEXT NOT NULL,
        PRIMARY KEY (character_id, skill_id)
      );

      -- 戰術(行動判斷)以 JSON 存成一份:owner_kind = 'char' 或 'merc'
      CREATE TABLE tactic_sets (
        owner_kind TEXT NOT NULL CHECK (owner_kind IN ('char', 'merc')),
        owner_id TEXT NOT NULL,
        rules TEXT NOT NULL,
        PRIMARY KEY (owner_kind, owner_id)
      );
    `,
  },
  {
    version: 9,
    sql: `
      ALTER TABLE guilds ADD COLUMN war_wins INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE guilds ADD COLUMN war_losses INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE guilds ADD COLUMN war_last_at INTEGER;
      ALTER TABLE guilds ADD COLUMN war_shield_until INTEGER NOT NULL DEFAULT 0;

      -- 勢力戰的戰隊:隊長與幹部指定,最多 5 人
      CREATE TABLE guild_war_team (
        guild_id TEXT NOT NULL REFERENCES guilds(id),
        character_id TEXT NOT NULL REFERENCES characters(id),
        slot INTEGER NOT NULL,
        PRIMARY KEY (guild_id, character_id)
      );

      CREATE TABLE guild_wars (
        id TEXT PRIMARY KEY,
        attacker TEXT NOT NULL REFERENCES guilds(id),
        defender TEXT NOT NULL REFERENCES guilds(id),
        seed INTEGER NOT NULL,
        attacker_won INTEGER NOT NULL,
        rewarded INTEGER NOT NULL,
        report TEXT NOT NULL,
        rewards TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX guild_wars_pair ON guild_wars(attacker, defender, created_at);
    `,
  },
  {
    version: 10,
    sql: `
      -- 城中行程:武將安排的事,時間到才能回報領獎(絕對時間,懶結算)
      ALTER TABLE characters ADD COLUMN act_kind TEXT;
      ALTER TABLE characters ADD COLUMN act_city TEXT;
      ALTER TABLE characters ADD COLUMN act_started_at INTEGER;
      ALTER TABLE characters ADD COLUMN act_ends_at INTEGER;
      ALTER TABLE characters ADD COLUMN act_hours INTEGER;
      CREATE INDEX characters_city ON characters(city_id);
    `,
  },
  {
    version: 11,
    sql: `
      -- 同城互動:城內聊天、結伴、切磋
      CREATE TABLE city_messages (
        id TEXT PRIMARY KEY,
        city_id TEXT NOT NULL,
        character_id TEXT NOT NULL REFERENCES characters(id),
        text TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX city_messages_city ON city_messages(city_id, created_at);

      -- 結伴:雙向各一列,所以每個人最多一位伴侶
      CREATE TABLE companions (
        character_id TEXT PRIMARY KEY REFERENCES characters(id),
        partner_id TEXT NOT NULL UNIQUE REFERENCES characters(id),
        since INTEGER NOT NULL
      );
      CREATE TABLE companion_invites (
        from_id TEXT NOT NULL REFERENCES characters(id),
        to_id TEXT NOT NULL REFERENCES characters(id),
        created_at INTEGER NOT NULL,
        PRIMARY KEY (from_id, to_id)
      );

      -- 切磋紀錄(用來冷卻、每日上限與雙方的歷史)
      CREATE TABLE spars (
        id TEXT PRIMARY KEY,
        a_id TEXT NOT NULL REFERENCES characters(id),
        b_id TEXT,
        b_name TEXT NOT NULL,
        a_won INTEGER NOT NULL,
        battle_id TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX spars_a ON spars(a_id, created_at);
      CREATE INDEX spars_b ON spars(b_id, created_at);
    `,
  },
  {
    version: 12,
    sql: `
      -- 家鄉(預設是出生地)與旅行日誌
      ALTER TABLE characters ADD COLUMN home_city TEXT;
      ALTER TABLE characters ADD COLUMN home_set_at INTEGER;
      CREATE TABLE travel_log (
        id TEXT PRIMARY KEY,
        character_id TEXT NOT NULL REFERENCES characters(id),
        kind TEXT NOT NULL CHECK (kind IN ('travel', 'home')),
        from_city TEXT NOT NULL,
        to_city TEXT NOT NULL,
        depart_at INTEGER NOT NULL,
        arrive_at INTEGER NOT NULL,
        cost INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX travel_log_char ON travel_log(character_id, depart_at);
      CREATE INDEX travel_log_time ON travel_log(depart_at);
    `,
  },
  {
    version: 13,
    sql: `
      -- 劇情任務:每位玩家對每個劇情任務一列
      CREATE TABLE story_quests (
        character_id TEXT NOT NULL REFERENCES characters(id),
        quest_id TEXT NOT NULL,
        progress INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL CHECK (status IN ('active', 'ready', 'claimed', 'failed')),
        accepted_at INTEGER NOT NULL,
        done_at INTEGER,
        PRIMARY KEY (character_id, quest_id)
      );
    `,
  },
  {
    version: 14,
    sql: `
      -- 劇情任務的分支選擇(領獎時決定)
      ALTER TABLE story_quests ADD COLUMN choice TEXT;
    `,
  },
  {
    version: 15,
    sql: `
      -- 客棧:上次住宿時間(冷卻用)
      ALTER TABLE characters ADD COLUMN inn_at INTEGER;
    `,
  },
  {
    version: 16,
    sql: `
      -- 行動力:出征、關隘、政務三種點數合併成一個資源池(沿用 exp_points 欄位,上限 30)。
      -- 舊的 dungeon_points(每點相當於 3 點行動力)與 gov_points 只取較大者折算,舊欄位停用但保留。
      UPDATE characters SET exp_points = MIN(30, MAX(exp_points, dungeon_points * 3, gov_points));
    `,
  },
  {
    version: 17,
    sql: `
      -- 小隊併入勢力:自建小隊成為勢力下的小隊。faction_id = 小隊效力的勢力(隊長仕官的勢力;NPC 小隊固定)。
      ALTER TABLE guilds ADD COLUMN faction_id TEXT;
      UPDATE guilds SET faction_id = (SELECT faction_id FROM faction_members WHERE character_id = guilds.leader_id);
      UPDATE guilds SET faction_id = 'jing' WHERE id = 'g_wind';
      UPDATE guilds SET faction_id = 'ji' WHERE id = 'g_iron';
      UPDATE guilds SET faction_id = 'yu' WHERE id = 'g_moon';
      -- 成員與小隊效力的勢力不同(已仕官於別的勢力)的,退出小隊與戰隊
      DELETE FROM guild_war_team WHERE EXISTS (
        SELECT 1 FROM guild_members gm JOIN guilds g ON g.id = gm.guild_id JOIN faction_members fm ON fm.character_id = gm.character_id
        WHERE gm.character_id = guild_war_team.character_id AND g.faction_id IS NOT NULL AND fm.faction_id != g.faction_id AND gm.role != 'leader');
      DELETE FROM guild_members WHERE role != 'leader' AND EXISTS (
        SELECT 1 FROM guilds g JOIN faction_members fm ON fm.character_id = guild_members.character_id
        WHERE g.id = guild_members.guild_id AND g.faction_id IS NOT NULL AND fm.faction_id != g.faction_id);
    `,
  },
  {
    version: 18,
    sql: `
      -- 三國人生第一期:交情、見聞、年表
      -- 交情:玩家對每位歷史人物一個數值。day_key / day_gain 是每日上限用(每 24 遊戲小時一格)。
      CREATE TABLE bonds (
        character_id TEXT NOT NULL REFERENCES characters(id),
        figure_id TEXT NOT NULL,
        points REAL NOT NULL DEFAULT 0 CHECK (points >= 0),
        day_key INTEGER NOT NULL DEFAULT 0,
        day_gain REAL NOT NULL DEFAULT 0,
        met_at INTEGER NOT NULL,
        PRIMARY KEY (character_id, figure_id)
      );
      -- 見聞錄:(角色, 觸發, 戳記) 唯一,同一次觸發不會結算兩次
      CREATE TABLE encounter_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        character_id TEXT NOT NULL REFERENCES characters(id),
        encounter_id TEXT NOT NULL,
        trigger TEXT NOT NULL,
        stamp TEXT NOT NULL,
        city_id TEXT NOT NULL,
        day_key INTEGER NOT NULL,
        title TEXT NOT NULL,
        text TEXT NOT NULL,
        reward TEXT NOT NULL,
        at INTEGER NOT NULL,
        UNIQUE (character_id, trigger, stamp)
      );
      CREATE INDEX encounter_log_character ON encounter_log(character_id, at);
      -- 年表:玩家做過的事。uniq 不為空時全服只會有一筆(「第一位」用)
      CREATE TABLE chronicle (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        at INTEGER NOT NULL,
        year INTEGER NOT NULL,
        month INTEGER NOT NULL,
        kind TEXT NOT NULL,
        city_id TEXT,
        faction_id TEXT,
        character_id TEXT,
        uniq TEXT UNIQUE,
        text TEXT NOT NULL
      );
      CREATE INDEX chronicle_city ON chronicle(city_id, id);
    `,
  },
  {
    version: 19,
    sql: `
      -- 三國人生第二期:招牌特技。學過的特技永久保留;slot 不為空的才裝著(每個槽最多一個)
      CREATE TABLE character_traits (
        character_id TEXT NOT NULL REFERENCES characters(id),
        trait_id TEXT NOT NULL,
        source_figure TEXT NOT NULL,
        learned_at INTEGER NOT NULL,
        slot INTEGER CHECK (slot IS NULL OR slot >= 1),
        PRIMARY KEY (character_id, trait_id)
      );
      CREATE UNIQUE INDEX character_traits_slot ON character_traits(character_id, slot) WHERE slot IS NOT NULL;
    `,
  },
  {
    version: 20,
    sql: `
      -- 三國人生第三期:拔擢、名師、師承
      -- 部將多了名師(歷史人物 id)與繼承到的招牌特技;酒館招來的兩欄都是空的
      ALTER TABLE mercenaries ADD COLUMN mentor TEXT;
      ALTER TABLE mercenaries ADD COLUMN trait_id TEXT;
      -- 可造之材:found = 還沒開始培養;training = 培養中(role、mentor、ready_at 有值)。出師後這一筆會刪掉
      CREATE TABLE prospects (
        id TEXT PRIMARY KEY,
        character_id TEXT NOT NULL REFERENCES characters(id),
        name TEXT NOT NULL,
        source TEXT NOT NULL,
        found_at INTEGER NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('found', 'training')),
        role TEXT CHECK (role IS NULL OR role IN ('tank', 'dps', 'healer', 'support')),
        mentor TEXT,
        ready_at INTEGER
      );
      CREATE INDEX prospects_character ON prospects(character_id);
      -- 名師帶完一名門生後的冷卻
      CREATE TABLE mentor_cooldowns (
        character_id TEXT NOT NULL REFERENCES characters(id),
        figure_id TEXT NOT NULL,
        until INTEGER NOT NULL,
        PRIMARY KEY (character_id, figure_id)
      );
    `,
  },
  {
    version: 21,
    sql: `
      -- 助陣:名將陪闖一趟關隘之後的冷卻
      CREATE TABLE assist_cooldowns (
        character_id TEXT NOT NULL REFERENCES characters(id),
        figure_id TEXT NOT NULL,
        until INTEGER NOT NULL,
        PRIMARY KEY (character_id, figure_id)
      );
    `,
  },
  {
    version: 22,
    sql: `
      -- 每週試煉:這趟關隘接受了哪個試煉(沒有就是 NULL);每人每週只有第一次通關有額外獎勵
      ALTER TABLE dungeon_runs ADD COLUMN trial TEXT;
      CREATE TABLE trial_clears (
        character_id TEXT NOT NULL REFERENCES characters(id),
        week_key INTEGER NOT NULL,
        trial_id TEXT NOT NULL,
        dungeon_id TEXT NOT NULL,
        cleared_at INTEGER NOT NULL,
        PRIMARY KEY (character_id, week_key)
      );
    `,
  },
  {
    version: 23,
    sql: `
      -- 每個遊戲日的「第一次」:首勝、第一道內政指令(各給一點玉石)
      CREATE TABLE daily_firsts (
        character_id TEXT NOT NULL REFERENCES characters(id),
        kind TEXT NOT NULL,
        day_key INTEGER NOT NULL,
        PRIMARY KEY (character_id, kind, day_key)
      );
    `,
  },
  {
    version: 24,
    sql: `
      -- 評定:每期領一件差事(一期一筆);器重;屬性歷練(考核甲等才有,和訓練分開算)
      CREATE TABLE council_terms (
        character_id TEXT NOT NULL REFERENCES characters(id),
        period_key INTEGER NOT NULL,
        mission_id TEXT NOT NULL,
        pledge TEXT NOT NULL,
        target INTEGER NOT NULL CHECK (target >= 1),
        progress INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL CHECK (status IN ('active', 'done')),
        taken_at INTEGER NOT NULL,
        settled_at INTEGER,
        result TEXT,
        seen INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (character_id, period_key)
      );
      CREATE TABLE council_state (
        character_id TEXT PRIMARY KEY REFERENCES characters(id),
        faction_id TEXT NOT NULL DEFAULT '',
        favor INTEGER NOT NULL DEFAULT 0 CHECK (favor >= 0),
        reroll_key INTEGER NOT NULL DEFAULT -1,
        rerolls INTEGER NOT NULL DEFAULT 0
      );
      ALTER TABLE characters ADD COLUMN g_str INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE characters ADD COLUMN g_dex INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE characters ADD COLUMN g_agi INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE characters ADD COLUMN g_con INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE characters ADD COLUMN g_cha INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE characters ADD COLUMN g_int INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    version: 25,
    sql: `
      -- 志向:目前走哪一條路;每條路立名到第幾階(換路不會消失)
      CREATE TABLE ambitions (
        character_id TEXT PRIMARY KEY REFERENCES characters(id),
        path TEXT NOT NULL,
        chosen_at INTEGER NOT NULL
      );
      CREATE TABLE ambition_stages (
        character_id TEXT NOT NULL REFERENCES characters(id),
        path TEXT NOT NULL,
        stage INTEGER NOT NULL CHECK (stage >= 1),
        claimed_at INTEGER NOT NULL,
        PRIMARY KEY (character_id, path, stage)
      );
    `,
  },
  {
    version: 26,
    sql: `
      -- 拜訪:同一位人物一個遊戲日只能拜訪一次
      CREATE TABLE visits (
        character_id TEXT NOT NULL REFERENCES characters(id),
        figure_id TEXT NOT NULL,
        day_key INTEGER NOT NULL,
        kind TEXT NOT NULL,
        text TEXT NOT NULL,
        at INTEGER NOT NULL,
        PRIMARY KEY (character_id, figure_id, day_key)
      );
      CREATE INDEX visits_day ON visits(character_id, day_key);
      -- 結義:elder = 1 表示對方是兄姊;mourned_at 是他離世後寄出遺贈的時間
      CREATE TABLE sworn (
        character_id TEXT NOT NULL REFERENCES characters(id),
        figure_id TEXT NOT NULL,
        elder INTEGER NOT NULL,
        city_id TEXT NOT NULL,
        at INTEGER NOT NULL,
        mourned_at INTEGER,
        PRIMARY KEY (character_id, figure_id)
      );
      -- 宿敵:同時只有一位進行中;streak 是敗給他的場數(鬥志用),last_day 是上次對決的遊戲日
      CREATE TABLE rivals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        character_id TEXT NOT NULL REFERENCES characters(id),
        figure_id TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('active', 'settled', 'abandoned', 'lapsed')),
        wins INTEGER NOT NULL DEFAULT 0,
        losses INTEGER NOT NULL DEFAULT 0,
        streak INTEGER NOT NULL DEFAULT 0,
        last_day INTEGER NOT NULL DEFAULT -1,
        started_at INTEGER NOT NULL,
        ended_at INTEGER
      );
      CREATE UNIQUE INDEX rivals_active ON rivals(character_id) WHERE status = 'active';
      CREATE INDEX rivals_char ON rivals(character_id, figure_id);
    `,
  },
  {
    version: 27,
    sql: `
      -- 人物主動來往(來信、登門、求助)。
      -- status:open 等你回應、active 你答應的事進行中、done 做到了、answered 當場了結、failed 失信、expired 沒理會
      CREATE TABLE approaches (
        id TEXT PRIMARY KEY,
        character_id TEXT NOT NULL REFERENCES characters(id),
        figure_id TEXT NOT NULL,
        def_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('open', 'active', 'done', 'answered', 'failed', 'expired')),
        day_key INTEGER NOT NULL,
        city_id TEXT NOT NULL,
        target_city TEXT,
        option_id TEXT,
        progress INTEGER NOT NULL DEFAULT 0,
        amount INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        due_at INTEGER,
        ended_at INTEGER,
        result TEXT,
        seen INTEGER NOT NULL DEFAULT 1
      );
      CREATE INDEX approaches_char ON approaches(character_id, status);
      -- 每個角色每個遊戲日只擲一次
      CREATE TABLE approach_state (
        character_id TEXT PRIMARY KEY REFERENCES characters(id),
        last_day INTEGER NOT NULL
      );
    `,
  },
  {
    version: 28,
    sql: `
      -- 往事:recall 是這次來往提起的那句話(來的時候就定下);bond_delta 是這件事了結時交情的增減(日後被提起時用)
      ALTER TABLE approaches ADD COLUMN recall TEXT;
      ALTER TABLE approaches ADD COLUMN bond_delta REAL NOT NULL DEFAULT 0;
      CREATE INDEX approaches_figure ON approaches(character_id, figure_id, ended_at);
    `,
  },
  {
    version: 29,
    sql: `
      -- 酒館任務拿掉了(獎勵併進評定)。進行中的任務直接補發金幣獎勵,然後清空。
      UPDATE characters SET gold = gold + COALESCE((
        SELECT SUM(CASE template_id WHEN 'q_rats' THEN 60 WHEN 'q_first_wins' THEN 50 WHEN 'q_boars' THEN 120 WHEN 'q_level5' THEN 100 WHEN 'q_wolves' THEN 220 WHEN 'q_arena3' THEN 250 WHEN 'q_find_gear' THEN 150 WHEN 'q_bandits' THEN 420 WHEN 'q_tiger' THEN 480 WHEN 'q_chief' THEN 900 WHEN 'q_level10' THEN 300 WHEN 'q_turban' THEN 800 WHEN 'q_win25' THEN 700 WHEN 'q_expedition15' THEN 400 WHEN 'q_turban_chief' THEN 2500 WHEN 'q_arena10' THEN 1000 WHEN 'q_level20' THEN 1500 WHEN 'q_forge_first' THEN 300 WHEN 'q_cao_tomb' THEN 1200 WHEN 'q_tomb_lord' THEN 800 WHEN 'q_altar' THEN 3000 WHEN 'q_any_kills' THEN 150 ELSE 0 END)
        FROM quests WHERE quests.character_id = characters.id AND quests.status IN ('active', 'ready')
      ), 0);
      DELETE FROM quests;
    `,
  },
  {
    version: 30,
    sql: `
      -- 階段 28 拿掉了市集、謀略、拔擢、勢力戰、城內行程。表都留著,只把進行中的東西了結。
      -- 市集:還在架上的材料退回賣家。
      INSERT INTO materials (character_id, kind, count)
        SELECT seller_id, kind, SUM(qty) FROM market_listings WHERE status = 'active' GROUP BY seller_id, kind
        ON CONFLICT(character_id, kind) DO UPDATE SET count = count + excluded.count;
      UPDATE market_listings SET status = 'cancelled' WHERE status = 'active';
      -- 城內行程:清掉進行中的安排。
      UPDATE characters SET act_kind = NULL, act_city = NULL, act_started_at = NULL, act_ends_at = NULL, act_hours = NULL;
      -- 評定:進行中的「行間用計」差事作廢,這一期可以重新挑。
      DELETE FROM council_terms WHERE mission_id = 'intrigue' AND status = 'active';
      DELETE FROM prospects;
      DELETE FROM intel;
      DELETE FROM intrigue_cd;
      DELETE FROM guild_war_team;
    `,
  },
  {
    version: 31,
    sql: `
      -- 階段 29 拿掉了結伴與定居。表與欄位都留著,只把資料清掉;定居花過的金幣退回。
      UPDATE characters SET gold = gold + COALESCE((SELECT SUM(cost) FROM travel_log WHERE travel_log.character_id = characters.id AND travel_log.kind = 'home'), 0);
      DELETE FROM travel_log WHERE kind = 'home';
      UPDATE characters SET home_city = NULL, home_set_at = NULL;
      DELETE FROM companions;
      DELETE FROM companion_invites;
    `,
  },
  {
    version: 32,
    sql: `
      -- 階段 30:刪掉階段 27–29 拿掉的系統留下來、已經沒有程式讀寫的表與欄位。
      DROP TABLE IF EXISTS quests;
      DROP TABLE IF EXISTS trial_clears;
      DROP TABLE IF EXISTS market_listings;
      DROP TABLE IF EXISTS intel;
      DROP TABLE IF EXISTS intrigue_cd;
      DROP TABLE IF EXISTS officers;
      DROP TABLE IF EXISTS guild_war_team;
      DROP TABLE IF EXISTS guild_wars;
      DROP TABLE IF EXISTS companions;
      DROP TABLE IF EXISTS companion_invites;
      DROP TABLE IF EXISTS encounter_log;
      DROP TABLE IF EXISTS prospects;
      DROP TABLE IF EXISTS mentor_cooldowns;
      ALTER TABLE characters DROP COLUMN dungeon_points;
      ALTER TABLE characters DROP COLUMN dungeon_points_updated_at;
      ALTER TABLE characters DROP COLUMN gov_points;
      ALTER TABLE characters DROP COLUMN gov_points_updated_at;
      ALTER TABLE characters DROP COLUMN act_kind;
      ALTER TABLE characters DROP COLUMN act_city;
      ALTER TABLE characters DROP COLUMN act_started_at;
      ALTER TABLE characters DROP COLUMN act_ends_at;
      ALTER TABLE characters DROP COLUMN act_hours;
      ALTER TABLE characters DROP COLUMN home_city;
      ALTER TABLE characters DROP COLUMN home_set_at;
      ALTER TABLE dungeon_runs DROP COLUMN trial;
      ALTER TABLE guilds DROP COLUMN war_wins;
      ALTER TABLE guilds DROP COLUMN war_losses;
      ALTER TABLE guilds DROP COLUMN war_last_at;
      ALTER TABLE guilds DROP COLUMN war_shield_until;
    `,
  },
  {
    version: 33,
    sql: `
      -- 階段 31:戰術改成全自動,自訂的戰術不再使用。
      DROP TABLE IF EXISTS tactic_sets;
    `,
  },
];

export type Db = DatabaseSync;

export function openDb(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  migrate(db);
  return db;
}

function migrate(db: Db): void {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL)');
  const row = db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get() as { v: number | null };
  const current = row.v ?? 0;
  for (const m of MIGRATIONS) {
    if (m.version <= current) continue;
    db.exec('BEGIN');
    try {
      db.exec(m.sql);
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(m.version, Date.now());
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
}

/** 在單一交易中執行。成功才提交,丟出例外就整筆回滾。 */
export function transaction<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
