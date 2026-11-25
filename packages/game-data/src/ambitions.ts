/**
 * 志向:武將這一生想成為什麼樣的人。選一條路,分五階達成;每一階給一個稱號與獎勵,
 * 並且讓「本行」的評定差事賞賜更多。條件全部從角色現有的狀態算(不另外記事件),所以舊存檔也適用。全部原創。
 */
import type { CouncilKind } from './council';

export type AmbitionMetric =
  | 'level'
  | 'wins'
  | 'fame'
  | 'arena' // 擂台名次換算的分數(22 − 名次)
  | 'dungeons' // 關隘通關次數
  | 'dungeon_kinds' // 通關過幾座不同的關隘
  | 'rank' // 官階(0 士卒 … 6 大將軍)
  | 'council_a' // 評定拿過幾次甲等
  | 'vows' // 軍令狀如期完成幾次
  | 'favor' // 器重
  | 'growth_war' // 力量、技巧、敏捷、體質的歷練合計
  | 'growth_gov' // 魅力、智慧的歷練合計
  | 'bonds' // 相識以上的歷史人物
  | 'close_bonds' // 知交
  | 'traits' // 學會的招牌特技
  | 'pupils' // 出師的門生
  | 'mercs' // 部將人數
  | 'war_fights' // 參戰場數
  | 'cities' // 去過幾座城
  | 'stories'; // 完成的劇情任務

export const AMBITION_METRIC_TEXT: Record<AmbitionMetric, string> = {
  level: '等級',
  wins: '勝場',
  fame: '名望',
  arena: '擂台名次分數',
  dungeons: '關隘通關次數',
  dungeon_kinds: '通關過的關隘種類',
  rank: '官階',
  council_a: '評定甲等次數',
  vows: '如期完成的軍令狀',
  favor: '器重',
  growth_war: '武藝歷練(力、技、敏、體合計)',
  growth_gov: '文事歷練(魅、智合計)',
  bonds: '相識的歷史人物',
  close_bonds: '知交',
  traits: '學會的招牌特技',
  pupils: '出師的門生',
  mercs: '部將人數',
  war_fights: '參戰場數',
  cities: '去過的城池',
  stories: '完成的劇情任務',
};

export interface AmbitionStage {
  title: string;
  needs: Array<{ metric: AmbitionMetric; target: number }>;
}

export interface AmbitionDef {
  id: string;
  name: string;
  motto: string;
  description: string;
  /** 本行的評定差事:每達成一階,這幾種差事的賞賜多一些 */
  kinds: CouncilKind[];
  stages: AmbitionStage[];
}

const n = (metric: AmbitionMetric, target: number) => ({ metric, target });

export const ambitions: AmbitionDef[] = [
  {
    id: 'valor',
    name: '萬夫莫敵',
    motto: '大丈夫處世,當提三尺劍立不世之功。',
    description: '靠一身武藝闖出名號。看的是勝場、擂台與武藝上的歷練。',
    kinds: ['win', 'boss', 'arena', 'spar'],
    stages: [
      { title: '勇卒', needs: [n('level', 3), n('wins', 20)] },
      { title: '驍將', needs: [n('level', 10), n('wins', 150), n('arena', 3)] },
      { title: '猛將', needs: [n('level', 16), n('wins', 400), n('growth_war', 3)] },
      { title: '虎臣', needs: [n('level', 24), n('wins', 900), n('arena', 12), n('growth_war', 8)] },
      { title: '萬人敵', needs: [n('level', 34), n('wins', 1800), n('arena', 18), n('growth_war', 15)] },
    ],
  },
  {
    id: 'statecraft',
    name: '王佐之才',
    motto: '治世以大德,不以小惠。',
    description: '輔佐主公把地方治理好。看的是官階、評定的考核與主公的器重。',
    kinds: ['gov', 'intrigue', 'loot'],
    stages: [
      { title: '書佐', needs: [n('rank', 1), n('council_a', 1)] },
      { title: '能吏', needs: [n('rank', 2), n('council_a', 4), n('favor', 20)] },
      { title: '良臣', needs: [n('rank', 3), n('council_a', 10), n('growth_gov', 3)] },
      { title: '股肱', needs: [n('rank', 4), n('council_a', 20), n('favor', 60), n('growth_gov', 8)] },
      { title: '王佐', needs: [n('rank', 5), n('council_a', 40), n('favor', 90), n('growth_gov', 15)] },
    ],
  },
  {
    id: 'renown',
    name: '交遊天下',
    motto: '海內存知己,走到哪裡都有人認得。',
    description: '走遍各地、結交人物。看的是名望、去過的地方、知交與學來的本事。',
    kinds: ['spar', 'boss', 'loot'],
    stages: [
      { title: '遊俠', needs: [n('fame', 40), n('cities', 2), n('bonds', 1)] },
      { title: '名士', needs: [n('fame', 300), n('cities', 5), n('bonds', 6), n('close_bonds', 1)] },
      { title: '座上賓', needs: [n('fame', 900), n('close_bonds', 3), n('traits', 1), n('stories', 3)] },
      { title: '群英之友', needs: [n('fame', 2500), n('cities', 12), n('close_bonds', 6), n('traits', 3)] },
      { title: '天下名士', needs: [n('fame', 6000), n('close_bonds', 10), n('traits', 5), n('pupils', 2)] },
    ],
  },
  {
    id: 'command',
    name: '一軍之帥',
    motto: '將在謀而不在勇,兵在精而不在多。',
    description: '帶著部將打硬仗。看的是部將、關隘、參戰,以及敢不敢立軍令狀。',
    kinds: ['dungeon', 'war', 'boss'],
    stages: [
      { title: '隊率', needs: [n('level', 5), n('wins', 40)] },
      { title: '軍侯', needs: [n('level', 10), n('mercs', 2), n('dungeons', 2)] },
      { title: '偏將', needs: [n('dungeon_kinds', 2), n('dungeons', 12), n('vows', 1)] },
      { title: '上將', needs: [n('dungeon_kinds', 4), n('dungeons', 30), n('vows', 4), n('war_fights', 6)] },
      { title: '元帥', needs: [n('dungeon_kinds', 5), n('dungeons', 60), n('vows', 10), n('rank', 5)] },
    ],
  },
];

export const ambitionById = new Map(ambitions.map((a) => [a.id, a]));
