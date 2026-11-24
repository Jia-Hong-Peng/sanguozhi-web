import type { Rarity } from '@sgz/core';
import type { QuestType } from './quests';

/**
 * 劇情任務:由歷史人物在歷史大事發生後的一段時間內發布。
 * 任務敘述與獎勵是原創;人物與大事取自 history.ts。
 *
 * 規則:
 *  - 大事發生後 windowMonths 個遊戲月內可以接;要和發布者在同一座城(他還在登場中)才能接;
 *  - 接了之後要在同一段期限內完成,逾期未完成就算錯過;完成後可以隨時回報領獎(不必回到發布者身邊);
 *  - 每個任務每位玩家只能做一次;同時最多進行 cfg.quests.storyMaxActive 個。
 */
export interface StoryQuestDef {
  id: string;
  /** 對應 history.ts 的大事 id */
  eventId: string;
  /** 發布者(歷史人物 id) */
  giver: string;
  title: string;
  /** 發布者說的話 */
  brief: string;
  /** 完成後的結語 */
  epilogue: string;
  type: QuestType;
  /** 目標:敵人 id、城池 id、人物 id,或 'any' / '' */
  target: string;
  amount: number;
  levelReq: number;
  windowMonths: number;
  /** 任務鏈:要先完成前一個任務(可指定當時的選擇)才會出現/能接 */
  requires?: { quest: string; choice?: string };
  /** 依前一個任務的選擇改寫發布者的話 */
  briefAlt?: Record<string, string>;
  rewards: {
    /** 經驗:相當於幾個等級的升級經驗(依領獎當下的等級計算) */
    expLevels: number;
    /** 金幣:相當於幾場同等級出征的金幣 */
    goldFights: number;
    fame: number;
    jade?: number;
    item?: { rarity: Rarity };
  };
}

