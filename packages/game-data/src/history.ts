import type { Grade, Role } from '@sgz/core';

/**
 * 歷史人物與歷史大事。
 *
 * 人名、字、生卒年與大事的年份取自公開的歷史(三國志、後漢書等正史與通行說法),屬於公共領域;
 * 能力數值、等級、簡介與台詞都是本專案原創,不採用任何遊戲公司的數據或文字。
 * 這是個沙盒:所有人物都放在同一條時間軸上,「登場」與「退場」是遊戲排程,不代表史料的精確月份。
 * 生年不詳的人 birth 為 null。
 */
export type Camp = 'wei' | 'shu' | 'wu' | 'qun';
export const CAMP_NAMES: Record<Camp, string> = { wei: '曹魏', shu: '蜀漢', wu: '東吳', qun: '群雄' };
export const CAMP_COLORS: Record<Camp, string> = { wei: '#2c5aa0', shu: '#2e7d32', wu: '#c0392b', qun: '#8a7a5c' };

export interface FigureDef {
  id: string;
  name: string;
  courtesy: string;
  gender: 'male' | 'female';
  birth: number | null;
  death: number | null;
  role: Role;
  level: number;
  grade: Grade;
  /** 登場的年份(遊戲時間軸) */
  debut: number;
  /** 退場的年月;null = 一直到時間軸結束 */
  exit: [number, number] | null;
  /** 所在城池:[從哪一年起, 城池 id],取不晚於今年的最後一筆 */
  where: Array<[number, string]>;
  /** 所屬陣營:[從哪一年起, 陣營],取不晚於今年的最後一筆 */
  camp: Array<[number, Camp]>;
  bio: string;
  lines: string[];
}

export interface EraBuff {
  name: string;
  goldMult: number;
  expMult: number;
  dropMult: number;
  /** 持續幾個遊戲月 */
  months: number;
  /** 這個時代的主角勢力:期間內這些勢力的人戰功加成(`balance.merit.eraFactionMult`) */
  factions?: string[];
}

export interface HistoryEvent {
  id: string;
  year: number;
  month: number;
  title: string;
  text: string;
  actors: string[];
  era?: EraBuff;
}

type FigureInput = Omit<FigureDef, 'gender' | 'exit' | 'where' | 'camp'> & { gender?: 'male' | 'female'; exit?: [number, number]; where: Array<[number, string]>; camp: Array<[number, Camp]> };
const f = (d: FigureInput): FigureDef => ({ gender: 'male', exit: null, ...d } as FigureDef);

