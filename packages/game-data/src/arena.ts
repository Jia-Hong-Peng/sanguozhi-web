import type { EnemyDef } from '@sgz/core';

export interface Rival extends EnemyDef {
  /** 名次(1 最強)。玩家插入後,比玩家弱的對手名次會往後移。 */
  rank: number;
  title: string;
}

const NAMES: Array<[string, string]> = [
  ['江東猛虎', '孫堅舊部'],
  ['河北力士', '袁氏門客'],
  ['荊襄名士', '劉表座上賓'],
  ['幽州突騎', '公孫瓚白馬義從'],
  ['涼州悍將', '董卓帳下'],
  ['並州狼騎', '丁原麾下'],
  ['司隸捕盜', '洛陽北部尉屬'],
  ['西園校尉', '靈帝禁軍'],
  ['羽林郎', '宮門宿衛'],
  ['虎賁郎', '宮門宿衛'],
  ['騎都尉屬官', '邊郡軍吏'],
  ['義從都伯', '烏桓降騎'],
  ['邊軍伍長', '塞上老兵'],
  ['豪族護院', '潁川世家'],
  ['槍術教頭', '州郡武學'],
  ['刀客雷震', '江湖遊俠'],
  ['鏢師周猛', '商隊護衛'],
  ['遊俠韓成', '四海為家'],
  ['獵戶陳虎', '山中獵人'],
  ['鄉勇隊長', '里中壯丁'],
];

/**
 * 擂台 NPC 對手。這些不是真人玩家,UI 會明確標示。
 * 名次 20 最弱(5 級),名次 1 最強(30 級)。
 */
export const rivals: Rival[] = NAMES.map(([name, title], i) => {
  const rank = i + 1;
  const level = Math.round(5 + (20 - rank) * 1.3);
  return {
    id: `rival_${String(rank).padStart(2, '0')}`,
    rank,
    name,
    title,
    description: title,
    regionId: 'arena',
    levelMin: level,
    levelMax: level,
    unlockLevel: 1,
    tag: '武將',
    mods: { hp: 1.05, dmg: 1.05, armor: 1.05 },
    expMult: 1,
    goldMult: 1,
    dropMult: 0,
    lootBonus: 0,
    fame: 0,
    art: 'officer',
  };
});
