import { useEffect, useState } from 'react';
import { api, type CharacterView } from './api';
import { Avatar } from './components/Art';
import { Icon } from './components/Icons';
import { formatDuration, useGame, useTick } from './game';
import { Arena } from './pages/Arena';
import { Dungeons } from './pages/Dungeons';
import { Forge } from './pages/Forge';
import { Mercenaries } from './pages/Mercenaries';
import { BattleList, BattleReport } from './pages/Battles';
import { Expedition } from './pages/Expedition';
import { City } from './pages/City';
import { History } from './pages/History';
import { Story } from './pages/Story';
import { Overview } from './pages/Overview';
import { Shop } from './pages/Shop';
import { WorldMap } from './pages/WorldMap';
import { Hall, Intrigue, WarRoom } from './pages/Strategy';
import { Skills } from './pages/Skills';
import { Bonds } from './pages/Bonds';
import { GuildWar, GuildWarReport } from './pages/GuildWar';
import { Training } from './pages/Training';
import { Council } from './pages/Council';
import { Ambition } from './pages/Ambition';
import { Auction } from './pages/Auction';
import { Market } from './pages/Market';
import { Achievements, Guild, JadeMerchant, Leaderboard, Mailbox } from './pages/Social';

interface MenuItem {
  /** 點選單會去的那一頁 */
  id: string;
  label: string;
  /** 這一項底下的分頁(頁面上方的頁籤);沒有就是單獨一頁 */
  tabs?: Array<{ id: string; label: string }>;
}

/** 選單:相近的頁面收成一項,進去之後用上方的頁籤切換。舊的網址(#/dungeons、#/story…)都還能用。 */
const GROUPS: Array<{ title: string; items: MenuItem[] }> = [
  {
    title: '日常',
    items: [
      { id: 'overview', label: '總覽' },
      { id: 'ambition', label: '志向' },
      { id: 'council', label: '評定' },
      { id: 'city', label: '城內' },
      { id: 'expedition', label: '戰鬥', tabs: [{ id: 'expedition', label: '出征' }, { id: 'dungeons', label: '關隘' }, { id: 'arena', label: '擂台' }, { id: 'battles', label: '戰報' }] },
      { id: 'mailbox', label: '郵箱' },
    ],
  },
  {
    title: '天下',
    items: [
      { id: 'world', label: '天下地圖' },
      { id: 'hall', label: '勢力', tabs: [{ id: 'hall', label: '官府' }, { id: 'war', label: '軍務' }, { id: 'intrigue', label: '謀略' }, { id: 'guild', label: '小隊' }, { id: 'guildwar', label: '勢力戰' }] },
      { id: 'bonds', label: '人物', tabs: [{ id: 'bonds', label: '名將錄' }, { id: 'story', label: '劇情任務' }, { id: 'history', label: '史書' }] },
      { id: 'leaderboard', label: '排行與成就', tabs: [{ id: 'leaderboard', label: '排行榜' }, { id: 'achievements', label: '成就' }] },
    ],
  },
  {
    title: '成長',
    items: [
      { id: 'skills', label: '修練', tabs: [{ id: 'skills', label: '兵法' }, { id: 'training', label: '訓練' }] },
      { id: 'mercenaries', label: '部將' },
      { id: 'forge', label: '鍛造' },
    ],
  },
  {
    title: '買賣',
    items: [
      { id: 'weaponsmith', label: '商店', tabs: [{ id: 'weaponsmith', label: '兵器' }, { id: 'armorsmith', label: '盔甲' }, { id: 'general', label: '雜貨' }, { id: 'alchemist', label: '藥鋪' }, { id: 'jade', label: '玉石商人' }] },
      { id: 'auction', label: '交易', tabs: [{ id: 'auction', label: '拍賣行' }, { id: 'market', label: '市集' }] },
    ],
  },
];
const pagesOf = (m: MenuItem): string[] => (m.tabs ? m.tabs.map((t) => t.id) : [m.id]);
const PAGES = GROUPS.flatMap((g) => g.items).flatMap((m) => m.tabs ?? [{ id: m.id, label: m.label }]);

/** 手機底部的快速列:最常去的四頁,其餘從「全部」打開完整選單。 */
const TABBAR = [
  { id: 'overview', label: '總覽' },
  { id: 'council', label: '評定' },
  { id: 'expedition', label: '戰鬥' },
  { id: 'city', label: '城內' },
];