export const figures: FigureDef[] = [
  // ---- 曹魏一系
  f({ id: 'caocao', name: '曹操', courtesy: '孟德', birth: 155, death: 220, role: 'support', level: 55, grade: 'S', debut: 184, exit: [220, 6], where: [[170, 'chenliu'], [196, 'xuchang'], [204, 'ye'], [219, 'luoyang']], camp: [[170, 'wei']], bio: '擅長用人與用兵,在亂世中一步步統一北方。', lines: ['人才在手,天下就有一半在手。', '糧草不足,再好的計策也只是紙上談兵。'] }),
  f({ id: 'xiahoudun', name: '夏侯惇', courtesy: '元讓', birth: null, death: 220, role: 'tank', level: 46, grade: 'A', debut: 189, exit: [220, 12], where: [[189, 'chenliu'], [196, 'xuchang']], camp: [[170, 'wei']], bio: '曹操起兵時便追隨左右的猛將,性烈如火。', lines: ['要打就正面打,躲躲藏藏不是我的路數。'] }),
  f({ id: 'xiahouyuan', name: '夏侯淵', courtesy: '妙才', birth: null, death: 219, role: 'dps', level: 46, grade: 'A', debut: 189, exit: [219, 3], where: [[189, 'chenliu'], [211, 'changan'], [217, 'hanzhong']], camp: [[170, 'wei']], bio: '以神速的行軍聞名,三日五百里不在話下。', lines: ['兵貴神速,慢一步就是別人的天下。'] }),
  f({ id: 'caoren', name: '曹仁', courtesy: '子孝', birth: null, death: 223, role: 'tank', level: 46, grade: 'A', debut: 189, exit: [223, 6], where: [[189, 'chenliu'], [208, 'jiangling'], [219, 'xiangyang']], camp: [[170, 'wei']], bio: '守城的名手,城在人在,是曹軍最穩的一面盾。', lines: ['守,就要守到最後一個人。'] }),
  f({ id: 'dianwei', name: '典韋', courtesy: '', birth: null, death: 197, role: 'tank', level: 44, grade: 'A', debut: 190, exit: [197, 2], where: [[190, 'chenliu'], [196, 'wan']], camp: [[170, 'wei']], bio: '力大無雙的護衛,雙戟一舞無人敢近。', lines: ['有我在,誰也別想靠近主公。'] }),
  f({ id: 'xuchu', name: '許褚', courtesy: '仲康', birth: null, death: null, role: 'tank', level: 46, grade: 'A', debut: 197, where: [[197, 'xuchang']], camp: [[170, 'wei']], bio: '勇力過人,被稱為虎癡,貼身護衛曹操多年。', lines: ['我只管揮刀,其餘的交給主公。'] }),
  f({ id: 'zhangliao', name: '張遼', courtesy: '文遠', birth: null, death: 222, role: 'dps', level: 50, grade: 'S', debut: 189, exit: [222, 6], where: [[189, 'jinyang'], [198, 'xiapi'], [200, 'xuchang'], [215, 'shouchun']], camp: [[170, 'qun'], [198, 'wei']], bio: '以少擊多的突襲名將,一支精銳便能撼動大軍。', lines: ['敵人以為我們不敢出城,那就是機會。'] }),
  f({ id: 'xuhuang', name: '徐晃', courtesy: '公明', birth: null, death: 227, role: 'dps', level: 46, grade: 'A', debut: 195, exit: [227, 6], where: [[195, 'luoyang'], [219, 'xiangyang']], camp: [[170, 'qun'], [196, 'wei']], bio: '治軍嚴整,用兵穩重而兇狠。', lines: ['軍令如山,不容半點含糊。'] }),
  f({ id: 'zhanghe', name: '張郃', courtesy: '儁乂', birth: null, death: 231, role: 'dps', level: 46, grade: 'A', debut: 190, exit: [231, 6], where: [[190, 'ye'], [200, 'xuchang'], [227, 'tianshui']], camp: [[170, 'qun'], [200, 'wei']], bio: '善於觀察地形與戰機,轉戰南北多年。', lines: ['勝負常常只差一個看得準的時機。'] }),
  f({ id: 'guojia', name: '郭嘉', courtesy: '奉孝', birth: 170, death: 207, role: 'support', level: 48, grade: 'A', debut: 196, exit: [207, 12], where: [[196, 'xuchang']], camp: [[170, 'wei']], bio: '料敵如神的謀士,可惜英年早逝。', lines: ['看人要看他最想要什麼,計策就在那裡。'] }),
  f({ id: 'xunyu', name: '荀彧', courtesy: '文若', birth: 163, death: 212, role: 'support', level: 46, grade: 'A', debut: 191, exit: [212, 6], where: [[191, 'chenliu'], [196, 'xuchang']], camp: [[170, 'wei']], bio: '曹操的「張良」,內政與人事的總管。', lines: ['根基穩了,天下才有人願意跟著走。'] }),
  f({ id: 'xunyou', name: '荀攸', courtesy: '公達', birth: 157, death: 214, role: 'support', level: 44, grade: 'A', debut: 196, exit: [214, 6], where: [[196, 'xuchang']], camp: [[170, 'wei']], bio: '沉穩內斂的謀士,一出手便是關鍵的一步。', lines: ['少說話,多算幾步。'] }),
  f({ id: 'chengyu', name: '程昱', courtesy: '仲德', birth: 141, death: 220, role: 'support', level: 40, grade: 'B', debut: 191, exit: [220, 6], where: [[191, 'puyang'], [196, 'xuchang']], camp: [[170, 'wei']], bio: '老謀深算的謀臣,堅守根據地的功臣。', lines: ['根據地丟了,什麼雄心都是空話。'] }),
  f({ id: 'jiaxu', name: '賈詡', courtesy: '文和', birth: 147, death: 223, role: 'support', level: 48, grade: 'S', debut: 189, exit: [223, 6], where: [[189, 'tianshui'], [192, 'changan'], [197, 'wan'], [200, 'xuchang']], camp: [[170, 'qun'], [200, 'wei']], bio: '洞察人心的謀士,總能在亂局中替自己找到活路。', lines: ['亂世裡活得久,本身就是一種本事。'] }),
  f({ id: 'caopi', name: '曹丕', courtesy: '子桓', birth: 187, death: 226, role: 'support', level: 40, grade: 'A', debut: 205, exit: [226, 6], where: [[205, 'ye'], [220, 'luoyang']], camp: [[170, 'wei']], bio: '曹操的繼承人,文武兼修,最後代漢稱帝。', lines: ['詩文能傳千年,比一時的勝負長久。'] }),
  f({ id: 'simayi', name: '司馬懿', courtesy: '仲達', birth: 179, death: 251, role: 'support', level: 54, grade: 'S', debut: 200, exit: [251, 6], where: [[200, 'xuchang'], [227, 'wan'], [234, 'changan'], [249, 'luoyang']], camp: [[170, 'wei']], bio: '隱忍到最後的謀略家,最擅長等待時機。', lines: ['能忍的人,才笑到最後。'] }),
  f({ id: 'huatuo', name: '華佗', courtesy: '元化', birth: null, death: 208, role: 'healer', level: 40, grade: 'A', debut: 184, exit: [208, 12], where: [[184, 'xuchang'], [196, 'chenliu'], [208, 'xuchang']], camp: [[170, 'qun']], bio: '行走四方的神醫,擅長外科與養生之術。', lines: ['病在皮毛,趁早治;等到深處就難了。'] }),
  f({ id: 'zhangzhongjing', name: '張仲景', courtesy: '機', birth: null, death: null, role: 'healer', level: 42, grade: 'A', debut: 184, where: [[184, 'changsha'], [200, 'xiangyang']], camp: [[170, 'qun']], bio: '著有《傷寒雜病論》的名醫,救人無數。', lines: ['瘟疫來時,方子比刀劍更能救命。'] }),
  // ---- 蜀漢一系
  f({ id: 'liubei', name: '劉備', courtesy: '玄德', birth: 161, death: 223, role: 'support', level: 50, grade: 'S', debut: 184, exit: [223, 4], where: [[184, 'beiping'], [194, 'xiapi'], [201, 'xinye'], [208, 'jiangxia'], [214, 'chengdu'], [219, 'hanzhong'], [221, 'chengdu']], camp: [[170, 'qun'], [221, 'shu']], bio: '以仁德聚攏人心,從草莽一路走到稱帝。', lines: ['人心比城池更難得,也更牢靠。', '只要還有人願意跟著我,就不算輸。'] }),
  f({ id: 'guanyu', name: '關羽', courtesy: '雲長', birth: null, death: 219, role: 'dps', level: 55, grade: 'S', debut: 184, exit: [219, 12], where: [[184, 'beiping'], [194, 'xiapi'], [200, 'xuchang'], [201, 'xinye'], [208, 'jiangling']], camp: [[170, 'qun'], [221, 'shu']], bio: '義薄雲天的名將,刀法與威名都響徹天下。', lines: ['答應過的事,就算千里也要走完。'] }),
  f({ id: 'zhangfei', name: '張飛', courtesy: '益德', birth: null, death: 221, role: 'tank', level: 52, grade: 'S', debut: 184, exit: [221, 6], where: [[184, 'beiping'], [194, 'xiapi'], [201, 'xinye'], [208, 'jiangling'], [214, 'chengdu']], camp: [[170, 'qun'], [221, 'shu']], bio: '據橋一吼便能嚇退追兵的猛將。', lines: ['來啊!一個一個上,還是一起上?'] }),
  f({ id: 'zhaoyun', name: '趙雲', courtesy: '子龍', birth: null, death: 229, role: 'dps', level: 52, grade: 'S', debut: 191, exit: [229, 6], where: [[191, 'beiping'], [201, 'xinye'], [214, 'chengdu']], camp: [[170, 'qun'], [208, 'shu']], bio: '膽大心細,七進七出而不亂,是劉備的忠誠護衛。', lines: ['要護的人在身後,就沒有退路。'] }),
  f({ id: 'zhugeliang', name: '諸葛亮', courtesy: '孔明', birth: 181, death: 234, role: 'support', level: 56, grade: 'S', debut: 197, exit: [234, 8], where: [[197, 'xiangyang'], [208, 'jiangxia'], [214, 'chengdu'], [227, 'hanzhong']], camp: [[170, 'qun'], [208, 'shu']], bio: '隆中對策的謀國之士,鞠躬盡瘁,死而後已。', lines: ['天下三分,先要守住自己的那一分。', '事無大小,親自看過才放心。'] }),
  f({ id: 'machao', name: '馬超', courtesy: '孟起', birth: 176, death: 222, role: 'dps', level: 50, grade: 'S', debut: 190, exit: [222, 6], where: [[190, 'tianshui'], [211, 'changan'], [214, 'chengdu']], camp: [[170, 'qun'], [214, 'shu']], bio: '西涼的錦衣騎士,馬上衝鋒銳不可當。', lines: ['西涼的馬,從不回頭。'] }),
  f({ id: 'huangzhong', name: '黃忠', courtesy: '漢升', birth: null, death: 220, role: 'dps', level: 48, grade: 'A', debut: 190, exit: [220, 6], where: [[190, 'changsha'], [214, 'chengdu'], [219, 'hanzhong']], camp: [[170, 'qun'], [208, 'shu']], bio: '老而彌堅的神射手,百步穿楊。', lines: ['年紀大了,眼睛卻還準得很。'] }),
  f({ id: 'weiyan', name: '魏延', courtesy: '文長', birth: null, death: 234, role: 'dps', level: 44, grade: 'A', debut: 200, exit: [234, 10], where: [[200, 'xiangyang'], [214, 'chengdu'], [227, 'hanzhong']], camp: [[170, 'qun'], [208, 'shu']], bio: '敢冒險的猛將,守漢中多年。', lines: ['險中求勝,總比坐著等死好。'] }),
  f({ id: 'pangtong', name: '龐統', courtesy: '士元', birth: 179, death: 214, role: 'support', level: 46, grade: 'A', debut: 195, exit: [214, 7], where: [[195, 'xiangyang'], [208, 'jiangling'], [212, 'chengdu']], camp: [[170, 'qun'], [208, 'shu']], bio: '與諸葛亮並稱的謀士,奇計百出。', lines: ['別人看到的是難題,我看到的是縫隙。'] }),
  f({ id: 'fazheng', name: '法正', courtesy: '孝直', birth: 176, death: 220, role: 'support', level: 44, grade: 'A', debut: 200, exit: [220, 6], where: [[200, 'chengdu'], [214, 'chengdu'], [219, 'hanzhong']], camp: [[170, 'qun'], [211, 'shu']], bio: '為劉備謀取益州與漢中的關鍵謀士。', lines: ['時機一到,城門自己會打開。'] }),
  f({ id: 'jiangwei', name: '姜維', courtesy: '伯約', birth: 202, death: 264, role: 'dps', level: 50, grade: 'A', debut: 228, exit: [264, 6], where: [[228, 'tianshui'], [234, 'hanzhong'], [253, 'hanzhong']], camp: [[170, 'wei'], [228, 'shu']], bio: '繼承諸葛亮遺志,一次次北伐的蜀漢大將。', lines: ['一代人的志向,要靠下一代人去完成。'] }),
  f({ id: 'sunshangxiang', name: '孫尚香', courtesy: '', birth: null, death: null, gender: 'female', role: 'dps', level: 34, grade: 'B', debut: 209, where: [[209, 'jiangling']], camp: [[170, 'wu'], [209, 'shu']], bio: '性情剛烈、身邊侍婢皆佩刀劍的孫家女公子。', lines: ['別把我當深閨的千金,我是帶過兵的。'] }),
  f({ id: 'zhangjiao', name: '張角', courtesy: '', birth: null, death: 184, role: 'support', level: 34, grade: 'A', debut: 176, exit: [184, 12], where: [[176, 'ye']], camp: [[170, 'qun']], bio: '太平道的首領,以符水與傳道聚眾,發動黃巾之亂。', lines: ['蒼天已死,黃天當立。'] }),
  // ---- 東吳一系
  f({ id: 'sunjian', name: '孫堅', courtesy: '文臺', birth: 155, death: 191, role: 'dps', level: 46, grade: 'A', debut: 175, exit: [191, 6], where: [[175, 'jianye'], [184, 'wan'], [190, 'luoyang'], [191, 'xiangyang']], camp: [[170, 'wu']], bio: '江東猛虎,身先士卒,是孫氏基業的起點。', lines: ['要別人跟我賣命,我自己先衝在前面。'] }),
  f({ id: 'sunce', name: '孫策', courtesy: '伯符', birth: 175, death: 200, role: 'dps', level: 48, grade: 'S', debut: 191, exit: [200, 4], where: [[191, 'shouchun'], [195, 'jianye']], camp: [[170, 'wu']], bio: '小霸王,年紀輕輕便橫掃江東。', lines: ['江東的地圖,我用幾年就走完了。'] }),
  f({ id: 'sunquan', name: '孫權', courtesy: '仲謀', birth: 182, death: 252, role: 'support', level: 50, grade: 'S', debut: 200, exit: [252, 6], where: [[200, 'jianye']], camp: [[170, 'wu']], bio: '十九歲繼承基業,善用人才,保住江東半壁。', lines: ['用人不疑,才能讓人替你拚命。'] }),
  f({ id: 'zhouyu', name: '周瑜', courtesy: '公瑾', birth: 175, death: 210, role: 'support', level: 52, grade: 'S', debut: 191, exit: [210, 6], where: [[191, 'shouchun'], [195, 'jianye'], [208, 'jiangxia']], camp: [[170, 'wu']], bio: '精通音律與水戰的統帥,赤壁之戰的靈魂。', lines: ['火攻之前,先看風向。'] }),
  f({ id: 'lusu', name: '魯肅', courtesy: '子敬', birth: 172, death: 217, role: 'support', level: 44, grade: 'A', debut: 195, exit: [217, 6], where: [[195, 'shouchun'], [200, 'jianye'], [210, 'jiangling']], camp: [[170, 'wu']], bio: '主張聯合抗曹的戰略家,為人寬厚。', lines: ['聯手比單打獨鬥,更能撐到最後。'] }),
  f({ id: 'lvmeng', name: '呂蒙', courtesy: '子明', birth: 178, death: 220, role: 'dps', level: 46, grade: 'A', debut: 195, exit: [220, 6], where: [[195, 'jianye'], [215, 'changsha'], [219, 'jiangling']], camp: [[170, 'wu']], bio: '發憤讀書的猛將,奇襲荊州是他的得意之作。', lines: ['士別三日,看人的眼光要換新的。'] }),
  f({ id: 'luxun', name: '陸遜', courtesy: '伯言', birth: 183, death: 245, role: 'support', level: 50, grade: 'S', debut: 200, exit: [245, 6], where: [[200, 'jianye'], [219, 'jiangling']], camp: [[170, 'wu']], bio: '儒雅的統帥,以火攻在夷陵大破蜀軍。', lines: ['敵人銳氣正盛,先守,等他自己鬆下來。'] }),
  f({ id: 'taishici', name: '太史慈', courtesy: '子義', birth: 166, death: 206, role: 'dps', level: 44, grade: 'A', debut: 190, exit: [206, 6], where: [[190, 'xiapi'], [195, 'jianye']], camp: [[170, 'qun'], [195, 'wu']], bio: '信守承諾的神射手,弓馬俱精。', lines: ['說過的話,就一定做到。'] }),
  f({ id: 'ganning', name: '甘寧', courtesy: '興霸', birth: null, death: 220, role: 'dps', level: 44, grade: 'A', debut: 195, exit: [220, 6], where: [[195, 'jiangxia'], [208, 'jiangxia'], [215, 'jianye']], camp: [[170, 'qun'], [208, 'wu']], bio: '江上的錦帆賊出身,夜襲的好手。', lines: ['夜深人靜,正是動手的時候。'] }),
  f({ id: 'huanggai', name: '黃蓋', courtesy: '公覆', birth: null, death: null, role: 'tank', level: 40, grade: 'A', debut: 190, where: [[190, 'jianye'], [208, 'jiangxia']], camp: [[170, 'wu']], bio: '跟隨孫氏三代的老將,在赤壁獻上詐降之計。', lines: ['皮肉之苦算什麼,值得就好。'] }),
  // ---- 群雄
  f({ id: 'lvbu', name: '呂布', courtesy: '奉先', birth: null, death: 198, role: 'dps', level: 58, grade: 'S', debut: 189, exit: [198, 12], where: [[189, 'luoyang'], [192, 'changan'], [194, 'puyang'], [196, 'xiapi']], camp: [[170, 'qun']], bio: '勇冠三軍的飛將,可惜反覆無常,難以立足。', lines: ['天下還有誰能擋我?', '誰給我的好處多,我就站在哪一邊。'] }),
  f({ id: 'dongzhuo', name: '董卓', courtesy: '仲穎', birth: null, death: 192, role: 'tank', level: 50, grade: 'S', debut: 184, exit: [192, 5], where: [[184, 'tianshui'], [189, 'luoyang'], [190, 'changan']], camp: [[170, 'qun']], bio: '涼州軍閥,率軍入洛陽專擅朝政,招來群雄討伐。', lines: ['手裡有兵,說的話才算話。'] }),
  f({ id: 'yuanshao', name: '袁紹', courtesy: '本初', birth: null, death: 202, role: 'support', level: 50, grade: 'S', debut: 184, exit: [202, 6], where: [[184, 'luoyang'], [191, 'ye'], [200, 'ye']], camp: [[170, 'qun']], bio: '四世三公的名門之後,一度雄踞河北。', lines: ['名門的旗號,一抬出來就有人投靠。'] }),
  f({ id: 'yuanshu', name: '袁術', courtesy: '公路', birth: null, death: 199, role: 'support', level: 38, grade: 'B', debut: 184, exit: [199, 6], where: [[184, 'luoyang'], [190, 'wan'], [197, 'shouchun']], camp: [[170, 'qun']], bio: '據淮南稱帝的名門子弟,終因驕奢而敗。', lines: ['我家四代做公卿,這天下本就該我來坐。'] }),
  f({ id: 'liubiao', name: '劉表', courtesy: '景升', birth: 142, death: 208, role: 'support', level: 40, grade: 'A', debut: 190, exit: [208, 8], where: [[190, 'xiangyang']], camp: [[170, 'qun']], bio: '荊州之主,安撫流民、興辦學校,守著一方平安。', lines: ['荊州有山有水,守住就好,何必爭天下。'] }),
  f({ id: 'liuyan', name: '劉焉', courtesy: '君郎', birth: null, death: 194, role: 'support', level: 34, grade: 'B', debut: 188, exit: [194, 6], where: [[188, 'chengdu']], camp: [[170, 'qun']], bio: '請求出任益州牧的宗室,從此據蜀自立。', lines: ['天府之國,易守難攻。'] }),
  f({ id: 'liuzhang', name: '劉璋', courtesy: '季玉', birth: null, death: 219, role: 'support', level: 30, grade: 'C', debut: 194, exit: [219, 6], where: [[194, 'chengdu']], camp: [[170, 'qun']], bio: '繼承父親的益州,為人溫和卻缺乏決斷。', lines: ['能不打仗,就盡量不打。'] }),
  f({ id: 'gongsunzan', name: '公孫瓚', courtesy: '伯珪', birth: null, death: 199, role: 'dps', level: 42, grade: 'A', debut: 188, exit: [199, 3], where: [[188, 'beiping']], camp: [[170, 'qun']], bio: '白馬義從的統領,北疆邊將,後被袁紹所滅。', lines: ['白馬一出,胡人都要避三分。'] }),
  f({ id: 'taoqian', name: '陶謙', courtesy: '恭祖', birth: 132, death: 194, role: 'support', level: 30, grade: 'C', debut: 188, exit: [194, 3], where: [[188, 'xiapi']], camp: [[170, 'qun']], bio: '徐州刺史,晚年將徐州託付給劉備。', lines: ['徐州百姓的安危,就拜託你了。'] }),
  f({ id: 'kongrong', name: '孔融', courtesy: '文舉', birth: 153, death: 208, role: 'support', level: 30, grade: 'C', debut: 184, exit: [208, 8], where: [[184, 'puyang']], camp: [[170, 'qun']], bio: '孔子後裔,文采斐然,直言不諱。', lines: ['天下事,說錯了也比不說強。'] }),
  f({ id: 'matteng', name: '馬騰', courtesy: '壽成', birth: null, death: 212, role: 'dps', level: 40, grade: 'B', debut: 184, exit: [212, 6], where: [[184, 'tianshui'], [211, 'changan']], camp: [[170, 'qun']], bio: '西涼的軍閥,馬超的父親。', lines: ['西涼風沙大,出門得有自己的人馬。'] }),
  f({ id: 'zhanglu', name: '張魯', courtesy: '公祺', birth: null, death: 216, role: 'support', level: 36, grade: 'B', debut: 191, exit: [216, 6], where: [[191, 'hanzhong']], camp: [[170, 'qun']], bio: '五斗米道的領袖,在漢中建立政教合一的小國。', lines: ['心誠的人,不用刀劍也能自保。'] }),
  f({ id: 'huangfusong', name: '皇甫嵩', courtesy: '義真', birth: null, death: 195, role: 'tank', level: 42, grade: 'A', debut: 184, exit: [195, 6], where: [[184, 'xuchang'], [189, 'changan']], camp: [[170, 'qun']], bio: '平定黃巾的主將之一,用兵持重。', lines: ['先守住陣腳,再談進攻。'] }),
  f({ id: 'zhujun', name: '朱儁', courtesy: '公偉', birth: null, death: 195, role: 'tank', level: 38, grade: 'B', debut: 184, exit: [195, 6], where: [[184, 'wan']], camp: [[170, 'qun']], bio: '與皇甫嵩並肩討伐黃巾的名將。', lines: ['圍城要圍緊,等他們自己亂。'] }),
  f({ id: 'luzhi', name: '盧植', courtesy: '子幹', birth: null, death: 192, role: 'support', level: 38, grade: 'B', debut: 184, exit: [192, 6], where: [[184, 'ye']], camp: [[170, 'qun']], bio: '大儒兼將領,劉備與公孫瓚都曾是他的學生。', lines: ['學問和刀劍,一樣都不能荒廢。'] }),
  f({ id: 'dengai', name: '鄧艾', courtesy: '士載', birth: null, death: 264, role: 'support', level: 46, grade: 'A', debut: 240, exit: [264, 6], where: [[240, 'wan'], [255, 'tianshui'], [263, 'hanzhong']], camp: [[170, 'wei']], bio: '擅長屯田與奇襲,偷渡陰平滅蜀的名將。', lines: ['路不好走,正好沒人防。'] }),
  f({ id: 'zhonghui', name: '鍾會', courtesy: '士季', birth: 225, death: 264, role: 'support', level: 44, grade: 'A', debut: 250, exit: [264, 6], where: [[250, 'luoyang'], [260, 'changan'], [263, 'hanzhong']], camp: [[170, 'wei']], bio: '才氣縱橫的謀臣,參與了滅蜀之役。', lines: ['聰明人最怕的,是看得太遠。'] }),
];
export const figureById = new Map(figures.map((x) => [x.id, x]));

