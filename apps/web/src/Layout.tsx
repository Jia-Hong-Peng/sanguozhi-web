import { useEffect, useState } from 'react';
import { formatDuration, useGame, useTick } from './game';
import { Arena } from './pages/Arena';
import { Dungeons } from './pages/Dungeons';
import { Forge } from './pages/Forge';
import { Mercenaries } from './pages/Mercenaries';
import { BattleList, BattleReport } from './pages/Battles';
import { Expedition } from './pages/Expedition';
import { Overview } from './pages/Overview';
import { Shop } from './pages/Shop';
import { Stable } from './pages/Stable';
import { Tavern } from './pages/Tavern';
import { Training } from './pages/Training';
import { Auction } from './pages/Auction';
import { Achievements, Guild, JadeMerchant, Leaderboard, Mailbox } from './pages/Social';

const MENU = [
  { id: 'overview', label: '總覽' },
  { id: 'expedition', label: '出征' },
  { id: 'stable', label: '馬廄' },
  { id: 'arena', label: '比武擂台' },
  { id: 'tavern', label: '酒館' },
  { id: 'mercenaries', label: '部將' },
  { id: 'dungeons', label: '關隘' },
  { id: 'training', label: '訓練道場' },
  { id: 'weaponsmith', label: '兵器鐵匠' },
  { id: 'armorsmith', label: '盔甲鐵匠' },
  { id: 'forge', label: '鍛造爐' },
  { id: 'general', label: '南北雜貨' },
  { id: 'alchemist', label: '藥鋪' },
  { id: 'auction', label: '拍賣行' },
  { id: 'jade', label: '玉石商人' },
  { id: 'guild', label: '公會' },
  { id: 'leaderboard', label: '排行榜' },
  { id: 'achievements', label: '成就' },
  { id: 'mailbox', label: '郵箱' },
  { id: 'battles', label: '戰報' },
];

/** 之後的階段才會開放,先顯示出來讓玩家知道遊戲的全貌。 */
const LOCKED = ['市集'];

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

  return (
    <div className="shell">
      <Header />
      {char.travel && <TravelBanner />}
      <div className="main">
        <nav className="leftmenu" aria-label="主選單">
          {MENU.map((m) => (
            <a key={m.id} className={page === m.id || (page === 'battle' && m.id === 'battles') ? 'citybutton on' : 'citybutton'} href={`#/${m.id}`}>
              {m.label}{m.id === 'mailbox' && char.mailCount > 0 ? ` (${char.mailCount})` : ''}
            </a>
          ))}
          <div className="menu-sep">之後開放</div>
          {LOCKED.map((l) => (
            <span key={l} className="citybutton off" aria-disabled title="之後的版本才會開放">{l}</span>
          ))}
        </nav>
        <main className="content">
          {page === 'overview' && <Overview />}
          {page === 'expedition' && <Expedition />}
          {page === 'stable' && <Stable />}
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
          {page === 'jade' && <JadeMerchant />}
          {page === 'guild' && <Guild />}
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
