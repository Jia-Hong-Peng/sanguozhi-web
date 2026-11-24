import type { Activity, EncounterTrigger, MaterialKind } from '@sgz/core';

/**
 * 見聞:行程、切磋、旅行抵達時有機率遇到的小事。全部原創。
 * 獎勵都很小(以「場出征金幣」「升級所需經驗的比例」計),不取代出征。
 * 文字裡的 {city} 會換成所在城名,{figure} 會換成同城一位歷史人物的名字。
 */
export interface EncounterDef {
  id: string;
  title: string;
  text: string;
  triggers: EncounterTrigger[];
  weight: number;
  /** 只在這些城出現 */
  cities?: string[];
  /** 只在這些遊戲月份出現(1–12) */
  months?: number[];
  /** 只在做這些行程時出現(trigger 為 activity 時才看) */
  activities?: Activity[];
  /** 城裡要有歷史人物才會出現;獎勵包含和他的交情 */
  needFigure?: boolean;
  /** 要已經仕官 */
  needFaction?: boolean;
  reward: {
    /** 幾場同等級出征的金幣 */
    goldFights?: number;
    /** 升級所需經驗的比例 */
    expPct?: number;
    material?: MaterialKind;
    materialCount?: number;
    fame?: number;
    /** 回復最大生命的比例 */
    healPct?: number;
  };
}

const e = (d: EncounterDef): EncounterDef => d;