/** 君主與勢力名的時間軸。取不晚於今年的最後一筆;沒有就用 FactionDef 的預設。 */
export const lordTimeline: Record<string, Array<[number, string]>> = {
  court: [[170, '劉宏'], [189, '董卓'], [192, '王允'], [196, '劉協']],
  jing: [[170, '荊州刺史'], [190, '劉表'], [208, '劉琮']],
  yu: [[170, '豫州刺史'], [196, '曹操'], [220, '曹丕']],
  ji: [[170, '冀州刺史'], [191, '袁紹'], [202, '袁尚']],
  jiang: [[170, '揚州刺史'], [196, '孫策'], [200, '孫權']],
  yi: [[170, '益州刺史'], [188, '劉焉'], [194, '劉璋'], [214, '劉備'], [223, '劉禪']],
};
export const nameTimeline: Record<string, Array<[number, string]>> = {
  yu: [[220, '曹魏']],
  yi: [[221, '蜀漢']],
  jiang: [[222, '東吳']],
};

function pick<T>(line: Array<[number, T]> | undefined, year: number): T | null {
  let out: T | null = null;
  for (const [y, v] of line ?? []) if (y <= year) out = v;
  return out;
}
export const factionLordAt = (id: string, year: number, fallback: string): string => pick(lordTimeline[id], year) ?? fallback;
export const factionNameAt = (id: string, year: number, fallback: string): string => pick(nameTimeline[id], year) ?? fallback;

