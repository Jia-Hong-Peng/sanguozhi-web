/**
 * NPC 名冊(江湖客)。名字、小隊與留言全部是原創,不對應任何歷史或遊戲人物。
 * 名字 2–8 個字,不含空白與特殊符號。
 */
export interface NpcDef {
  name: string;
  gender: 'male' | 'female';
  avatar: number;
  startLevel: number;
  cap: number;
  /** 所屬小隊的 id;沒有就是散人 */
  guild?: string;
  /** 個性:影響留言用語 */
  voice: 'bold' | 'calm' | 'merchant' | 'scholar';
}

export interface NpcGuildDef {
  id: string;
  name: string;
  /** 隊長(npcs 的名字) */
  leader: string;
  notice: string;
  /** 效力的勢力 id(strategy.ts 的 factions) */
  faction: string;
}

export const npcGuilds: NpcGuildDef[] = [
  { id: 'g_wind', name: '白楊驛', leader: '白眉客', notice: '驛站歡迎過路的朋友,有酒有火,有事說一聲。', faction: 'jing' },
  { id: 'g_iron', name: '鐵硯社', leader: '韓三刀', notice: '練武先練心。每日晨操,缺席不罰,但別偷懶。', faction: 'ji' },
  { id: 'g_moon', name: '半月商盟', leader: '柳小娘', notice: '買賣公道,只收實價。材料、兵器,價格好談。', faction: 'yu' },
];

export const npcs: NpcDef[] = [
  { name: '白眉客', gender: 'male', avatar: 3, startLevel: 28, cap: 46, guild: 'g_wind', voice: 'calm' },
  { name: '陸青梧', gender: 'female', avatar: 8, startLevel: 20, cap: 40, guild: 'g_wind', voice: 'scholar' },
  { name: '老驛丞', gender: 'male', avatar: 5, startLevel: 14, cap: 30, guild: 'g_wind', voice: 'calm' },
  { name: '石磨張', gender: 'male', avatar: 1, startLevel: 9, cap: 26, guild: 'g_wind', voice: 'bold' },
  { name: '韓三刀', gender: 'male', avatar: 2, startLevel: 30, cap: 50, guild: 'g_iron', voice: 'bold' },
  { name: '蘇雲袖', gender: 'female', avatar: 9, startLevel: 22, cap: 42, guild: 'g_iron', voice: 'calm' },
  { name: '鐵牛', gender: 'male', avatar: 0, startLevel: 12, cap: 34, guild: 'g_iron', voice: 'bold' },
  { name: '顧南風', gender: 'male', avatar: 6, startLevel: 17, cap: 38, guild: 'g_iron', voice: 'scholar' },
  { name: '柳小娘', gender: 'female', avatar: 10, startLevel: 26, cap: 44, guild: 'g_moon', voice: 'merchant' },
  { name: '錢三兩', gender: 'male', avatar: 4, startLevel: 15, cap: 32, guild: 'g_moon', voice: 'merchant' },
  { name: '米九娘', gender: 'female', avatar: 11, startLevel: 11, cap: 28, guild: 'g_moon', voice: 'merchant' },
  { name: '賀歸舟', gender: 'male', avatar: 7, startLevel: 19, cap: 36, guild: 'g_moon', voice: 'scholar' },
  { name: '裴孤鴻', gender: 'male', avatar: 2, startLevel: 24, cap: 48, voice: 'bold' },
  { name: '葉知秋', gender: 'female', avatar: 8, startLevel: 16, cap: 36, voice: 'scholar' },
  { name: '燕無咎', gender: 'male', avatar: 3, startLevel: 10, cap: 30, voice: 'bold' },
  { name: '宋小豆', gender: 'female', avatar: 9, startLevel: 7, cap: 24, voice: 'calm' },
  { name: '屠酒翁', gender: 'male', avatar: 5, startLevel: 21, cap: 41, voice: 'bold' },
  { name: '沈硯之', gender: 'male', avatar: 6, startLevel: 13, cap: 33, voice: 'scholar' },
  { name: '阿福', gender: 'male', avatar: 1, startLevel: 6, cap: 22, voice: 'calm' },
  { name: '竹夫人', gender: 'female', avatar: 10, startLevel: 18, cap: 39, voice: 'calm' },
];

/** 小隊留言。{n} 會被換成一個數字(隨機)。 */
export const npcChatter: Record<NpcDef['voice'], string[]> = {
  bold: ['今天又去關隘走了一趟,差點被首領打趴,值得!', '誰敢跟我去擂台比一場?', '新打的刀好順手,就是貴了點。', '關隘第 {n} 關的衛士力氣真大。'],
  calm: ['天色不錯,適合出征。', '慢慢來,等級不會跑掉。', '今天簽到了嗎?別忘了。', '喝杯茶,再去關隘。'],
  merchant: ['市集的材料價格又動了,有人想收鐵礦嗎?', '好貨不等人,拍賣行有幾件值得看看。', '低買高賣,這行的學問很深。', '今天收到一批新貨,歡迎來逛。'],
  scholar: ['讀書與練武一樣,貴在日日不輟。', '剛看了一本舊書,講的是行軍。', '屬性練到上限之前,別忘了補內功。', '近來江湖不太平,出門多帶藥。'],
};

/** 拍賣、市集與升級的傳聞用語。 */
export const feedLines = {
  list: (who: string, item: string) => `${who} 在拍賣行掛出了 ${item}。`,
  win: (who: string, item: string, price: number) => `${who} 以 ${price.toLocaleString()} 金幣標下了 ${item}。`,
  market: (who: string, kind: string, qty: number) => `${who} 在市集上架了 ${kind} ×${qty}。`,
  buyMarket: (who: string, kind: string, qty: number) => `${who} 在市集收走了 ${kind} ×${qty}。`,
  level: (who: string, level: number) => `${who} 的名望傳開了,已經是 ${level} 級的好手。`,
  guildTalk: (who: string, guild: string) => `${guild}的 ${who} 在小隊留了話。`,
};
