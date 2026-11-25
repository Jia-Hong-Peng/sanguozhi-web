import { useEffect, useState } from 'react';
import { api } from './api';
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
import { Tavern } from './pages/Tavern';
import { Training } from './pages/Training';
import { Council } from './pages/Council';
import { Ambition } from './pages/Ambition';
import { Auction } from './pages/Auction';
import { Market } from './pages/Market';
import { Achievements, Guild, JadeMerchant, Leaderboard, Mailbox } from './pages/Social';

const GROUPS: Array<{ title: string; items: Array<{ id: string; label: string }> }> = [
  { title: '日常', items: [{ id: 'overview', label: '總覽' }, { id: 'ambition', label: '志向' }, { id: 'council', label: '評定' }, { id: 'city', label: '城內' }, { id: 'expedition', label: '出征' }, { id: 'battles', label: '戰報' }, { id: 'mailbox', label: '郵箱' }] },
  { title: '天下', items: [{ id: 'world', label: '天下地圖' }, { id: 'hall', label: '官府' }, { id: 'war', label: '軍務' }, { id: 'intrigue', label: '謀略' }, { id: 'history', label: '史書' }, { id: 'bonds', label: '名將錄' }, { id: 'story', label: '劇情任務' }] },
  { title: '戰鬥', items: [{ id: 'dungeons', label: '關隘' }, { id: 'arena', label: '比武擂台' }, { id: 'guildwar', label: '勢力戰' }] },
  { title: '成長', items: [{ id: 'skills', label: '兵法' }, { id: 'training', label: '訓練道場' }, { id: 'tavern', label: '酒館' }, { id: 'mercenaries', label: '部將' }] },
  { title: '工坊與商店', items: [{ id: 'weaponsmith', label: '兵器鐵匠' }, { id: 'armorsmith', label: '盔甲鐵匠' }, { id: 'forge', label: '鍛造爐' }, { id: 'general', label: '南北雜貨' }, { id: 'alchemist', label: '藥鋪' }] },
  { title: '交易', items: [{ id: 'auction', label: '拍賣行' }, { id: 'market', label: '市集' }, { id: 'jade', label: '玉石商人' }] },
  { title: '社群', items: [{ id: 'guild', label: '小隊' }, { id: 'leaderboard', label: '排行榜' }, { id: 'achievements', label: '成就' }] },
];
const MENU = GROUPS.flatMap((g) => g.items);

/** 手機底部的快速列:最常去的四頁,其餘從「全部」打開完整選單。 */
const TABBAR = [
  { id: 'overview', label: '總覽' },
  { id: 'council', label: '評定' },
  { id: 'expedition', label: '出征' },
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
  const { char } = useGame();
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
    return () => {
      live = false;
    };
  }, [page, char.wins, char.level, char.fame]);
  return { ...b, overview: char.dailyAvailable };
}

export function Layout() {
  const { char, logout } = useGame();
  const hash = useHash();
  const route = hash.replace(/^#\//, '').split('/');
  const page = route[0] ?? 'overview';
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [menuOpen, setMenuOpen] = useState(false);
  const badges = useBadges(page);
  const dot = (id: string) => !!badges[id];

  useEffect(() => {
    setMenuOpen(false);
    window.scrollTo({ top: 0 });
    const label = page === 'battle' ? '戰報' : MENU.find((m) => m.id === page)?.label ?? '總覽';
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
            const isOn = (id: string) => page === id || (page === 'battle' && id === 'battles');
            const active = g.items.some((m) => isOn(m.id)) || g.items.some((m) => m.id === 'bonds' && dot(m.id));
            return (
              <details key={g.title} className="menu-group" open={open[g.title] ?? (active || g.title === '日常')} onToggle={(e) => {
                  const isOpen = (e.currentTarget as HTMLDetailsElement).open;
                  setOpen((o) => (o[g.title] === isOpen ? o : { ...o, [g.title]: isOpen }));
                }}>
                <summary>{g.title}{!(open[g.title] ?? (active || g.title === '日常')) && g.items.some((m) => dot(m.id)) && <i className="dot" style={{ marginLeft: 6 }} />}</summary>
                {g.items.map((m) => (
                  <a key={m.id} className={isOn(m.id) ? 'menu-item on' : 'menu-item'} href={`#/${m.id}`} aria-current={isOn(m.id) ? 'page' : undefined}>
                    <span>{m.label}</span>
                    {m.id === 'mailbox' && char.mailCount > 0 && <span className="badge">{char.mailCount}</span>}
                    {dot(m.id) && <i className="dot" title="有事可以做" />}
                  </a>
                ))}
              </details>
            );
          })}
        </nav>
        <main className="content" key={hash}>
          {page === 'overview' && <Overview />}
          {page === 'city' && <City />}
          {page === 'history' && <History />}
          {page === 'bonds' && <Bonds />}
          {page === 'story' && <Story />}
          {page === 'expedition' && <Expedition />}
          {(page === 'world' || page === 'stable') && <WorldMap />}
          {page === 'ambition' && <Ambition />}
          {page === 'council' && <Council />}
          {page === 'hall' && <Hall />}
          {page === 'war' && <WarRoom />}
          {page === 'intrigue' && <Intrigue />}
          {page === 'arena' && <Arena />}
          {page === 'tavern' && <Tavern />}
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
          {![...MENU.map((m) => m.id), 'battle', 'stable'].includes(page) && <Overview />}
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
