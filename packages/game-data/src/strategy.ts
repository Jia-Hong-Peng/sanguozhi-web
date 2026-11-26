import type { Grade, Role } from '@sgz/core';

/**
 * 勢力。名字全部原創,不對應任何歷史或遊戲人物。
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

