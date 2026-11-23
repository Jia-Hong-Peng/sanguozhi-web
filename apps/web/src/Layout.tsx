import { useEffect, useState } from 'react';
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
import { GuildWar, GuildWarReport } from './pages/GuildWar';
import { Tavern } from './pages/Tavern';
import { Training } from './pages/Training';
import { Auction } from './pages/Auction';
import { Market } from './pages/Market';
import { Achievements, Guild, JadeMerchant, Leaderboard, Mailbox } from './pages/Social';

const GROUPS: Array<{ title: string; items: Array<{ id: string; label: string }> }> = [
  { title: '日常', items: [{ id: 'overview', label: '總覽' }, { id: 'city', label: '城內' }, { id: 'expedition', label: '出征' }, { id: 'battles', label: '戰報' }, { id: 'mailbox', label: '郵箱' }] },
  { title: '天下', items: [{ id: 'world', label: '天下地圖' }, { id: 'hall', label: '官府' }, { id: 'war', label: '軍務' }, { id: 'intrigue', label: '謀略' }, { id: 'history', label: '史書' }, { id: 'story', label: '劇情任務' }] },
  { title: '戰鬥', items: [{ id: 'dungeons', label: '關隘' }, { id: 'arena', label: '比武擂台' }, { id: 'guildwar', label: '公會戰' }] },
  { title: '成長', items: [{ id: 'skills', label: '兵法' }, { id: 'training', label: '訓練道場' }, { id: 'tavern', label: '酒館' }, { id: 'mercenaries', label: '部將' }] },
  { title: '工坊與商店', items: [{ id: 'weaponsmith', label: '兵器鐵匠' }, { id: 'armorsmith', label: '盔甲鐵匠' }, { id: 'forge', label: '鍛造爐' }, { id: 'general', label: '南北雜貨' }, { id: 'alchemist', label: '藥鋪' }] },
  { title: '交易', items: [{ id: 'auction', label: '拍賣行' }, { id: 'market', label: '市集' }, { id: 'jade', label: '玉石商人' }] },
  { title: '社群', items: [{ id: 'guild', label: '公會' }, { id: 'leaderboard', label: '排行榜' }, { id: 'achievements', label: '成就' }] },
];
const MENU = GROUPS.flatMap((g) => g.items);

function useHash(): string {
  const [h, setH] = useState(() => window.location.hash || '#/overview');
  useEffect(() => {
    const f = () => setH(window.location.hash || '#/overview');
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  return h;
}

export function Layout() {
  const { char, logout } = useGame();
  const hash = useHash();
  const route = hash.replace(/^#\//, '').split('/');
  const page = route[0] ?? 'overview';
  const [open, setOpen] = useState<Record<string, boolean>>({});

  return (
    <div className="shell">
      <Header />
      {char.travel && <TravelBanner />}
      <div className="main">
        <nav className="leftmenu" aria-label="主選單">
          {GROUPS.map((g) => {
            const isOn = (id: string) => page === id || (page === 'battle' && id === 'battles');
            const active = g.items.some((m) => isOn(m.id));
            return (
              <details key={g.title} className="menu-group" open={open[g.title] ?? (active || g.title === '日常')} onToggle={(e) => {
                  const isOpen = (e.currentTarget as HTMLDetailsElement).open;
                  setOpen((o) => (o[g.title] === isOpen ? o : { ...o, [g.title]: isOpen }));
                }}>
                <summary>{g.title}</summary>
                {g.items.map((m) => (
                  <a key={m.id} className={isOn(m.id) ? 'menu-item on' : 'menu-item'} href={`#/${m.id}`}>
                    {m.label}{m.id === 'mailbox' && char.mailCount > 0 && <span className="badge">{char.mailCount}</span>}
                  </a>
                ))}
              </details>
            );
          })}
        </nav>
        <main className="content">
          {page === 'overview' && <Overview />}
          {page === 'city' && <City />}
          {page === 'history' && <History />}
          {page === 'story' && <Story />}
          {page === 'expedition' && <Expedition />}
          {(page === 'world' || page === 'stable') && <WorldMap />}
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
          {![...MENU.map((m) => m.id), 'battle'].includes(page) && <Overview />}
        </main>
      </div>
      <footer className="foot">
        {char.name} · <button className="link" onClick={logout}>登出</button>
      </footer>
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
  const ap = char.points.expedition;
  const remain = ap.msToNext === null ? null : ap.msToNext - (Date.now() - fetchedAt);
  const hpPct = Math.round((char.hp / char.maxHp) * 100);
  const d = char.date;
  return (
    <header className="header">
      <div className="logo small">三國志</div>
      <div className="stats">
        <Stat label="官職" value={char.rank} />
        <Stat label="等級" value={char.level} />
        <Stat label="名聲" value={char.fame.toLocaleString()} />
        <Stat label="持有金" value={char.gold.toLocaleString()} />
        <Stat label="玉石" value={char.jade} />
        {char.faction && <Stat label="仕官" value={`${char.faction.name} ${char.faction.rank}`} />}
        <div className="stat wide">
          <span className="stat-label">生命</span>
          <div className="bar hp" title={`${char.hp} / ${char.maxHp}`}>
            <div style={{ width: `${hpPct}%` }} />
          </div>
          <span className="stat-value">{char.hp}/{char.maxHp}</span>
        </div>
        <div className="stat wide">
          <span className="stat-label">出征點數</span>
          <span className="stat-value">{ap.current} / {ap.max}</span>
          {remain !== null && <span className="muted small">(下一點 {formatDuration(remain)})</span>}
        </div>
        <div className="stat wide">
          <span className="stat-label">政務點數</span>
          <span className="stat-value">{char.gov.current} / {char.gov.max}</span>
        </div>
        {char.level >= 10 && (
          <div className="stat wide">
            <span className="stat-label">關隘點數</span>
            <span className="stat-value">{char.points.dungeon.current} / {char.points.dungeon.max}</span>
          </div>
        )}
      </div>
      <div className="date">
        {d.year}年 {d.month}月 {d.day}日 {d.season} {char.travel ? `前往${char.travel.toName}` : char.city.name}
      </div>
    </header>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
    </div>
  );
}
