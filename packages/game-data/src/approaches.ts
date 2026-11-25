import type { ApproachKind, RecallKey, Role } from '@sgz/core';

/**
 * 人物主動來往的內容:來信、登門、求助。全部原創。
 *
 * 每一件都有幾個回應可以選。回應有兩種:
 * - 當場了結:付出(金幣)與得到(交情、經驗、名望、金幣)立刻結算。
 * - 接下一件事(task):在期限內做完才有回報,逾期算失信。
 *
 * 文字裡的 {name} 是人物、{me} 是玩家、{city} 是人物所在的城、{target} 是任務要去的城、{n} 是任務的數量、{days} 是期限(遊戲日)。
 * 金幣一律用「幾場同等級出征的收入」表示,經驗用「升級所需的比例」表示,這樣不同等級都合理。
 */

export type ApproachWho = 'friend' | 'sworn' | 'rival';
export type ApproachTaskType = 'win' | 'spar' | 'travel' | 'visit' | 'duel';

export interface ApproachEffect {
  /** 交情(可以是負的) */
  bond?: number;
  /** 得到的金幣(幾場出征) */
  goldFights?: number;
  /** 得到的經驗(升級所需的比例) */
  expPct?: number;
  /** 名望(可以是負的) */
  fame?: number;
}

export interface ApproachOption {
  id: string;
  label: string;
  /** 選了之後的那句話 */
  text: string;
  /** 要付的金幣(幾場出征) */
  costFights?: number;
  /** 當場了結的結果 */
  effect?: ApproachEffect;
  /** 接下一件事 */
  task?: {
    type: ApproachTaskType;
    amount: number;
    days: number;
    /** 做完的回報與那句話 */
    reward: ApproachEffect;
    doneText: string;
    /** 逾期的後果與那句話 */
    fail: ApproachEffect;
    failText: string;
  };
}

export interface ApproachDef {
  id: string;
  kind: ApproachKind;
  /** 誰會這樣來找你:一般的相識、結義的兄弟、宿敵 */
  who: ApproachWho;
  /** 交情至少要到第幾階(宿敵不看) */
  minTier: number;
  /** 只有這些定位的人物會這樣做 */
  roles?: Role[];
  /** 要和你在同一座城(登門) */
  sameCity?: boolean;
  /** 要和你不在同一座城(邀你過去、叫你來應戰) */
  otherCity?: boolean;
  /** 任務要去的城:從玩家所在城的鄰城挑一座 */
  needTarget?: boolean;
  weight: number;
  /** 這件事的簡稱,日後被提起時用(「上回{memo}」) */
  memo: string;
  title: string;
  text: string;
  options: ApproachOption[];
  /** 放著不理、過期時的後果(沒有就是沒事) */
  ignored?: ApproachEffect;
}

