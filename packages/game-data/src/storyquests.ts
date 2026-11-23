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
];
export const storyQuestById = new Map(storyQuests.map((q) => [q.id, q]));
