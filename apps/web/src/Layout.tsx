import { useEffect, useState } from 'react';
import { formatDuration, useGame, useTick } from './game';
import { Overview } from './pages/Overview';
import { Expedition } from './pages/Expedition';
import { Training } from './pages/Training';
import { BattleList, BattleReport } from './pages/Battles';

const MENU = [
  { id: 'overview', label: '總覽', hash: '#/overview' },
  { id: 'expedition', label: '出征', hash: '#/expedition' },
  { id: 'training', label: '訓練道場', hash: '#/training' },
  { id: 'battles', label: '戰報', hash: '#/battles' },
];

/** 之後的階段才會開放,先顯示出來讓玩家知道遊戲的全貌。 */
const LOCKED = ['馬廄', '比武擂台', '酒館', '兵器鐵匠', '盔甲鐵匠', '南北雜貨', '玉石商人', '拍賣', '市集'];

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
      <div className="main">
        <nav className="leftmenu" aria-label="主選單">
          {MENU.map((m) => (
            <a key={m.id} className={page === m.id || (page === 'battle' && m.id === 'battles') ? 'citybutton on' : 'citybutton'} href={m.hash}>
              {m.label}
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
          {page === 'training' && <Training />}
          {page === 'battles' && <BattleList />}
          {page === 'battle' && route[1] && <BattleReport id={route[1]} />}
          {!['overview', 'expedition', 'training', 'battles', 'battle'].includes(page) && <Overview />}
        </main>
      </div>
      <footer className="foot">
        {char.name} · <button className="link" onClick={logout}>登出</button>
      </footer>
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
      </div>
      <div className="date">
        {d.year}年 {d.month}月 {d.day}日 {d.season} {char.city.name}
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
