import type { Grade, Role } from '@sgz/core';

/**
 * 勢力與可挖角的武將。名字全部原創,不對應任何歷史或遊戲人物。
 * 勢力與君主是本專案虛構的州郡勢力(西元 170 年還沒有群雄割據)。
 */
export interface FactionDef {
  id: string;
  name: string;
  lord: string;
  color: string;
  capital: string;
  motto: string;
}

export const factions: FactionDef[] = [
  { id: 'court', name: '京畿朝廷', lord: '呂承', color: '#b8860b', capital: 'luoyang', motto: '名分在握,但號令不出京畿。' },
  { id: 'jing', name: '荊襄府', lord: '魏景淵', color: '#2e7d5b', capital: 'xiangyang', motto: '坐擁江漢,閉門自守。' },
  { id: 'yu', name: '豫潁盟', lord: '柳衡', color: '#7b4fa3', capital: 'xuchang', motto: '豪強結盟,人才濟濟。' },
  { id: 'ji', name: '冀北軍', lord: '高崇', color: '#b03a2e', capital: 'ye', motto: '兵多將廣,鐵騎如雲。' },
  { id: 'jiang', name: '江東會', lord: '周昶', color: '#2874a6', capital: 'jianye', motto: '舟師精銳,據江而守。' },
  { id: 'yi', name: '益州府', lord: '嚴正', color: '#a5651e', capital: 'chengdu', motto: '蜀道難行,自成天地。' },
];
export const factionById = new Map(factions.map((f) => [f.id, f]));

export interface OfficerDef {
  id: string;
  name: string;
  gender: 'male' | 'female';
  role: Role;
  level: number;
  grade: Grade;
  /** 平常待在哪座城 */
  city: string;
  note: string;
}

export const officers: OfficerDef[] = [
  { id: 'o_lushu', name: '陸書生', gender: 'male', role: 'support', level: 12, grade: 'B', city: 'xinye', note: '落第的書生,能背整本兵書。' },
  { id: 'o_gengtie', name: '耿鐵錘', gender: 'male', role: 'tank', level: 14, grade: 'B', city: 'xiangyang', note: '鐵匠出身,一雙手臂能舉起城門。' },
  { id: 'o_hanyi', name: '韓醫士', gender: 'male', role: 'healer', level: 16, grade: 'A', city: 'jiangling', note: '跟著商隊走遍荊襄的老醫士。' },
  { id: 'o_qiaoer', name: '喬二娘', gender: 'female', role: 'dps', level: 18, grade: 'A', city: 'jiangxia', note: '江上討生活的女頭領,水性與刀法都好。' },
  { id: 'o_ruan', name: '阮長風', gender: 'male', role: 'dps', level: 20, grade: 'B', city: 'changsha', note: '山越出身的獵手,弓箭從不落空。' },
  { id: 'o_songdan', name: '宋丹青', gender: 'female', role: 'support', level: 19, grade: 'A', city: 'wan', note: '畫師,也是行軍圖的好手。' },
  { id: 'o_wenguang', name: '溫廣', gender: 'male', role: 'tank', level: 22, grade: 'B', city: 'runan', note: '豪族私兵的老教頭。' },
  { id: 'o_xiaoyan', name: '蕭雁', gender: 'female', role: 'healer', level: 24, grade: 'A', city: 'xuchang', note: '醫館世家的女兒,從不輕言放棄。' },
  { id: 'o_guzhao', name: '顧昭', gender: 'male', role: 'support', level: 26, grade: 'S', city: 'chenliu', note: '年輕的謀士,據說能算準對手的下一步。' },
  { id: 'o_yuwen', name: '于問天', gender: 'male', role: 'dps', level: 28, grade: 'A', city: 'luoyang', note: '前朝禁軍的後裔,刀法有宮廷氣。' },
  { id: 'o_beiyu', name: '貝玉衡', gender: 'female', role: 'support', level: 27, grade: 'A', city: 'shouchun', note: '淮南出身的軍師,擅長水戰佈陣。' },
  { id: 'o_luzhan', name: '盧戰', gender: 'male', role: 'tank', level: 30, grade: 'A', city: 'jianye', note: '舟師出身的重盾,守船如守城。' },
  { id: 'o_tangyue', name: '唐月', gender: 'female', role: 'dps', level: 29, grade: 'B', city: 'xiapi', note: '下邳城頭的神射手。' },
  { id: 'o_fengzhi', name: '馮之', gender: 'male', role: 'healer', level: 28, grade: 'B', city: 'puyang', note: '河岸邊的草藥商,醫術不輸大夫。' },
  { id: 'o_yanrui', name: '嚴銳', gender: 'male', role: 'dps', level: 33, grade: 'S', city: 'ye', note: '冀州第一快刀,出手不留餘地。' },
  { id: 'o_beijin', name: '北金', gender: 'female', role: 'tank', level: 32, grade: 'A', city: 'beiping', note: '胡漢混血的女騎士,連馬帶人一身是鐵。' },
  { id: 'o_shenyou', name: '申猷', gender: 'male', role: 'support', level: 34, grade: 'A', city: 'jinyang', note: '并州的老謀士,沉默寡言。' },
  { id: 'o_guanfu', name: '關扶', gender: 'male', role: 'tank', level: 35, grade: 'B', city: 'changan', note: '守過西京城門的老兵。' },
  { id: 'o_qiangbo', name: '羌伯', gender: 'male', role: 'dps', level: 33, grade: 'A', city: 'tianshui', note: '涼州羌人的勇士,馬上功夫無人能及。' },
  { id: 'o_dengju', name: '鄧鞠', gender: 'female', role: 'healer', level: 22, grade: 'B', city: 'hanzhong', note: '五斗米道出身的女醫。' },
  { id: 'o_zhaoyuan', name: '趙原', gender: 'male', role: 'support', level: 24, grade: 'A', city: 'chengdu', note: '蜀中的文書官,熟悉山川險隘。' },
  { id: 'o_leilie', name: '雷烈', gender: 'male', role: 'dps', level: 25, grade: 'B', city: 'hanzhong', note: '棧道上打過無數埋伏的獵戶。' },
  { id: 'o_yelan', name: '葉嵐', gender: 'female', role: 'dps', level: 17, grade: 'B', city: 'wan', note: '流民中長大的女刀客。' },
  { id: 'o_ouyang', name: '歐陽訥', gender: 'male', role: 'tank', level: 21, grade: 'C', city: 'shouchun', note: '不愛說話,但誰也推不動。' },
];
export const officerById = new Map(officers.map((o) => [o.id, o]));