export const ym = (year: number, month: number): number => year * 12 + (month - 1);

export function figureActive(d: FigureDef, now: { year: number; month: number }): boolean {
  const t = ym(now.year, now.month);
  if (t < ym(d.debut, 1)) return false;
  return t < (d.exit === null ? ym(historyEnd, 1) : ym(d.exit[0], d.exit[1]));
}
export const figureCity = (d: FigureDef, year: number): string => pick(d.where, year) ?? d.where[0]![1];
export const figureCamp = (d: FigureDef, year: number): Camp => pick(d.camp, year) ?? 'qun';

export const historyEvents: HistoryEvent[] = [
  { id: 'h170', year: 170, month: 1, title: '亂世的前夜', text: '朝政被外戚與宦官輪流把持,各地災荒不斷,流民漸多。天下看似太平,暗流卻已在地下匯聚。', actors: [] },
  { id: 'h176', year: 176, month: 6, title: '太平道傳遍州郡', text: '張角以符水治病傳道,信眾遍及青、徐、幽、冀、荊、揚、兗、豫八州,人數以十萬計。', actors: ['zhangjiao'] },
  { id: 'h184', year: 184, month: 2, title: '黃巾之亂', text: '張角起事,黃巾軍頭裹黃巾、遍地烽火。朝廷命皇甫嵩、朱儁、盧植等討伐,各地豪傑也紛紛招募義兵,劉備、曹操、孫堅都在此時走上舞台。', actors: ['zhangjiao', 'huangfusong', 'zhujun', 'luzhi', 'liubei', 'caocao', 'sunjian'], era: { name: '黃巾之亂', goldMult: 1, expMult: 1.2, dropMult: 1, months: 8, factions: ['court', 'jing'] } },
  { id: 'h184b', year: 184, month: 11, title: '張角病逝,黃巾潰散', text: '張角病逝,主力被皇甫嵩擊破。黃巾雖敗,各地的軍閥與豪強卻因此坐大,朝廷的威望一落千丈。', actors: ['zhangjiao', 'huangfusong'] },
  { id: 'h188', year: 188, month: 4, title: '劉焉入蜀', text: '劉焉請求出任益州牧,朝廷准許。地方長官從此握有兵權與財權,州牧割據的風氣漸開。', actors: ['liuyan'] },
  { id: 'h189', year: 189, month: 8, title: '董卓入洛陽', text: '大將軍何進謀誅宦官而事敗,董卓趁亂率涼州兵入洛陽,廢少帝、立獻帝,專擅朝政。', actors: ['dongzhuo', 'yuanshao', 'caocao'], era: { name: '董卓亂政', goldMult: 0.9, expMult: 1, dropMult: 1.1, months: 6 } },
  { id: 'h190', year: 190, month: 1, title: '關東諸侯討董', text: '各地諸侯推舉袁紹為盟主,起兵討伐董卓。董卓放火焚燒洛陽,挾天子遷都長安。', actors: ['yuanshao', 'caocao', 'sunjian', 'dongzhuo', 'yuanshu'], era: { name: '群雄討董', goldMult: 1, expMult: 1.15, dropMult: 1, months: 6, factions: ['yu', 'ji', 'jiang'] } },
  { id: 'h190b', year: 190, month: 9, title: '劉表入主荊州', text: '劉表單騎入宜城,與當地大族合作,逐步安定荊州。', actors: ['liubiao'] },
  { id: 'h191', year: 191, month: 3, title: '孫堅戰死', text: '孫堅在襄陽附近追擊敵軍時中伏身亡。長子孫策暫依附袁術,等待重新起家的機會。', actors: ['sunjian', 'sunce', 'liubiao', 'yuanshu'] },
  { id: 'h191b', year: 191, month: 8, title: '袁紹取得冀州', text: '袁紹取代韓馥,據有冀州,從此成為河北最強大的勢力。', actors: ['yuanshao'] },
  { id: 'h192', year: 192, month: 4, title: '董卓被殺', text: '司徒王允利用呂布除掉董卓。李傕、郭汜隨後攻入長安,朝廷再度陷入動盪。', actors: ['dongzhuo', 'lvbu'] },
  { id: 'h194', year: 194, month: 3, title: '徐州易主', text: '曹操為報父仇進攻徐州,陶謙病逝前把徐州託付給劉備。呂布在濮陽與曹操交鋒,又投靠劉備。', actors: ['caocao', 'taoqian', 'liubei', 'lvbu'] },
  { id: 'h196', year: 196, month: 8, title: '曹操迎獻帝都許', text: '漢獻帝輾轉東歸洛陽,曹操趁機迎駕遷都許縣,「挾天子以令諸侯」,在政治上取得了主動。', actors: ['caocao', 'xunyu'], era: { name: '遷都許縣', goldMult: 1.1, expMult: 1, dropMult: 1, months: 6 } },
  { id: 'h198', year: 198, month: 12, title: '下邳之戰', text: '曹操與劉備合圍下邳,呂布兵敗被擒。一代飛將就此落幕。', actors: ['caocao', 'liubei', 'lvbu', 'zhangliao'] },
  { id: 'h199', year: 199, month: 6, title: '袁術、公孫瓚相繼敗亡', text: '袁術稱帝後眾叛親離,病死途中;公孫瓚被袁紹圍困,自焚而死。河北的局勢從此由袁紹一人主導。', actors: ['yuanshu', 'gongsunzan', 'yuanshao'] },
  { id: 'h200', year: 200, month: 4, title: '孫策遇刺,孫權繼位', text: '孫策遇刺身亡,年僅二十六歲。十九歲的孫權接掌江東,在周瑜、張昭等人輔佐下穩住了局面。', actors: ['sunce', 'sunquan', 'zhouyu'] },
  { id: 'h200b', year: 200, month: 10, title: '官渡之戰', text: '曹操以少敵多,奇襲烏巢燒毀袁軍糧草,在官渡大破袁紹。北方的力量對比就此逆轉。', actors: ['caocao', 'yuanshao', 'xiahoudun', 'xuhuang', 'zhanghe'], era: { name: '官渡之戰', goldMult: 1.1, expMult: 1.1, dropMult: 1, months: 6, factions: ['yu', 'ji'] } },
  { id: 'h202', year: 202, month: 6, title: '袁紹病逝', text: '袁紹病逝,諸子為繼承權相爭。曹操趁勢逐步蠶食河北。', actors: ['yuanshao', 'caocao'] },
  { id: 'h207', year: 207, month: 5, title: '三顧茅廬', text: '劉備屯駐新野,三次拜訪隆中的諸葛亮,聽取「隆中對」,定下占荊州、取益州、三分天下的長遠大計。', actors: ['liubei', 'zhugeliang'], era: { name: '求賢若渴', goldMult: 1, expMult: 1.1, dropMult: 1, months: 4 } },
  { id: 'h207b', year: 207, month: 11, title: '郭嘉病逝', text: '曹操北征烏桓凱旋途中,謀士郭嘉病逝。曹操為之痛惜,後來說起赤壁之敗,仍時時想起他。', actors: ['guojia', 'caocao'] },
  { id: 'h208', year: 208, month: 8, title: '劉表病逝,荊州易主', text: '劉表病逝,次子劉琮繼位,在曹操大軍壓境時選擇投降。劉備帶著追隨的百姓南撤,在長坂被追上,趙雲在亂軍中護住幼主。', actors: ['liubiao', 'liubei', 'zhaoyun', 'caocao'] },
  { id: 'h208b', year: 208, month: 11, title: '赤壁之戰', text: '孫權、劉備結盟抗曹。周瑜以火攻大破曹軍水師於赤壁,曹操退回北方。天下三分的格局由此成形。', actors: ['zhouyu', 'zhugeliang', 'huanggai', 'lusu', 'caocao', 'sunquan', 'liubei'], era: { name: '赤壁烽火', goldMult: 1, expMult: 1.2, dropMult: 1.1, months: 6, factions: ['jiang', 'jing'] } },
  { id: 'h210', year: 210, month: 6, title: '周瑜病逝', text: '周瑜在籌劃進取益州途中病逝。魯肅接替他,繼續維持孫劉聯盟。', actors: ['zhouyu', 'lusu'] },
  { id: 'h211', year: 211, month: 7, title: '潼關之戰', text: '馬超、韓遂等關西諸將聯合抗曹,曹操用離間之計分化聯軍,擊破馬超於渭南。', actors: ['machao', 'caocao', 'matteng'] },
  { id: 'h214', year: 214, month: 6, title: '劉備取益州', text: '劉備率軍入蜀,圍成都後劉璋出降。劉備有了荊、益二州,與曹操、孫權鼎足而立。龐統在進軍途中戰死。', actors: ['liubei', 'liuzhang', 'pangtong', 'fazheng', 'zhugeliang'], era: { name: '入主益州', goldMult: 1.1, expMult: 1, dropMult: 1, months: 6, factions: ['yi'] } },
  { id: 'h215', year: 215, month: 8, title: '逍遙津', text: '孫權率大軍進攻合肥,張遼只帶八百壯士突襲吳軍大營,威震江東。', actors: ['zhangliao', 'sunquan'] },
  { id: 'h219', year: 219, month: 7, title: '漢中之戰,劉備稱漢中王', text: '劉備在定軍山斬殺夏侯淵,取得漢中,自稱漢中王。同年關羽北伐襄樊、水淹七軍,威震華夏。', actors: ['liubei', 'huangzhong', 'fazheng', 'xiahouyuan', 'guanyu'], era: { name: '漢中大捷', goldMult: 1, expMult: 1.1, dropMult: 1, months: 4, factions: ['yi', 'jing'] } },
  { id: 'h219b', year: 219, month: 12, title: '呂蒙襲荊州', text: '呂蒙白衣渡江,奇襲荊州後方。關羽腹背受敵,敗走麥城。蜀吳聯盟就此破裂。', actors: ['lvmeng', 'guanyu', 'lusu', 'luxun'] },
  { id: 'h220', year: 220, month: 2, title: '曹操逝世,曹丕稱帝', text: '曹操病逝洛陽。曹丕繼任後逼漢獻帝禪讓,建立魏國。四百年的漢室,至此落幕。', actors: ['caocao', 'caopi'], era: { name: '改朝換代', goldMult: 1, expMult: 1, dropMult: 1.1, months: 6 } },
  { id: 'h221', year: 221, month: 4, title: '劉備稱帝,張飛遇害', text: '劉備在成都稱帝,延續漢統,史稱蜀漢。為關羽報仇的出兵前夕,張飛被部下所害。', actors: ['liubei', 'zhangfei'] },
  { id: 'h222', year: 222, month: 6, title: '夷陵之戰', text: '劉備傾國東征,陸遜堅守不戰、待敵疲憊後火燒連營,蜀軍大敗。孫權接著受封為吳王。', actors: ['liubei', 'luxun', 'sunquan'], era: { name: '夷陵之敗', goldMult: 0.95, expMult: 1.1, dropMult: 1, months: 4, factions: ['jiang'] } },
  { id: 'h223', year: 223, month: 4, title: '白帝託孤', text: '劉備病逝白帝城,臨終將幼主劉禪與國事託付給諸葛亮。', actors: ['liubei', 'zhugeliang'] },
  { id: 'h229', year: 229, month: 4, title: '孫權稱帝', text: '孫權在武昌稱帝,三國鼎立的局面正式成立。蜀吳再度結盟。', actors: ['sunquan', 'zhaoyun'], era: { name: '三國鼎立', goldMult: 1.1, expMult: 1.1, dropMult: 1.1, months: 12, factions: ['jiang', 'yi', 'yu'] } },
  { id: 'h234', year: 234, month: 8, title: '諸葛亮病逝五丈原', text: '諸葛亮第五次北伐,與司馬懿在渭水南岸相持百餘日,病逝軍中。蜀漢由姜維等人接續北伐。', actors: ['zhugeliang', 'simayi', 'weiyan', 'jiangwei'] },
  { id: 'h249', year: 249, month: 1, title: '高平陵之變', text: '司馬懿趁曹爽陪同皇帝謁陵之際發動政變,奪取曹魏實權。', actors: ['simayi'] },
  { id: 'h263', year: 263, month: 10, title: '蜀漢滅亡', text: '魏軍兵分三路伐蜀,鄧艾偷渡陰平直取成都,劉禪出降。姜維在劍閣苦戰,終究無力回天。', actors: ['dengai', 'zhonghui', 'jiangwei'] },
  { id: 'h265', year: 265, month: 12, title: '司馬炎代魏', text: '司馬炎逼魏帝禪讓,建立晉朝。三國鼎立的時代走向最後的結局。', actors: ['simayi'] },
];

/** 最後一件大事之後,時間軸還沒結束:到這一年,三國歸晉。 */
export const historyEnd = 280;

export const eventsUpTo = (now: { year: number; month: number }): HistoryEvent[] => historyEvents.filter((e) => ym(e.year, e.month) <= ym(now.year, now.month));
export const nextEvent = (now: { year: number; month: number }): HistoryEvent | null => historyEvents.find((e) => ym(e.year, e.month) > ym(now.year, now.month)) ?? null;
export const activeEras = (now: { year: number; month: number }): Array<{ id: string; buff: EraBuff; endsYm: number }> =>
  eventsUpTo(now)
    .filter((e) => e.era && ym(now.year, now.month) < ym(e.year, e.month) + e.era.months)
    .map((e) => ({ id: e.id, buff: e.era!, endsYm: ym(e.year, e.month) + e.era!.months }));