export const storyQuests: StoryQuestDef[] = [
  { id: 'sq_turban_clear', eventId: 'h184', giver: 'huangfusong', title: '討伐黃巾', brief: '黃巾軍燒了好幾座亭驛,我手上的兵不夠。你若有膽量,替我擊潰 12 名黃巾兵,別讓他們聚成大股。', epilogue: '皇甫嵩在軍冊上添了你的名字:「這一仗,官軍不會忘記你。」', type: 'kill', target: 'turban', amount: 12, levelReq: 8, windowMonths: 8, rewards: { expLevels: 0.8, goldFights: 40, fame: 4 } },
  { id: 'sq_turban_chief', eventId: 'h184', giver: 'luzhi', title: '渠帥的首級', brief: '黃巾的渠帥還躲在潁川道上,砍了他,各路賊眾便會失了主心骨。這件事交給你,我信得過。', epilogue: '渠帥伏誅,盧植擱下筆,長長吐了一口氣。', type: 'boss', target: 'turban_chief', amount: 1, levelReq: 16, windowMonths: 8, rewards: { expLevels: 1.5, goldFights: 70, fame: 6, jade: 1, item: { rarity: 'rare' } } },
  { id: 'sq_volunteer', eventId: 'h184', giver: 'liubei', title: '義勇相助', brief: '我和兩位兄弟招了一批義勇,正缺一個肯一起出陣的人。贏下十場仗,讓鄉親們知道漢室還有人在撐著。', epilogue: '劉備握住你的手:「有你在,我們的人心便穩了。」', type: 'win', target: '', amount: 10, levelReq: 5, windowMonths: 8, rewards: { expLevels: 0.6, goldFights: 30, fame: 3 } },
  { id: 'sq_secret_plot', eventId: 'h189', giver: 'caocao', title: '洛陽的暗流', brief: '董卓進京,朝中人人自危。我需要一個能在各城走動、打探消息的人。仕官之後,用一次謀略,替我探探虛實。', epilogue: '曹操聽完你的回報,若有所思地點頭:「看來,這世道要變了。」', type: 'intrigue', target: '', amount: 1, levelReq: 10, windowMonths: 6, rewards: { expLevels: 0.9, goldFights: 50, fame: 5 } },
  { id: 'sq_allied_front', eventId: 'h190', giver: 'sunjian', title: '會盟前哨', brief: '諸侯會盟,最缺的是敢在前頭衝的人。去外頭掃清 15 名擋路的敵人,讓大軍的糧道通暢。', epilogue: '孫堅大笑:「痛快!下回打仗,記得跟著我。」', type: 'kill', target: 'any', amount: 15, levelReq: 10, windowMonths: 6, rewards: { expLevels: 0.8, goldFights: 40, fame: 4 } },
  { id: 'sq_court_order', eventId: 'h196', giver: 'xunyu', title: '安頓朝廷', brief: '天子初到許縣,百廢待舉。倉廩、城防、民心,事事要人經手。仕官之後,替我下 5 次內政指令。', epilogue: '荀彧微微一笑:「根基穩了,往後的事才好談。」', type: 'gov', target: '', amount: 5, levelReq: 6, windowMonths: 6, rewards: { expLevels: 0.7, goldFights: 35, fame: 4 } },
  { id: 'sq_ask_zhangliao', eventId: 'h198', giver: 'caocao', title: '向張遼討教', brief: '呂布一敗,他舊部裡的張遼是個難得的將才。去下邳找他切磋一場,看看他的本事,回來告訴我。', epilogue: '曹操聽完,眼睛一亮:「這個人,我一定要留在身邊。」', type: 'spar', target: 'zhangliao', amount: 1, levelReq: 20, windowMonths: 6, rewards: { expLevels: 1.0, goldFights: 50, fame: 5 } },
  { id: 'sq_guandu', eventId: 'h200b', giver: 'caocao', title: '官渡的糧道', brief: '袁紹兵多糧足,我們拚的是誰先撐不住。贏下 15 場仗,替前線多爭一口氣。', epilogue: '糧道保住了。曹操在地圖上畫了一個圈:「烏巢,下一步就看它了。」', type: 'win', target: '', amount: 15, levelReq: 15, windowMonths: 6, rewards: { expLevels: 1.1, goldFights: 60, fame: 6 } },
  { id: 'sq_three_visits', eventId: 'h207', giver: 'liubei', title: '三顧茅廬', brief: '聽說襄陽隆中有位孔明先生,胸有天下。我去了兩次都沒見到,你替我跑一趟:去找他切磋三次,誠意要夠。', epilogue: '諸葛亮對你拱手:「為人之托而來,這份心意,孔明記下了。」', type: 'spar', target: 'zhugeliang', amount: 3, levelReq: 12, windowMonths: 4, rewards: { expLevels: 1.2, goldFights: 50, fame: 5, jade: 1 } },
  { id: 'sq_red_cliff', eventId: 'h208b', giver: 'zhouyu', title: '赤壁備戰', brief: '大江之上,勝負要看風向與人心。贏下 20 場仗,磨出一支敢打的隊伍,火攻之日才有人替我們守住陣腳。', epilogue: '周瑜望著長江:「東風就快來了。」', type: 'win', target: '', amount: 20, levelReq: 20, windowMonths: 6, rewards: { expLevels: 1.5, goldFights: 80, fame: 8, jade: 2, item: { rarity: 'epic' } } },
  { id: 'sq_tongguan', eventId: 'h211', giver: 'xiahouyuan', title: '西涼的錦馬超', brief: '關西諸將聯軍,領頭的是馬超,騎術天下聞名。你去和他較量一場,回來告訴我他的虛實。', epilogue: '夏侯淵聽完,點頭:「果然名不虛傳,這一仗不好打。」', type: 'spar', target: 'machao', amount: 1, levelReq: 25, windowMonths: 6, rewards: { expLevels: 1.3, goldFights: 70, fame: 6 } },
  { id: 'sq_into_shu', eventId: 'h214', giver: 'fazheng', title: '入蜀', brief: '益州的門已經開了,可是蜀道難行,各城的人心也未定。去成都走一趟,讓當地人看看新主人的使者長什麼模樣。', epilogue: '法正笑道:「時機一到,城門自己會開,這話果然不假。」', type: 'reach', target: 'chengdu', amount: 1, levelReq: 18, windowMonths: 6, rewards: { expLevels: 0.7, goldFights: 40, fame: 4 } },
  { id: 'sq_ask_huangzhong', eventId: 'h219', giver: 'fazheng', title: '老將黃忠', brief: '定軍山一役,黃忠的箭立了大功。你去向他請教,切磋一場,學學老將是怎麼把箭射得那麼準。', epilogue: '黃忠呵呵一笑:「年輕人,箭要穩,心更要穩。」', type: 'spar', target: 'huangzhong', amount: 1, levelReq: 28, windowMonths: 4, rewards: { expLevels: 1.3, goldFights: 70, fame: 6 } },
  { id: 'sq_jingzhou', eventId: 'h219b', giver: 'lvmeng', title: '荊州的善後', brief: '荊州易手,四境不靖,山賊流寇趁機作亂。替我掃蕩 25 名敵人,安定地方。', epilogue: '呂蒙望著安定下來的城池,低聲說:「得來不易,守住更難。」', type: 'kill', target: 'any', amount: 25, levelReq: 22, windowMonths: 6, rewards: { expLevels: 1.2, goldFights: 70, fame: 6 } },
  { id: 'sq_yiling', eventId: 'h222', giver: 'luxun', title: '堅守待機', brief: '蜀軍連營七百里,銳氣正盛。此時不可硬拚,先贏下 25 場小仗穩住軍心,等他們疲了再說。', epilogue: '陸遜點頭:「時機,是等來的。」', type: 'win', target: '', amount: 25, levelReq: 30, windowMonths: 4, rewards: { expLevels: 1.6, goldFights: 90, fame: 8, jade: 1 } },
  { id: 'sq_wuzhangyuan', eventId: 'h234', giver: 'jiangwei', title: '承志', brief: '丞相走了,可是北伐的路還在。組好隊伍,通關兩次關隘,讓大家看到蜀漢的人還沒有倒下。', epilogue: '姜維望向北方:「一代人的志向,我們接著走。」', type: 'dungeon', target: 'any', amount: 2, levelReq: 30, windowMonths: 8, rewards: { expLevels: 2.0, goldFights: 120, fame: 10, jade: 2, item: { rarity: 'epic' } } },
  // —— 任務鏈:後續任務 ——
  { id: 'sq_turban_remnant', eventId: 'h184b', giver: 'huangfusong', title: '追剿餘黨', brief: '張角一死,賊眾潰散,可是不少人聚在山裡不肯降。你前回打得兇,這回再替我掃一遍,別讓他們再起。', epilogue: '山裡安靜下來。皇甫嵩望著遠山:「你這把刀,他們記得很清楚。」', type: 'kill', target: 'any', amount: 16, levelReq: 10, windowMonths: 6, requires: { quest: 'sq_turban_clear', choice: 'assault' }, rewards: { expLevels: 0.9, goldFights: 45, fame: 4 } },
  { id: 'sq_turban_settle', eventId: 'h184b', giver: 'huangfusong', title: '安置降眾', brief: '你上回勸降的那些人,如今正缺人護送他們回鄉。贏下幾場仗,把沿途的盜匪清乾淨,他們才走得安穩。', epilogue: '降眾們一路平安回到鄉里,有人遠遠向你鞠了一躬。', type: 'win', target: '', amount: 12, levelReq: 10, windowMonths: 6, requires: { quest: 'sq_turban_clear', choice: 'persuade' }, rewards: { expLevels: 0.9, goldFights: 45, fame: 6 } },
  { id: 'sq_north_front', eventId: 'h202', giver: 'caocao', title: '北進冀州', brief: '袁紹病逝,他的兒子們還在互相爭位,正是北進的好時機。官渡的功勞我記著,這回再替我掃清 20 名擋路的敵人。', briefAlt: { guard: '你當初死守糧道,我很放心。這回北進冀州,還要請你替我掃清 20 名擋路的敵人。', raid: '你劫敵糧的膽識我很欣賞。這回北進冀州,替我掃清 20 名擋路的敵人,不必手軟。' }, epilogue: '曹操在地圖上冀州的位置按下一指:「天下,又近了一步。」', type: 'kill', target: 'any', amount: 20, levelReq: 18, windowMonths: 6, requires: { quest: 'sq_guandu' }, rewards: { expLevels: 1.2, goldFights: 65, fame: 6 } },
  { id: 'sq_envoy_east', eventId: 'h208', giver: 'zhugeliang', title: '東行結盟', brief: '荊州易主,曹軍南下在即。單憑劉皇叔一軍,擋不住。請你替我走一趟建業,讓江東知道,我們願意同舟共濟。', briefAlt: { sincere: '你三顧我草廬時的誠意我記得。這回請你替我走一趟建業,同樣用那份誠意,說服江東與我們結盟。', probe: '你切磋時處處試探,我就知道你是個細心的人。這回請你替我走一趟建業,看清江東的虛實,再談結盟。' }, epilogue: '諸葛亮聽完你的回報,羽扇輕搖:「東風,有望了。」', type: 'reach', target: 'jianye', amount: 1, levelReq: 15, windowMonths: 5, requires: { quest: 'sq_three_visits' }, rewards: { expLevels: 0.9, goldFights: 45, fame: 5, jade: 1 } },
  { id: 'sq_shore_guard', eventId: 'h210', giver: 'lvmeng', title: '守住江防', brief: '赤壁之後,江防不能鬆。你當初聽從部署守得穩,這回再贏下 15 場仗,讓水寨的弟兄們看看,什麼叫可靠。', epilogue: '呂蒙點頭:「穩,就是最大的本事。」', type: 'win', target: '', amount: 15, levelReq: 22, windowMonths: 6, requires: { quest: 'sq_red_cliff', choice: 'obey' }, rewards: { expLevels: 1.2, goldFights: 60, fame: 7 } },
  { id: 'sq_spy_net', eventId: 'h210', giver: 'lvmeng', title: '清掃暗哨', brief: '你替黃蓋送過詐降書,對敵營的路徑很熟。這回替我掃蕩 15 名潛伏在江邊的敵人,別讓他們有機會回報。', epilogue: '呂蒙壓低聲音:「做這種事,不能留痕跡。你辦得很乾淨。」', type: 'kill', target: 'any', amount: 15, levelReq: 22, windowMonths: 6, requires: { quest: 'sq_red_cliff', choice: 'letter' }, rewards: { expLevels: 1.2, goldFights: 70, fame: 5, jade: 1 } },
  { id: 'sq_baidi_hold', eventId: 'h223', giver: 'zhugeliang', title: '託孤之後', brief: '先帝在白帝城託孤,朝中人心惶惶。你當初堅守不出,穩得住場面。這回請你贏下 20 場仗,讓大家看到蜀漢還撐得住。', epilogue: '諸葛亮低聲說:「能穩住人心的人,比能打勝仗的人更難得。」', type: 'win', target: '', amount: 20, levelReq: 32, windowMonths: 6, requires: { quest: 'sq_yiling', choice: 'hold' }, rewards: { expLevels: 1.4, goldFights: 80, fame: 8 } },
  { id: 'sq_baidi_fire', eventId: 'h223', giver: 'zhugeliang', title: '託孤之後(焚營餘燼)', brief: '夷陵的大火燒掉了蜀軍的銳氣,也燒出了許多流寇。你當初獻火攻之策,這回請你掃蕩 22 名流寇,安定邊境。', epilogue: '諸葛亮望著邊境:「火可以燒盡敵營,卻燒不盡人心的不安。」', type: 'kill', target: 'any', amount: 22, levelReq: 32, windowMonths: 6, requires: { quest: 'sq_yiling', choice: 'fire' }, rewards: { expLevels: 1.4, goldFights: 85, fame: 7, jade: 1 } },
];
export const storyQuestById = new Map(storyQuests.map((q) => [q.id, q]));