export const approaches: ApproachDef[] = [
  // ---------------------------------------------------------------- 來信
  {
    id: 'letter_greet',
    memo: '來信問候',
    kind: 'letter',
    who: 'friend',
    minTier: 1,
    weight: 10,
    title: '{name}的來信',
    text: '「{me}足下:別來無恙?{city}近日還算太平,只是事情一件接一件。有空來坐坐,想聽你說說外面的事。」',
    options: [
      { id: 'reply', label: '回信致意', text: '你寫了一封回信,把近來的見聞一一說了。', effect: { bond: 3 } },
      { id: 'gift', label: '回信並附上薄禮', text: '你回了信,還託人帶了一份土產過去。', costFights: 3, effect: { bond: 6 } },
    ],
  },
  {
    id: 'letter_invite',
    memo: '邀你去喝酒',
    kind: 'letter',
    who: 'friend',
    minTier: 1,
    otherCity: true,
    weight: 8,
    title: '{name}邀你一敘',
    text: '「{me}足下:我在{city}得了一罈好酒,一個人喝沒有意思。{days} 日之內你若路過,務必來一趟。」',
    options: [
      {
        id: 'accept',
        label: '回信說一定到',
        text: '你回信說一定到。',
        task: {
          type: 'visit',
          amount: 1,
          days: 4,
          reward: { bond: 6, expPct: 0.05 },
          doneText: '{name}見你真的來了,十分高興,那罈酒喝到半夜。',
          fail: { bond: -3 },
          failText: '你沒有去。{name}的那罈酒,聽說後來是一個人喝掉的。',
        },
      },
      { id: 'decline', label: '回信婉拒', text: '你回信說近來走不開,改日再登門。', effect: { bond: 1 } },
    ],
  },
  {
    id: 'letter_advice',
    memo: '寄手抄給你',
    kind: 'letter',
    who: 'friend',
    minTier: 2,
    weight: 6,
    title: '{name}寄來一卷手抄',
    text: '「{me}足下:前些日子整理舊物,翻出早年抄的幾頁心得。放在我這裡也是蒙塵,寄給你,或許用得上。」',
    options: [{ id: 'read', label: '細細讀完,回信道謝', text: '你花了一個晚上讀完,有幾處看了好幾遍。', effect: { bond: 2, expPct: 0.06 } }],
  },
  {
    id: 'letter_sworn',
    memo: '寄盤纏給你',
    kind: 'letter',
    who: 'sworn',
    minTier: 0,
    weight: 9,
    title: '{name}捎來家書',
    text: '「{me}:聽往來的人說你近來奔波,想必花費不小。這點盤纏先拿去用,不許推辭。自己保重。」',
    options: [
      { id: 'keep', label: '收下,回信報平安', text: '你把盤纏收好,回了一封長信。', effect: { bond: 2, goldFights: 8 } },
      { id: 'return', label: '把盤纏原封退回', text: '你把盤纏退了回去,信裡說自己還過得去,請他留著用。', effect: { bond: 4, fame: 3 } },
    ],
  },
  {
    id: 'letter_challenge',
    memo: '下戰書',
    kind: 'letter',
    who: 'rival',
    minTier: 0,
    otherCity: true,
    weight: 10,
    title: '{name}的戰書',
    text: '「{me}:聽說你到處說要勝過我。口說無憑。{days} 日之內,我在{city}等你。不來,就別再提這件事。」',
    options: [
      {
        id: 'accept',
        label: '回信應戰',
        text: '你在戰書背面寫了兩個字「必到」,讓信使帶了回去。',
        task: {
          type: 'duel',
          amount: 1,
          days: 4,
          reward: { fame: 12, expPct: 0.04 },
          doneText: '你如約到了。不論勝負,這件事傳了出去,人人都說你是個敢赴約的。',
          fail: { fame: -12 },
          failText: '你沒有去。{name}把這件事說了出去,有人在背後笑你避戰。',
        },
      },
      { id: 'decline', label: '不予理會', text: '你把戰書扔進了火盆。', effect: { fame: -4 } },
    ],
  },
  {
    id: 'letter_rival_taunt',
    memo: '託人帶話',
    kind: 'letter',
    who: 'rival',
    minTier: 0,
    weight: 5,
    title: '{name}託人帶話',
    text: '來人說,{name}讓他帶一句話:「上回那一場,你出手還是太急。」說完就走了。',
    options: [
      { id: 'think', label: '把這句話想了一晚', text: '你回想那一場的每一合。他說得沒錯。', effect: { expPct: 0.03 } },
      { id: 'scoff', label: '冷笑一聲,回敬一句', text: '你讓來人帶話回去:「下回他就知道了。」這句話很快傳開。', effect: { fame: 3 } },
    ],
  },

  // ---------------------------------------------------------------- 登門
  {
    id: 'call_drop_by',
    memo: '登門坐坐',
    kind: 'call',
    who: 'friend',
    minTier: 2,
    sameCity: true,
    weight: 10,
    title: '{name}登門',
    text: '有人敲門。開門一看,是{name}:「路過,想著你住在這附近,就進來看看。」',
    options: [
      { id: 'feast', label: '設宴款待', text: '你讓人去買酒菜,擺了一桌。{name}走的時候已經有幾分醉意。', costFights: 5, effect: { bond: 7, fame: 4 } },
      { id: 'tea', label: '清茶相待', text: '你煮了一壺茶,兩人坐著說了一下午的話。', effect: { bond: 3 } },
      { id: 'away', label: '推說有事,改日再敘', text: '你說正要出門。{name}點點頭走了,看不出高不高興。', effect: { bond: -3 } },
    ],
  },
  {
    id: 'call_spar',
    memo: '找你過招',
    kind: 'call',
    who: 'friend',
    minTier: 2,
    roles: ['dps', 'tank'],
    sameCity: true,
    weight: 7,
    title: '{name}找你過招',
    text: '{name}提著兵器站在院子裡:「手癢。城裡找不到像樣的對手,只好來找你。」',
    options: [
      { id: 'accept', label: '奉陪', text: '你們在院子裡拆了幾十招,誰也沒佔到便宜。收手之後他指點了你兩處。', effect: { bond: 4, expPct: 0.05 } },
      { id: 'decline', label: '今天不行', text: '你說今天身上帶傷。{name}有些掃興地走了。', effect: { bond: -1 } },
    ],
  },
  {
    id: 'call_talk',
    memo: '找你商量事情',
    kind: 'call',
    who: 'friend',
    minTier: 2,
    roles: ['support', 'healer'],
    sameCity: true,
    weight: 7,
    title: '{name}來找你商量',
    text: '{name}進門就把一卷文書攤在桌上:「這件事我拿不定主意,想聽聽旁人怎麼看。你說。」',
    options: [
      { id: 'advise', label: '認真幫他想', text: '你們推敲到深夜。臨走時他說:「你這樣想,我倒是沒想到。」', effect: { bond: 5, expPct: 0.04 } },
      { id: 'polite', label: '說自己不懂這些', text: '你推說自己是個粗人。{name}笑了笑,收起文書。', effect: { bond: 0 } },
    ],
  },
  {
    id: 'call_sworn',
    memo: '提酒來找你',
    kind: 'call',
    who: 'sworn',
    minTier: 0,
    sameCity: true,
    weight: 12,
    title: '{name}來了',
    text: '{name}不等人通報就走了進來,手上提著酒:「今晚不談公事。」',
    options: [
      { id: 'night', label: '對坐夜話', text: '你們從少年時說到眼前,又說到以後。天亮的時候酒還剩半罈。', effect: { bond: 3, expPct: 0.08 } },
      { id: 'early', label: '陪他喝一杯就歇下', text: '你明天還有事,喝了一杯就送他出門。他擺擺手說不要緊。', effect: { bond: 1 } },
    ],
  },

  // ---------------------------------------------------------------- 求助
  {
    id: 'plea_bandits',
    memo: '請你清賊',
    kind: 'plea',
    who: 'friend',
    minTier: 1,
    roles: ['dps', 'tank'],
    weight: 9,
    title: '{name}請你出手',
    text: '{name}派人來說:「近來各處的賊人越鬧越兇,我這裡分不出人手。你若方便,{days} 日之內替我清掉 {n} 股,算我欠你一次。」',
    options: [
      {
        id: 'accept',
        label: '答應',
        text: '你讓來人回去說:這件事交給你。',
        task: {
          type: 'win',
          amount: 8,
          days: 3,
          reward: { bond: 10, goldFights: 10, fame: 8 },
          doneText: '{name}派人送來謝禮:「說到做到。這份情我記下了。」',
          fail: { bond: -4 },
          failText: '期限過了,你沒有做到。{name}沒說什麼,只是另外找了人。',
        },
      },
      { id: 'decline', label: '推辭', text: '你說自己也抽不出身。來人行了個禮走了。', effect: { bond: -2 } },
    ],
    ignored: { bond: -1 },
  },
  {
    id: 'plea_gold',
    memo: '向你週轉',
    kind: 'plea',
    who: 'friend',
    minTier: 1,
    weight: 7,
    title: '{name}向你週轉',
    text: '{name}派來的人有些難以啟齒:「主人近來要安頓一批流民,手頭實在緊。不知您能不能週轉一些?」',
    options: [
      { id: 'lend', label: '拿出一筆錢', text: '你二話不說取了錢交給來人。幾天後,這件事在{city}傳開了。', costFights: 12, effect: { bond: 9, fame: 6 } },
      { id: 'some', label: '手頭也緊,給一點心意', text: '你拿了一點錢,說是心意。來人千恩萬謝。', costFights: 3, effect: { bond: 3 } },
      { id: 'decline', label: '說自己也沒有餘錢', text: '你說自己也是有一天過一天。來人低頭走了。', effect: { bond: -2 } },
    ],
    ignored: { bond: -1 },
  },
  {
    id: 'plea_message',
    memo: '託你送信',
    kind: 'plea',
    who: 'friend',
    minTier: 1,
    roles: ['support', 'healer'],
    needTarget: true,
    weight: 8,
    title: '{name}託你送信',
    text: '{name}派人送來一封封了火漆的信:「這封信要送到{target},交給別人我不放心。{days} 日之內送到就行。」',
    options: [
      {
        id: 'accept',
        label: '收下信',
        text: '你把信收進懷裡。',
        task: {
          type: 'travel',
          amount: 1,
          days: 4,
          reward: { bond: 9, goldFights: 8, expPct: 0.04 },
          doneText: '信送到了。收信的人看完,另外包了一份謝禮讓你帶著。',
          fail: { bond: -4 },
          failText: '期限過了,信還在你懷裡。{name}後來派了別人重送一次。',
        },
      },
      { id: 'decline', label: '說自己不往那邊去', text: '你把信退了回去。', effect: { bond: -2 } },
    ],
    ignored: { bond: -1 },
  },
  {
    id: 'plea_spar',
    memo: '請你當陪練',
    kind: 'plea',
    who: 'friend',
    minTier: 1,
    weight: 6,
    title: '{name}請你當陪練',
    text: '{name}派人來說:「我這裡有幾個後生,自以為了不起。{days} 日之內,你隨便找人切磋 {n} 場,讓他們在旁邊看看什麼叫真功夫。」',
    options: [
      {
        id: 'accept',
        label: '答應',
        text: '你說這有什麼難的。',
        task: {
          type: 'spar',
          amount: 3,
          days: 3,
          reward: { bond: 8, expPct: 0.05, fame: 4 },
          doneText: '那幾個後生看完,回去練得比誰都勤。{name}特地讓人來道謝。',
          fail: { bond: -3 },
          failText: '你一直沒騰出空。{name}的那幾個後生,還是一樣自以為了不起。',
        },
      },
      { id: 'decline', label: '推辭', text: '你說近來不想動手。', effect: { bond: -1 } },
    ],
    ignored: { bond: -1 },
  },
  {
    id: 'plea_sworn',
    memo: '把事情託給你',
    kind: 'plea',
    who: 'sworn',
    minTier: 0,
    weight: 8,
    title: '{name}有事相託',
    text: '「{me}:這件事我只信得過你。近來有人在暗處跟我過不去,{days} 日之內,替我在外頭打出 {n} 場勝仗,讓他們知道我不是一個人。」',
    options: [
      {
        id: 'accept',
        label: '兄弟的事就是我的事',
        text: '你回了四個字:「包在我身上。」',
        task: {
          type: 'win',
          amount: 12,
          days: 3,
          reward: { bond: 6, goldFights: 14, fame: 12, expPct: 0.05 },
          doneText: '消息傳開之後,那些人收斂了。{name}來信只有一句:「有你這個兄弟,夠了。」',
          fail: { bond: -8, fame: -5 },
          failText: '你沒有做到。{name}沒有責怪你,但信比以前短了。',
        },
      },
      { id: 'decline', label: '這一次幫不上', text: '你回信說實在分不開身。寫的時候手有點重。', effect: { bond: -5 } },
    ],
    ignored: { bond: -3 },
  },
];