export const encounters: EncounterDef[] = [
  // ---- 行程中 ----
  e({ id: 'en_old_soldier', title: '老兵指點', text: '校場邊一名斷了兩指的老兵看你練了半晌,走過來替你把握槍的手往後挪了一寸。', triggers: ['activity'], activities: ['drill'], weight: 10, reward: { expPct: 0.02 } }),
  e({ id: 'en_broken_post', title: '打斷木樁', text: '你一記沒收住,把練功的木樁劈成兩半。管事的搖頭,卻讓你把裡頭嵌的鐵箍帶走。', triggers: ['activity'], activities: ['drill'], weight: 8, reward: { material: 'iron', materialCount: 1 } }),
  e({ id: 'en_rival_youth', title: '少年挑戰', text: '一個不服氣的少年硬要和你過招,三招之後抱拳認輸,逢人便說{city}來了個厲害人物。', triggers: ['activity'], activities: ['drill'], weight: 6, reward: { fame: 1, expPct: 0.01 } }),
  e({ id: 'en_herb_woman', title: '採藥婦人', text: '歇腳的客店裡,一位採藥的婦人見你氣色不好,分了你半包自己曬的草藥。', triggers: ['activity'], activities: ['rest'], weight: 10, reward: { healPct: 0.1 } }),
  e({ id: 'en_good_dream', title: '一夜好眠', text: '難得一夜無夢。醒來時窗外有人在掃雪,你覺得渾身的舊傷都鬆了些。', triggers: ['activity'], activities: ['rest'], months: [11, 12, 1, 2], weight: 8, reward: { healPct: 0.12 } }),
  e({ id: 'en_storyteller', title: '說書人', text: '茶肆裡的說書人正講到前朝名將的故事,你聽得入神,不知不覺記下了幾句兵家的話。', triggers: ['activity'], activities: ['rest', 'gossip'], weight: 8, reward: { expPct: 0.015 } }),
  e({ id: 'en_lucky_deal', title: '撿到便宜', text: '一個急著出城的行商把貨壓價脫手,你轉手就賣給了隔壁鋪子。', triggers: ['activity'], activities: ['trade'], weight: 10, reward: { goldFights: 2 } }),
  e({ id: 'en_hide_trader', title: '皮貨販子', text: '北邊來的皮貨販子算錯了帳,多塞給你一張鞣好的皮子,走遠了才想起來。', triggers: ['activity'], activities: ['trade'], weight: 8, reward: { material: 'leather', materialCount: 1 } }),
  e({ id: 'en_fair_scale', title: '秤頭公道', text: '你把多收的幾枚錢追上去還給買主。隔天,半條街都知道你做買賣不欺人。', triggers: ['activity'], activities: ['trade'], weight: 6, reward: { fame: 1 } }),
  e({ id: 'en_harvest_market', title: '秋市', text: '{city}的秋市人擠人,你擺的攤子不到午後就賣空了。', triggers: ['activity'], activities: ['trade'], months: [8, 9, 10], weight: 8, reward: { goldFights: 3 } }),
  e({ id: 'en_wall_crack', title: '城牆的裂縫', text: '巡到西北角,你發現牆根一道被雜草遮住的裂縫,叫人連夜補上。守將記了你一筆。', triggers: ['activity'], activities: ['patrol'], needFaction: true, weight: 10, reward: { fame: 1, expPct: 0.01 } }),
  e({ id: 'en_night_thief', title: '夜賊', text: '巡夜時撞見一個翻牆的賊,你追了三條巷子把人按住。失主硬塞給你一些謝禮。', triggers: ['activity'], activities: ['patrol'], needFaction: true, weight: 8, reward: { goldFights: 2 } }),
  e({ id: 'en_tavern_rumor', title: '酒後真言', text: '鄰桌的驛卒喝多了,把沿途看到的事全說了出來,你默默記在心裡。', triggers: ['activity'], activities: ['gossip'], weight: 10, reward: { expPct: 0.015 } }),
  e({ id: 'en_lost_letter', title: '遺落的書信', text: '你在驛站的草料堆裡撿到一封沒封口的家書,託人送回去,對方回贈了一點盤纏。', triggers: ['activity'], activities: ['gossip'], weight: 6, reward: { goldFights: 1, fame: 1 } }),

  // ---- 同城的名將 ----
  e({ id: 'en_figure_nod', title: '點頭之交', text: '你在街上和{figure}擦身而過。他似乎認出了你,停下來問了幾句近況。', triggers: ['activity', 'arrive'], needFigure: true, weight: 12, reward: {} }),
  e({ id: 'en_figure_watch', title: '有人在看', text: '你收勢回頭,才發現{figure}不知在場邊站了多久。他什麼也沒說,只是點了點頭才走。', triggers: ['activity', 'spar'], activities: ['drill'], needFigure: true, weight: 12, reward: { expPct: 0.01 } }),
  e({ id: 'en_figure_wine', title: '一碗酒', text: '{figure}的隨從送來一碗酒,說是主人見你今日辛苦。你一飲而盡。', triggers: ['activity', 'spar'], needFigure: true, weight: 10, reward: { healPct: 0.05 } }),
  e({ id: 'en_figure_advice', title: '一句話', text: '比試過後,{figure}指出你換氣時肩膀會先動。你回去想了一夜。', triggers: ['spar'], needFigure: true, weight: 14, reward: { expPct: 0.02 } }),
  e({ id: 'en_figure_errand', title: '順手之勞', text: '{figure}府上的人正愁找不到人搬一批軍械,你捲起袖子就幫了。', triggers: ['activity', 'arrive'], needFigure: true, weight: 8, reward: { goldFights: 1 } }),

  // ---- 切磋之後 ----
  e({ id: 'en_spar_crowd', title: '圍觀的人', text: '這一場比試引來不少人圍觀,散場時還有人在學你剛才那一招。', triggers: ['spar'], weight: 10, reward: { fame: 1 } }),
  e({ id: 'en_spar_insight', title: '忽有所悟', text: '收手的一瞬間,你忽然明白了對方那一步為什麼要退。', triggers: ['spar'], weight: 10, reward: { expPct: 0.02 } }),
  e({ id: 'en_spar_wager', title: '旁人的賭注', text: '有人押你贏,散場後笑嘻嘻地分了你一份。', triggers: ['spar'], weight: 6, reward: { goldFights: 1 } }),

  // ---- 抵達 ----
  e({ id: 'en_gate_guard', title: '城門口', text: '守門的兵丁查驗過所時多看了你兩眼:「聽過你的名字。進去吧。」', triggers: ['arrive'], weight: 8, reward: { fame: 1 } }),
  e({ id: 'en_road_bandit', title: '路上的毛賊', text: '快到{city}時,兩個毛賊想攔路,看清你的兵器後丟下包袱就跑。', triggers: ['arrive'], weight: 10, reward: { goldFights: 2 } }),
  e({ id: 'en_road_caravan', title: '同路的商隊', text: '你和一支商隊同行了半日,替他們趕走野狗,領隊送了你一塊生鐵。', triggers: ['arrive'], weight: 8, reward: { material: 'iron', materialCount: 1 } }),
  e({ id: 'en_road_hunter', title: '山裡的獵戶', text: '借宿的獵戶教你怎麼從腳印看出野獸走了多久,臨走還塞給你一張皮子。', triggers: ['arrive'], weight: 8, reward: { material: 'leather', materialCount: 1, expPct: 0.01 } }),
  e({ id: 'en_road_rain', title: '避雨', text: '半路遇雨,你在破廟裡和幾個趕路人烤火,聽了一夜各地的事。', triggers: ['arrive'], months: [4, 5, 6, 7], weight: 8, reward: { expPct: 0.015 } }),
  e({ id: 'en_river_ferry', title: '渡口', text: '{city}的渡口,老船夫認得每一條暗流。你幫他撐了一程,他說了許多江上的舊事。', triggers: ['arrive'], cities: ['jiangling', 'jiangxia', 'jianye', 'changsha'], weight: 10, reward: { expPct: 0.02 } }),
  e({ id: 'en_capital_stele', title: '太學的石經', text: '你在洛陽太學門外的石碑前站了很久,把認得的字都讀了一遍。', triggers: ['arrive', 'activity'], cities: ['luoyang'], weight: 10, reward: { expPct: 0.025 } }),
  e({ id: 'en_west_horse', title: '西邊的馬市', text: '{city}的馬市上,一個羌人馬販教你怎麼看馬的牙口。你幫他翻譯了一筆買賣。', triggers: ['arrive', 'activity'], cities: ['changan', 'tianshui'], weight: 10, reward: { goldFights: 2 } }),
  e({ id: 'en_shu_road', title: '棧道', text: '走過最險的一段棧道後,你回頭看了一眼,覺得往後沒什麼路是走不過去的。', triggers: ['arrive'], cities: ['hanzhong', 'chengdu'], weight: 10, reward: { expPct: 0.02, fame: 1 } }),
  e({ id: 'en_north_wind', title: '朔風', text: '{city}的風像刀子。城頭的老卒分了你一口烈酒,說這裡的人都是這麼熬過冬天的。', triggers: ['arrive', 'activity'], cities: ['beiping', 'jinyang', 'ye'], months: [10, 11, 12, 1, 2], weight: 10, reward: { healPct: 0.08 } }),
  // ---- 第二批(內容加量)----
  // 練武
  e({ id: 'en_dawn_drill', title: '天沒亮的校場', text: '你到校場時天還沒亮,已經有人在練了。兩個人誰也沒說話,各練各的,練到太陽出來才互相點了點頭。', triggers: ['activity'], activities: ['drill'], weight: 10, reward: { expPct: 0.02 } }),
  e({ id: 'en_bow_string', title: '弓弦', text: '借來的弓拉到一半,弦斷了。弓匠看了看你的手,說不是弓的毛病,另外替你上了一條更硬的弦,還送了你剩下的牛筋。', triggers: ['activity'], activities: ['drill'], weight: 8, reward: { material: 'leather', materialCount: 1, expPct: 0.01 } }),
  e({ id: 'en_sand_table', title: '沙盤', text: '幾個小校圍著沙盤爭得面紅耳赤。你在旁邊看了一會,伸手把一面小旗往河邊挪了挪,他們忽然都不吵了。', triggers: ['activity'], activities: ['drill', 'patrol'], weight: 8, reward: { expPct: 0.02, fame: 1 } }),
  e({ id: 'en_heavy_stone', title: '石鎖', text: '{city}校場角落有一只沒人舉得起來的石鎖。你也沒舉起來,但比上個月多離地了一寸。', triggers: ['activity'], activities: ['drill'], weight: 8, reward: { expPct: 0.015 } }),
  // 靜養
  e({ id: 'en_quiet_rain', title: '聽雨', text: '下了一整天的雨。你什麼也沒做,只是坐在簷下聽,傷口好像也跟著安靜下來了。', triggers: ['activity'], activities: ['rest'], months: [3, 4, 5, 6, 7, 8], weight: 10, reward: { healPct: 0.1 } }),
  e({ id: 'en_hot_soup', title: '一碗熱湯', text: '客舍的老闆娘見你臉色不好,不由分說端來一碗羊肉湯,錢也不肯多收。', triggers: ['activity'], activities: ['rest'], weight: 10, reward: { healPct: 0.08 } }),
  e({ id: 'en_old_wound', title: '舊傷', text: '陰天時舊傷又痠了起來。隔壁的老郎中教了你一套拉筋的法子,說不治病,但能讓你少受點罪。', triggers: ['activity'], activities: ['rest'], weight: 8, reward: { healPct: 0.06, expPct: 0.01 } }),
  e({ id: 'en_winter_stove', title: '圍爐', text: '天冷,客舍裡的人都擠到火爐邊。有人拿出半袋炒豆,大家分著吃,說的全是各自家鄉過年的事。', triggers: ['activity'], activities: ['rest', 'gossip'], months: [11, 12, 1, 2], weight: 10, reward: { healPct: 0.05, expPct: 0.01 } }),
  // 經商
  e({ id: 'en_salt_price', title: '鹽價', text: '你聽說北邊的路斷了,先一步把手上的鹽留著沒賣。過了兩天,果然漲了。', triggers: ['activity'], activities: ['trade'], weight: 10, reward: { goldFights: 2 } }),
  e({ id: 'en_bad_coin', title: '剪邊錢', text: '找回來的錢裡混了幾枚剪過邊的。你沒聲張,只是把錢推回去,對方臉一紅,換了足重的,還多添了一枚。', triggers: ['activity'], activities: ['trade'], weight: 8, reward: { goldFights: 1, fame: 1 } }),
  e({ id: 'en_ore_cart', title: '翻倒的礦車', text: '一輛運礦的牛車在市口翻了,你幫著把車扶正。車主謝過你,從車上挑了一塊成色好的給你。', triggers: ['activity'], activities: ['trade', 'patrol'], weight: 8, reward: { material: 'iron', materialCount: 1 } }),
  e({ id: 'en_jade_peddler', title: '賣玉的行腳商', text: '一個行腳商攤上全是碎玉,說是琢壞的邊角。你挑了半天,他見你識貨,索性把最好的一片送你交個朋友。', triggers: ['activity'], activities: ['trade'], weight: 6, reward: { material: 'jade', materialCount: 1 } }),
  e({ id: 'en_spring_fair', title: '春市', text: '{city}開春的頭一場市集,賣種子的、賣農具的、賣小雞的擠成一片。你的貨不到半日就賣完了。', triggers: ['activity'], activities: ['trade'], months: [2, 3, 4], weight: 12, reward: { goldFights: 3 } }),
  // 巡視
  e({ id: 'en_well_dispute', title: '搶水', text: '兩個里為了一口井吵到要動鋤頭。你讓他們輪著日子打水,又叫人把井台修高。吵的人散了,記事的小吏多看了你一眼。', triggers: ['activity'], activities: ['patrol'], needFaction: true, weight: 10, reward: { fame: 1, expPct: 0.015 } }),
  e({ id: 'en_granary_rat', title: '倉裡的洞', text: '巡到糧倉後牆,你發現一個被草蓋住的洞,不是老鼠打的。你沒有聲張,只把這件事報給了管倉的。', triggers: ['activity'], activities: ['patrol'], needFaction: true, weight: 8, reward: { goldFights: 2, fame: 1 } }),
  e({ id: 'en_watch_fire', title: '烽燧', text: '城外烽燧的柴堆受了潮。守燧的兩個兵說報過好幾次沒人理,你陪他們把柴全翻出來曬了一下午。', triggers: ['activity'], activities: ['patrol'], weight: 8, reward: { expPct: 0.02 } }),
  // 打聽
  e({ id: 'en_blind_singer', title: '瞽者的曲子', text: '酒肆角落的瞽者彈著一支你沒聽過的曲子,唱的是很多年前在這裡打過的一場仗。唱完他問:客人是外地來的吧?', triggers: ['activity'], activities: ['gossip'], weight: 10, reward: { expPct: 0.02 } }),
  e({ id: 'en_map_seller', title: '賣圖的人', text: '一個落魄書生兜售手繪的山川圖。圖畫得不準,但旁邊密密麻麻註著哪裡有水、哪裡能藏人。你買下了。', triggers: ['activity'], activities: ['gossip'], weight: 8, reward: { expPct: 0.025 } }),
  e({ id: 'en_wrong_rumor', title: '傳錯的話', text: '滿城都在傳某位大人要來了,你一路問下去,發現源頭只是一個驛卒隨口的一句牢騷。你笑了笑,沒有戳破。', triggers: ['activity'], activities: ['gossip'], weight: 8, reward: { expPct: 0.015 } }),
  // 名將
  e({ id: 'en_figure_chess', title: '觀棋', text: '{figure}在廊下和人對弈。你站著看完一局,他忽然問你剛才第三十手換了你會怎麼下。你答了,他沒說對也沒說不對。', triggers: ['activity'], needFigure: true, weight: 8, reward: { expPct: 0.02 } }),
  e({ id: 'en_figure_horse', title: '牽馬', text: '{figure}的馬在{city}街上受了驚,你正好在旁邊,一把拉住了韁繩。他下馬謝你,問了你的名字。', triggers: ['activity', 'arrive'], needFigure: true, weight: 8, reward: { fame: 1 } }),
  e({ id: 'en_figure_letter', title: '代筆', text: '{figure}帳下一個不識字的老兵想給家裡捎信,你替他寫了。{figure}路過看了一眼,說:字不怎麼樣,話寫得實在。', triggers: ['activity'], needFigure: true, weight: 6, reward: { expPct: 0.015, fame: 1 } }),
  // 切磋
  e({ id: 'en_spar_bruise', title: '瘀青', text: '這一場打完,你的手臂青了一大塊。對手遞過來一罐藥酒,說他師父當年也是這樣一路打過來的。', triggers: ['spar'], weight: 10, reward: { healPct: 0.06, expPct: 0.01 } }),
  e({ id: 'en_spar_child', title: '偷學', text: '你們過招時,牆頭上趴著幾個孩子。打完之後,他們已經拿著竹竿有模有樣地比劃起來了。', triggers: ['spar'], weight: 8, reward: { fame: 1 } }),
  // 旅途
  e({ id: 'en_road_bridge', title: '斷橋', text: '往{city}的橋被水沖斷了。你和幾個趕路的人砍了樹搭起便橋,過河時大家都讓你先走。', triggers: ['arrive'], months: [5, 6, 7, 8], weight: 8, reward: { expPct: 0.015, fame: 1 } }),
  e({ id: 'en_road_inn', title: '野店', text: '路邊野店只剩一間房,你讓給了帶著孩子的一家人,自己在馬棚將就了一夜。天亮時店家沒收你的草料錢。', triggers: ['arrive'], weight: 8, reward: { goldFights: 1, fame: 1 } }),
  e({ id: 'en_road_grave', title: '路旁的墳', text: '路旁有一座沒有碑的新墳,前頭插著半截斷槍。你停下來,把槍扶正,繼續趕路。', triggers: ['arrive'], weight: 6, reward: { expPct: 0.015 } }),
  e({ id: 'en_road_deer', title: '鹿', text: '清晨的霧裡站著一頭鹿,離你不過十步。你們互相看了很久,牠先轉身走了。那一整天你的腳步都很輕。', triggers: ['arrive'], months: [9, 10, 11], weight: 6, reward: { healPct: 0.05 } }),
  // 地方
  e({ id: 'en_east_tide', title: '江潮', text: '{city}的人說,看懂了潮水就看懂了水戰的一半。你在江邊坐到潮退,鞋全濕了,心裡卻記下了幾件事。', triggers: ['arrive', 'activity'], cities: ['jianye', 'jiangxia', 'shouchun'], weight: 10, reward: { expPct: 0.02 } }),
  e({ id: 'en_central_ruin', title: '燒過的里坊', text: '{city}城裡有一片燒過的里坊,瓦礫間已經長出了草。一個老人在廢墟裡種菜,說總得有人先回來。', triggers: ['arrive', 'activity'], cities: ['luoyang', 'chenliu', 'xuchang', 'puyang'], weight: 8, reward: { expPct: 0.02 } }),
  e({ id: 'en_jing_scholar', title: '避亂的讀書人', text: '{city}聚了許多從北邊避亂來的讀書人。你在茶肆裡聽他們爭了一下午天下大勢,沒有兩個人說的一樣。', triggers: ['arrive', 'activity'], cities: ['xiangyang', 'jiangling', 'xinye', 'changsha'], weight: 10, reward: { expPct: 0.025 } }),
  e({ id: 'en_shu_salt', title: '鹽井', text: '{city}附近的鹽井,要十幾個人踩著木輪才能把滷水提上來。你下去踩了一輪,上來時腿都是軟的,井主笑著分了你一包鹽錢。', triggers: ['arrive', 'activity'], cities: ['chengdu', 'hanzhong'], weight: 8, reward: { goldFights: 2 } })
];

export const encounterById = new Map(encounters.map((x) => [x.id, x]));