/** 領獎時的分支選擇:只改變獎勵取向與結語,不會改變歷史本身(歷史由時間表決定,NPC 照劇本走)。 */
export interface StoryChoice {
  id: string;
  label: string;
  desc: string;
  epilogue: string;
  /** 對經驗/金幣/名望的倍率,沒寫就是 1 */
  mult?: { exp?: number; gold?: number; fame?: number };
  /** 額外玉石 */
  jade?: number;
}

export const storyChoices: Record<string, StoryChoice[]> = {
  sq_turban_clear: [
    { id: 'assault', label: '正面強攻', desc: '以硬仗擊潰賊眾,經驗較多', epilogue: '你衝在最前面,黃巾陣腳大亂,皇甫嵩在軍冊上記下你的名字。', mult: { exp: 1.25, gold: 0.8 } },
    { id: 'persuade', label: '招降脅從', desc: '勸降被裹脅的百姓,金幣與名望較多', epilogue: '你放下刀勸降了不少人,他們跪在地上,說要回鄉種田。', mult: { gold: 1.3, fame: 1.5 } },
  ],
  sq_turban_chief: [
    { id: 'head', label: '帶回首級', desc: '依軍法獻上首級,名望較高', epilogue: '你把首級獻上,軍中一片歡呼,盧植卻沉默了很久。', mult: { fame: 1.5 } },
    { id: 'captive', label: '押解活口', desc: '押渠帥回營受審,經驗與金幣較多', epilogue: '渠帥被押進營帳,供出了幾處糧倉,盧植點頭:「這樣更有用。」', mult: { exp: 1.2, gold: 1.2 } },
  ],
  sq_secret_plot: [
    { id: 'loyal', label: '如實回報曹操', desc: '名望較高', epilogue: '你把所見所聞原原本本說給曹操,他記在心裡。', mult: { fame: 1.5 } },
    { id: 'sell', label: '也賣給朝中大臣', desc: '多拿金幣,但名望沒有', epilogue: '你多賣了一份消息,錢袋鼓了,只是這事最好別讓曹操知道。', mult: { gold: 1.6, fame: 0 } },
  ],
  sq_guandu: [
    { id: 'guard', label: '死守糧道', desc: '穩紮穩打,經驗較多', epilogue: '糧車一輛接一輛通過,沒有一輛被劫。', mult: { exp: 1.2 } },
    { id: 'raid', label: '反劫敵糧', desc: '冒險劫掠,金幣較多', epilogue: '你放火燒了敵軍一批草料,帶回的戰利品讓軍需官咧嘴笑了。', mult: { gold: 1.4 } },
  ],
  sq_three_visits: [
    { id: 'sincere', label: '誠心請益', desc: '名望與玉石較多', epilogue: '你三次登門都以禮相待,諸葛亮說:「劉皇叔的人,果然不同。」', mult: { fame: 1.4 }, jade: 1 },
    { id: 'probe', label: '暗中試探', desc: '多學到些本事,經驗較多', epilogue: '你切磋時處處試探,諸葛亮笑而不語,你卻學到了不少。', mult: { exp: 1.3 } },
  ],
  sq_red_cliff: [
    { id: 'obey', label: '聽從周瑜', desc: '依原定計畫備戰,名望較高', epilogue: '你按周瑜的部署守好陣腳,火起時,前鋒穩如磐石。', mult: { fame: 1.3 } },
    { id: 'letter', label: '替黃蓋送詐降書', desc: '冒險傳信,玉石與金幣較多', epilogue: '你把密信穿過敵營送了出去,心跳了一整夜。', mult: { gold: 1.3 }, jade: 1 },
  ],
  sq_into_shu: [
    { id: 'benevolent', label: '宣揚新主仁政', desc: '名望較高', epilogue: '你沿路宣講,不少百姓說願意開城門迎接。', mult: { fame: 1.5 } },
    { id: 'clans', label: '暗中結交豪族', desc: '金幣較多', epilogue: '你在酒席上結交了幾位蜀中豪族,他們私下塞給你不少好處。', mult: { gold: 1.5 } },
  ],
  sq_yiling: [
    { id: 'hold', label: '堅守不出', desc: '穩健,經驗較多', epilogue: '你守在營中不動,直到對手露出疲態。', mult: { exp: 1.25 } },
    { id: 'fire', label: '建議火攻連營', desc: '冒險獻策,名望與玉石較多', epilogue: '你向陸遜獻上火攻之策,他沉吟片刻,眼睛慢慢亮起來。', mult: { fame: 1.4 }, jade: 1 },
  ],
  sq_wuzhangyuan: [
    { id: 'follow', label: '追隨姜維北伐', desc: '名望較高', epilogue: '你站到姜維身後:「丞相的路,我們一起走。」', mult: { fame: 1.4 } },
    { id: 'guard', label: '回鄉守城安民', desc: '金幣與經驗較多', epilogue: '你選擇回去守住一方百姓,把日子過下去,也是一種志向。', mult: { exp: 1.15, gold: 1.15 } },
  ],
};

