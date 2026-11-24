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
];

export const encounterById = new Map(encounters.map((x) => [x.id, x]));
