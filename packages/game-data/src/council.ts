/**
 * 評定:每隔幾個遊戲日,主公(沒仕官就是所在城的太守)拿出幾件差事,武將挑一件領命,期末考核。全部原創。
 * 差事只定義「做什麼算數、標準要做幾次、做得好哪一項屬性會有歷練」;數值倍率都在 balance.council。
 */
export type CouncilKind = 'gov' | 'win' | 'boss' | 'dungeon' | 'arena' | 'spar' | 'intrigue' | 'war' | 'loot';
export type CouncilAttr = 'str' | 'dex' | 'agi' | 'con' | 'cha' | 'int';

export interface CouncilMissionDef {
  id: string;
  kind: CouncilKind;
  /** gov 類:要下的是哪一種內政指令 */
  target?: 'agri' | 'commerce' | 'tech' | 'training' | 'defense';
  title: string;
  /** 「照常領命」時要做幾次 */
  amount: number;
  /** 一次算什麼(顯示用) */
  unit: string;
  /** 考核拿到甲等時,這一項屬性得到歷練 */
  attr: CouncilAttr;
  minLevel: number;
  /** 只有仕官的人才會被交代 */
  faction: boolean;
  /** 賞賜的權重:比較花行動力或有風險的差事多一些(沒寫就是 1) */
  weight?: number;
  /** 主公交代時說的話;{city} 會換成所在城的名字 */
  brief: string;
  /** 要去哪一頁做(網頁的路徑) */
  link: string;
}

export const councilMissions: CouncilMissionDef[] = [
  { id: 'gov_agri', kind: 'gov', target: 'agri', title: '勸課農桑', amount: 12, unit: '道「農業」內政指令', attr: 'cha', minLevel: 1, faction: true, brief: '今年的收成關係到明年能養多少兵。你下去看看田裡的事,把農事抓起來。', link: 'hall' },
  { id: 'gov_commerce', kind: 'gov', target: 'commerce', title: '整頓市集', amount: 12, unit: '道「商業」內政指令', attr: 'cha', minLevel: 1, faction: true, brief: '府庫要有進帳,仗才打得下去。把市集理一理,讓商旅願意來。', link: 'hall' },
  { id: 'gov_tech', kind: 'gov', target: 'tech', title: '督造軍械', amount: 12, unit: '道「技術」內政指令', attr: 'int', minLevel: 1, faction: true, brief: '工坊裡的匠人要有人盯著,弓弩甲仗才不會偷工減料。這件事交給你。', link: 'hall' },
  { id: 'gov_training', kind: 'gov', target: 'training', title: '操練士卒', amount: 12, unit: '道「訓練」內政指令', attr: 'str', minLevel: 1, faction: true, brief: '新兵連隊列都站不齊。你到校場去,把他們練成能上陣的樣子。', link: 'hall' },
  { id: 'gov_defense', kind: 'gov', target: 'defense', title: '修繕城防', amount: 12, unit: '道「城防」內政指令', attr: 'con', minLevel: 1, faction: true, brief: '城牆有幾段去年就該修了。趁現在沒有戰事,帶人把它補起來。', link: 'hall' },
  { id: 'win', kind: 'win', title: '清剿盜匪', amount: 18, unit: '場出征勝利', attr: 'str', minLevel: 1, faction: false, weight: 1.2, brief: '{city}一帶的道路不平靜,商旅和百姓都在抱怨。出去把那些盜匪清一清。', link: 'expedition' },
  { id: 'boss', kind: 'boss', title: '討伐賊首', amount: 3, unit: '個首領', attr: 'dex', minLevel: 8, faction: false, brief: '小股的盜匪殺不完,要打就打帶頭的。去把幾個賊首拿下,其他人自然就散了。', link: 'expedition' },
  { id: 'dungeon', kind: 'dungeon', title: '攻克關隘', amount: 2, unit: '次關隘通關', attr: 'con', minLevel: 10, faction: false, weight: 1.4, brief: '有幾處險要被人佔著,不拔掉遲早是禍患。帶上你的部將,去把它打下來。', link: 'dungeons' },
  { id: 'arena', kind: 'arena', title: '擂台揚威', amount: 5, unit: '場擂台勝利', attr: 'agi', minLevel: 2, faction: false, brief: '各地的武人都在看擂台。你上去贏幾場,讓人知道這裡有能打的人。', link: 'arena' },
  { id: 'spar', kind: 'spar', title: '切磋武藝', amount: 12, unit: '次切磋', attr: 'dex', minLevel: 1, faction: false, weight: 0.7, brief: '刀槍放久了會鈍,人也是。找城裡的人過過招,輸贏不要緊,別生疏了。', link: 'city' },
  { id: 'loot', kind: 'loot', title: '蒐集軍資', amount: 4, unit: '件戰利品(出征掉落的裝備)', attr: 'cha', minLevel: 1, faction: false, weight: 1.1, brief: '庫裡的兵甲不夠用。你出去打仗的時候留意一下,能用的都帶回來。', link: 'expedition' },
  { id: 'intrigue', kind: 'intrigue', title: '行間用計', amount: 3, unit: '次成功的謀略', attr: 'int', minLevel: 5, faction: true, weight: 1.2, brief: '鄰近的城池不是鐵板一塊。你去想想辦法,能讓他們亂一點是一點。', link: 'intrigue' },
  { id: 'war', kind: 'war', title: '隨軍出戰', amount: 3, unit: '場參戰', attr: 'str', minLevel: 5, faction: true, weight: 1.3, brief: '大軍已經開拔。這一仗你也上去,我要在戰報上看到你的名字。', link: 'war' },
];

export const councilMissionById = new Map(councilMissions.map((m) => [m.id, m]));

/** 領命的方式(軍令)。倍率在 balance.council.pledges。 */
export const COUNCIL_PLEDGES = ['safe', 'normal', 'vow'] as const;
export type CouncilPledge = (typeof COUNCIL_PLEDGES)[number];
export const COUNCIL_PLEDGE_TEXT: Record<CouncilPledge, { name: string; description: string }> = {
  safe: { name: '穩紮穩打', description: '只答應做得到的份量。要做的少,賞的也少,做得再好也不算歷練。' },
  normal: { name: '照常領命', description: '照交代的份量去做。考核甲等會得到一點屬性歷練。' },
  vow: { name: '立軍令狀', description: '當眾立狀,份量加重、賞賜加倍;考核不到乙等就要受罰,並且失去器重。' },
};