/** 玩家不參與時,NPC 依劇本自行完成的結果(期限一到就會在天下傳聞播報)。 */
export const storyAftermath: Record<string, string> = {
  sq_turban_clear: '皇甫嵩率官軍在各地擊潰黃巾,賊眾四散。',
  sq_turban_chief: '盧植圍困渠帥,最後仍有人完成了這件事。',
  sq_volunteer: '劉備、關羽、張飛的義勇一路打勝仗,漸漸有了名望。',
  sq_secret_plot: '曹操派別人打探洛陽虛實,看清了董卓的野心。',
  sq_allied_front: '孫堅在諸侯會盟中衝在最前,擊退了擋路的敵軍。',
  sq_court_order: '荀彧親自安頓許縣,朝廷漸漸站穩了腳跟。',
  sq_ask_zhangliao: '曹操親自見了張遼,把他留在了身邊。',
  sq_guandu: '曹操咬牙守住糧道,等到了反擊的機會。',
  sq_three_visits: '劉備親自三次拜訪隆中,終於請出了諸葛亮。',
  sq_red_cliff: '周瑜在長江上整軍,只等東風。',
  sq_tongguan: '夏侯淵探明了馬超的虛實,曹軍隨即佈下對策。',
  sq_into_shu: '法正奔走打點,益州各城人心漸漸歸附。',
  sq_ask_huangzhong: '黃忠在定軍山一箭立功,聲名遠播。',
  sq_jingzhou: '呂蒙派兵掃蕩荊州流寇,四境總算安定下來。',
  sq_yiling: '陸遜堅守不出,等到蜀軍疲憊後一舉反攻。',
  sq_wuzhangyuan: '姜維收拾殘部,繼續北伐的志業。',
};