export const approachById = new Map(approaches.map((a) => [a.id, a]));

export const APPROACH_TASK_TEXT: Record<ApproachTaskType, (n: number, target: string) => string> = {
  win: (n) => `出征打贏 ${n} 場`,
  spar: (n) => `和任何人切磋 ${n} 場`,
  travel: (_n, target) => `走到${target}`,
  visit: (_n, target) => `到${target}登門拜訪他`,
  duel: (_n, target) => `到${target}和他對決一場`,
};

/**
 * 往事:人物來找你時,會先提起你們之間發生過的一件事。
 * {name} 是人物、{memo} 是上一次來往的簡稱、{n} 是天數或次數。
 */
export const APPROACH_RECALLS: Record<RecallKey, string[]> = {
  kept: ['上回{memo},你說到做到,{name}一直記著。', '{name}沒有忘記:上回{memo},你沒讓人失望。'],
  broken: ['上回{memo},你答應了卻沒有做到。{name}沒有再提,可也沒有忘。', '上回{memo}的事,後來不了了之。{name}這回開口之前,想了很久。'],
  ignored: ['上回{memo},一直沒等到你的回音。', '上回{memo},你沒有理會。{name}還是又派人來了。'],
  slighted: ['上回{memo},你的回應讓{name}有些下不了台。', '上回{memo},{name}是掃興回去的。'],
  favored: ['上回{memo},你的心意{name}還記在心上。', '上回{memo},你待人很厚,{name}逢人就提。'],
  duel_won: ['上回對決是你贏了,{name}顯然還沒放下。', '上回敗給你的那一場,{name}至今耿耿於懷。'],
  duel_lost: ['上回對決,你敗在{name}手下。', '上回那一場你輸了,{name}可沒打算讓你忘記。'],
  gift: ['你前些日子送的禮,{name}還擺在案頭。', '{name}還惦記著你前幾天送來的那份禮。'],
  absent: ['你已經 {n} 個遊戲日沒有去看{name}了。', '算起來,你有 {n} 個遊戲日沒登{name}的門了。'],
  sworn: ['你們結義至今已經 {n} 個遊戲日。', '結義 {n} 個遊戲日了,{name}待你還是和當初一樣。'],
  regular: ['你登門拜訪過{name} {n} 回,門房早就認得你。', '你去過{name}那裡 {n} 回了,茶放在哪裡你都知道。'],
  old: ['你們相識已有 {n} 個遊戲日。', '認識 {n} 個遊戲日了,{name}和你說話早就不必客套。'],
};