function useHash(): string {
  const [h, setH] = useState(() => window.location.hash || '#/overview');
  useEffect(() => {
    const f = () => setH(window.location.hash || '#/overview');
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  return h;
}

interface GoalsLite {
  ambition: { canClaim: boolean } | null;
  council: { term: { canReport: boolean; status: string } | null; proposals: number; unseen: unknown | null };
  approaches?: { open: number; unseen: number };
}

/** 選單上的提醒:哪幾頁現在有事可以做(換頁或戰績有變化時重新問一次)。 */
function useBadges(page: string): Record<string, boolean> {
  const { char, setChar, toast } = useGame();
  const [b, setB] = useState<{ ambition: boolean; council: boolean; bonds: boolean }>({ ambition: false, council: false, bonds: false });
  useEffect(() => {
    let live = true;
    api<GoalsLite>('GET', '/api/goals')
      .then((g) => {
        if (!live) return;
        const t = g.council.term;
        setB({
          ambition: !g.ambition || g.ambition.canClaim,
          council: !!g.council.unseen || (t ? t.canReport && t.status === 'active' : g.council.proposals > 0),
          bonds: !!g.approaches && g.approaches.open + g.approaches.unseen > 0,
        });
      })
      .catch(() => {});
    // 簽到與成就是自動的:順手結算,有發東西就跳出來告訴玩家
    api<{ notices: string[]; character: CharacterView }>('POST', '/api/auto')
      .then((r) => {
        if (!live || r.notices.length === 0) return;
        setChar(r.character, true);
        for (const n of r.notices) toast('info', n);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [page, char.wins, char.level, char.fame]); // eslint-disable-line react-hooks/exhaustive-deps
  return b;
}

export function Layout() {
  const { char, logout } = useGame();
  const hash = useHash();
  const route = hash.replace(/^#\//, '').split('/');
  const page = route[0] ?? 'overview';
  /** 單場戰報算在「戰報」這一頁底下 */
  const at = page === 'battle' ? 'battles' : page;
  const tabs = GROUPS.flatMap((g) => g.items).find((m) => pagesOf(m).includes(at))?.tabs ?? null;
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [menuOpen, setMenuOpen] = useState(false);
  const badges = useBadges(page);
  const dot = (id: string) => !!badges[id];

  useEffect(() => {
    setMenuOpen(false);
    window.scrollTo({ top: 0 });
    const label = PAGES.find((m) => m.id === at)?.label ?? '總覽';
    document.title = `${label} · 三國志WEB`;
  }, [hash]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="shell">
      <Header />
      <Toasts />
      {char.travel && <TravelBanner />}
      <div className="main">
        <nav className={menuOpen ? 'leftmenu open' : 'leftmenu'} aria-label="主選單">
          {GROUPS.map((g) => {
            const isOn = (m: MenuItem) => pagesOf(m).includes(at);
            const has = (m: MenuItem) => pagesOf(m).some(dot);
            const active = g.items.some(isOn) || g.items.some((m) => m.id === 'bonds' && has(m));
            return (
              <details key={g.title} className="menu-group" open={open[g.title] ?? (active || g.title === '日常')} onToggle={(e) => {
                  const isOpen = (e.currentTarget as HTMLDetailsElement).open;
                  setOpen((o) => (o[g.title] === isOpen ? o : { ...o, [g.title]: isOpen }));
                }}>
                <summary>{g.title}{!(open[g.title] ?? (active || g.title === '日常')) && g.items.some(has) && <i className="dot" style={{ marginLeft: 6 }} />}</summary>
                {g.items.map((m) => (
                  <a key={m.id} className={isOn(m) ? 'menu-item on' : 'menu-item'} href={`#/${m.id}`} aria-current={isOn(m) ? 'page' : undefined}>
                    <span>{m.label}</span>
                    {m.id === 'mailbox' && char.mailCount > 0 && <span className="badge">{char.mailCount}</span>}
                    {has(m) && <i className="dot" title="有事可以做" />}
                  </a>
                ))}
              </details>
            );
          })}
        </nav>
        <main className="content" key={hash}>
          {tabs && (
            <div className="tabs page-tabs" role="tablist">
              {tabs.map((t) => (
                <a key={t.id} role="tab" aria-selected={t.id === at} className={t.id === at ? 'tab on' : 'tab'} href={`#/${t.id}`}>{t.label}{dot(t.id) && <i className="dot" />}</a>
              ))}
            </div>
          )}
          {page === 'overview' && <Overview />}
          {page === 'city' && <City />}
          {page === 'history' && <History />}
          {page === 'bonds' && <Bonds />}
          {page === 'story' && <Story />}
          {page === 'expedition' && <Expedition />}
          {page === 'world' && <WorldMap />}
          {page === 'ambition' && <Ambition />}
          {page === 'council' && <Council />}
          {page === 'hall' && <Hall />}
          {page === 'war' && <WarRoom />}
          {page === 'intrigue' && <Intrigue />}
          {page === 'arena' && <Arena />}
          {page === 'mercenaries' && <Mercenaries />}
          {page === 'dungeons' && <Dungeons />}
          {page === 'forge' && <Forge />}
          {page === 'training' && <Training />}
          {page === 'weaponsmith' && <Shop merchant="weaponsmith" />}
          {page === 'armorsmith' && <Shop merchant="armorsmith" />}
          {page === 'general' && <Shop merchant="general" />}
          {page === 'alchemist' && <Shop merchant="alchemist" />}
          {page === 'auction' && <Auction />}
          {page === 'market' && <Market />}
          {page === 'jade' && <JadeMerchant />}
          {page === 'guild' && <Guild />}
          {page === 'guildwar' && (route[1] ? <GuildWarReport id={route[1]} /> : <GuildWar />)}
          {page === 'skills' && <Skills />}
          {page === 'leaderboard' && <Leaderboard />}
          {page === 'achievements' && <Achievements />}
          {page === 'mailbox' && <Mailbox />}
          {page === 'battles' && <BattleList />}
          {page === 'battle' && route[1] && <BattleReport id={route[1]} />}
          {![...PAGES.map((m) => m.id), 'battle'].includes(page) && <Overview />}
        </main>
      </div>
      <footer className="foot">
        {char.name} · <button className="link" onClick={logout}>登出</button>
      </footer>
      <nav className="tabbar" aria-label="快速選單">
        {TABBAR.map((t) => (
          <a key={t.id} className={page === t.id ? 'on' : ''} href={`#/${t.id}`}>{t.label}{dot(t.id) && <i className="dot" />}</a>
        ))}
        <button className={menuOpen ? 'on' : ''} onClick={() => { setMenuOpen((v) => !v); window.scrollTo({ top: 0 }); }}>{menuOpen ? '收起' : '全部'}</button>
      </nav>
    </div>
  );
}

function Toasts() {
  const { toasts } = useGame();
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`}>
          <Icon kind={t.kind} size={t.kind === 'level' || t.kind === 'title' ? 22 : 16} />
          {t.text}
        </div>
      ))}
    </div>
  );
}

function TravelBanner() {
  const { char, fetchedAt, refresh } = useGame();
  useTick();
  const t = char.travel!;
  const remain = t.arrivesAt - (char.serverTime + (Date.now() - fetchedAt));
  useEffect(() => {
    if (remain > 0) return;
    void refresh().catch(() => {});
  }, [remain <= 0]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="travel-banner">
      旅途中:前往 {t.toName},還要 {formatDuration(Math.max(0, remain))}。
    </div>
  );
}

function Header() {
  const { char, fetchedAt } = useGame();
  useTick();
  const ap = char.points.action;
  const remain = ap.msToNext === null ? null : ap.msToNext - (Date.now() - fetchedAt);
  const pct = (a: number, b: number) => `${Math.max(0, Math.min(100, Math.round((a / Math.max(1, b)) * 100)))}%`;
  const d = char.date;
  return (
    <header className="header">
      <a className="logo small" href="#/overview" aria-label="回到總覽">三國志</a>
      <a className="who" href="#/overview" title="回到總覽">
        <span className="who-face"><Avatar index={char.avatar} gender={char.gender} size={46} /></span>
        <span className="who-text">
          <b>{char.name}</b>
          <span className="who-sub">
            <span key={char.level} className="pop">Lv.{char.level}</span> · {char.title ? `${char.title} · ` : ''}{char.rank}
            {char.faction && ` · ${char.faction.name}${char.faction.rank}`}
          </span>
        </span>
      </a>
      <div className="stats">
        <Res kind="fame" label="名望" value={char.fame} />
        <Res kind="gold" label="金幣" value={char.gold} />
        <Res kind="jade" label="玉石" value={char.jade} />
        <div className={char.hp / char.maxHp < 0.3 ? 'meter low' : 'meter'} title={`生命 ${char.hp} / ${char.maxHp}(每小時回復 ${char.hpPerHour})`}>
          <Icon kind="hp" />
          <div className="bar hp"><div style={{ width: pct(char.hp, char.maxHp) }} /></div>
          <span className="meter-num">{char.hp}/{char.maxHp}</span>
        </div>
        <div className={ap.current === 0 ? 'meter low' : 'meter'} title={`行動力 ${ap.current} / ${ap.max}${remain !== null ? `,下一點 ${formatDuration(remain)}` : ''}\n出征 1 點、關隘每關 3 點、內政與謀略與參戰依指令`}>
          <Icon kind="ap" />
          <div className="bar ap"><div style={{ width: pct(ap.current, ap.max) }} /></div>
          <span className="meter-num">{ap.current}/{ap.max}{remain !== null && <span className="meter-sub"> {formatDuration(remain)}</span>}</span>
        </div>
      </div>
      <div className="date">
        {d.year}年 {d.month}月 {d.day}日 {d.season} {char.travel ? `前往${char.travel.toName}` : char.city.name}
      </div>
      <div className="xpline" title={`經驗 ${char.exp} / ${char.expToNext}`}><div style={{ width: pct(char.exp, char.expToNext) }} /></div>
    </header>
  );
}

function Res({ kind, label, value }: { kind: 'fame' | 'gold' | 'jade'; label: string; value: number }) {
  return (
    <div className="res" title={label}>
      <Icon kind={kind} />
      <span className="res-label">{label}</span>
      <span key={value} className="res-num pop">{value.toLocaleString()}</span>
    </div>
  );
}
