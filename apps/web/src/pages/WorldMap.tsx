import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, type CharacterView, type TravelLogEntry, type WorldView } from '../api';
import type { MapCity, MapView } from '../api5';
import { formatDuration, useAction, useGame, useTick } from '../game';

const R: Record<MapCity['size'], number> = { capital: 17, large: 14, medium: 11, small: 9 };
const SIZE_NAME: Record<MapCity['size'], string> = { capital: '都城', large: '大城', medium: '中城', small: '小城' };

/** 河流與山脈:示意用的原創線條,不對應精確地理。 */
const RIVERS = [
  { d: 'M 300 150 C 380 190, 440 200, 520 235 S 640 255, 760 300 S 880 330, 960 350', name: '黃河' },
  { d: 'M 110 600 C 200 590, 300 610, 380 625 S 520 640, 600 655 S 760 610, 900 590', name: '長江' },
  { d: 'M 520 380 C 560 440, 600 500, 640 560 S 700 610, 720 640', name: '淮水' },
];

/** 大地圖:城池、勢力、道路與戰線。點城池看詳情與前往。 */
export function WorldMap() {
  const { char, setChar } = useGame();
  const [map, setMap] = useState<MapView | null>(null);
  const [world, setWorld] = useState<WorldView | null>(null);
  const [loadedAt, setLoadedAt] = useState(0);
  const [sel, setSel] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const { run, busy, error } = useAction();
  const [hover, setHover] = useState<string | null>(null);
  useTick();

  const load = useCallback(async () => {
    try {
      const [m, w] = await Promise.all([api<MapView>('GET', '/api/map'), api<WorldView>('GET', '/api/world')]);
      setMap(m);
      setWorld(w);
      setLoadedAt(Date.now());
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : '讀取失敗');
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 30_000);
    return () => clearInterval(t);
  }, [load]);

  const arrivesAt = world?.traveling?.arrivesAt ?? null;
  const remain = world && arrivesAt ? arrivesAt - (world.serverTime + (Date.now() - loadedAt)) : null;
  useEffect(() => {
    if (remain === null || remain > 0) return;
    void (async () => {
      setChar(await api<CharacterView>('GET', '/api/character'));
      await load();
    })();
  }, [remain, load, setChar]);

  const byId = useMemo(() => new Map((map?.cities ?? []).map((c) => [c.id, c])), [map]);
  const fById = useMemo(() => new Map((map?.factions ?? []).map((f) => [f.id, f])), [map]);
  const travelInfo = useMemo(() => new Map((world?.cities ?? []).map((c) => [c.id, c])), [world]);

  const go = async (cityId: string) => {
    const r = await run(() => api<{ world: WorldView; character: CharacterView }>('POST', '/api/world/travel', { cityId }));
    if (r) {
      setWorld(r.world);
      setChar(r.character);
      setLoadedAt(Date.now());
      await load();
    }
  };
  const setHome = async () => {
    if (!world || !window.confirm(`在${byId.get(map?.here ?? '')?.name ?? '這裡'}定居?要花 ${world.home.changeCost.toLocaleString()} 金幣。`)) return;
    const r = await run(() => api<{ world: WorldView; character: CharacterView }>('POST', '/api/world/home', {}));
    if (r) {
      setWorld(r.world);
      setChar(r.character);
      setLoadedAt(Date.now());
    }
  };
  const scout = async (cityId: string) => {
    const r = await run(() => api('POST', '/api/intrigue/intel', { cityId }));
    if (r) {
      setChar(await api<CharacterView>('GET', '/api/character'));
      await load();
    }
  };

  if (loadError) return <div className="panel"><div className="error">{loadError}</div><button className="btn" onClick={() => void load()}>重試</button></div>;
  if (!map || !world) return <div className="panel muted loading">讀取中…</div>;

  const selected = sel ? byId.get(sel) ?? null : null;
  const here = byId.get(map.here);
  const edges: Array<[MapCity, MapCity]> = [];
  for (const c of map.cities) for (const n of c.neighbors) if (c.id < n) edges.push([c, byId.get(n)!]);
  const nowMs = map.serverTime + (Date.now() - loadedAt);
  const nowMs0 = nowMs;
  // 走過的路(最近 8 段,新的在前)與旅途中的位置
  const trail = world.log.filter((l) => l.kind === 'travel').slice(0, 8);
  const mover = (() => {
    const t = world.traveling;
    if (!t) return null;
    const a = byId.get(t.from);
    const b = byId.get(t.to);
    if (!a || !b) return null;
    const p = Math.max(0, Math.min(1, (nowMs - t.departAt) / Math.max(1, t.arrivesAt - t.departAt)));
    return { a, b, x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p };
  })();

  return (
    <div>
      <section className="panel">
        <h2 style={{ marginTop: 0 }}>天下地圖</h2>
        {world.traveling ? (
          <div className="notice-travel">
            <b>旅途中</b>:前往 {world.traveling.toName},還要 {formatDuration(Math.max(0, remain ?? 0))}。
          </div>
        ) : (
          <div className="small">
            你現在在 <b>{here?.name}</b>。{world.home.id === map.here ? '這裡就是你的家。' : <>你的家在 <b>{world.home.name}</b>。</>}
            點地圖上的城池看詳情與前往。紅色虛線是進行中的戰事,藍色虛線是你走過的路。
          </div>
        )}
        {!world.traveling && world.home.id !== map.here && (
          <div className="row" style={{ marginTop: 6 }}>
            <button className="btn primary" disabled={busy || nowMs0 < world.home.readyAt || char.gold < world.home.changeCost} title={nowMs0 < world.home.readyAt ? `還要 ${formatDuration(world.home.readyAt - nowMs0)} 才能再搬家` : ''} onClick={() => void setHome()}>
              搬家到{here?.name}({world.home.changeCost.toLocaleString()} 金幣)
            </button>
            {nowMs0 < world.home.readyAt && <span className="muted small">剛搬過家,還要 {formatDuration(world.home.readyAt - nowMs0)}</span>}
          </div>
        )}
        {!world.traveling && world.home.id !== map.here && travelInfo.get(world.home.id)?.hops != null && (
          <div className="row" style={{ marginTop: 6 }}>
            <button className="btn" disabled={busy || !travelInfo.get(world.home.id)?.canAfford} onClick={() => void go(world.home.id)}>
              回家({world.home.name} · {formatDuration(travelInfo.get(world.home.id)!.travelMs)} · {travelInfo.get(world.home.id)!.cost} 金幣)
            </button>
          </div>
        )}
        {error && <div className="error">{error}</div>}
        <div className="worldmap-wrap">
          <svg className="worldmap" viewBox="0 0 1000 760" role="img" aria-label="天下大地圖">
            <defs>
              <linearGradient id="wm-land" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#efe2b4" />
                <stop offset="1" stopColor="#d9c48e" />
              </linearGradient>
              <marker id="wm-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" fill="#b02a1d" />
              </marker>
            </defs>
            <rect x="0" y="0" width="1000" height="760" fill="url(#wm-land)" />
            {/* 北方山脈與海 */}
            <path d="M 0 0 H 1000 V 40 C 800 70, 600 20, 400 60 S 100 40, 0 70 Z" fill="#c9b27a" opacity="0.45" />
            <path d="M 1000 400 C 960 450, 980 560, 1000 700 V 760 H 880 C 920 640, 930 520, 1000 400 Z" fill="#9fc3d1" opacity="0.7" />
            {[[90, 190], [140, 150], [200, 200], [260, 170], [90, 330], [60, 420], [330, 120], [600, 70], [700, 90]].map(([x, y], i) => (
              <path key={i} d={`M ${x! - 16} ${y! + 10} L ${x} ${y! - 14} L ${x! + 16} ${y! + 10} Z`} fill="#b49a62" opacity="0.55" />
            ))}
            {RIVERS.map((r) => (
              <path key={r.name} d={r.d} fill="none" stroke="#8fb8c8" strokeWidth="7" strokeLinecap="round" opacity="0.8" />
            ))}
            <text x="640" y="262" className="map-river">黃河</text>
            <text x="700" y="640" className="map-river">長江</text>
            {/* 道路 */}
            {edges.map(([a, b]) => (
              <line key={`${a.id}-${b.id}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#8b6b3a" strokeWidth={a.factionId === b.factionId ? 2.4 : 1.6} strokeDasharray={a.factionId === b.factionId ? undefined : '5 4'} opacity="0.75" />
            ))}
            {/* 戰線 */}
            {map.wars.map((w) => {
              const a = byId.get(w.from);
              const b = byId.get(w.to);
              if (!a || !b) return null;
              const dx = b.x - a.x;
              const dy = b.y - a.y;
              const len = Math.hypot(dx, dy) || 1;
              const x2 = b.x - (dx / len) * (R[b.size] + 8);
              const y2 = b.y - (dy / len) * (R[b.size] + 8);
              return <line key={w.id} x1={a.x} y1={a.y} x2={x2} y2={y2} className="map-war" markerEnd="url(#wm-arrow)" />;
            })}
            {/* 我走過的路 */}
            {trail.map((t, i) => {
              const a = byId.get(t.from);
              const b = byId.get(t.to);
              if (!a || !b) return null;
              return <line key={t.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="map-trail" style={{ opacity: 0.35 + (0.6 * (trail.length - i)) / trail.length }} />;
            })}
            {/* 旅途中的我 */}
            {mover && (
              <g>
                <line x1={mover.a.x} y1={mover.a.y} x2={mover.b.x} y2={mover.b.y} className="map-route" />
                <circle cx={mover.x} cy={mover.y} r="9" className="map-me" />
                <text x={mover.x} y={mover.y - 14} textAnchor="middle" className="map-tip">{char.name}</text>
              </g>
            )}
            {/* 城池 */}
            {map.cities.map((c) => {
              const f = fById.get(c.factionId);
              const isHere = c.id === map.here;
              const isSel = c.id === sel;
              const r = R[c.size];
              return (
                <g
                  key={c.id}
                  className={`map-city${isSel ? ' sel' : ''}`}
                  tabIndex={0}
                  role="button"
                  aria-label={`${c.name}(${f?.name})`}
                  onClick={() => setSel(c.id)}
                  onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && setSel(c.id)}
                  onMouseEnter={() => setHover(c.id)}
                  onMouseLeave={() => setHover(null)}
                >
                  {isHere && <circle cx={c.x} cy={c.y} r={r + 10} className="map-here" />}
                  {c.id === world.home.id && (
                    <g transform={`translate(${c.x + r - 2} ${c.y - r - 16})`}>
                      <path d="M 0 8 L 9 0 L 18 8 L 15 8 L 15 17 L 3 17 L 3 8 Z" className="map-home" />
                      <title>我的家</title>
                    </g>
                  )}
                  {c.size === 'capital' ? (
                    <rect x={c.x - r} y={c.y - r} width={r * 2} height={r * 2} fill={f?.color ?? '#888'} stroke="#2b1b0a" strokeWidth={isSel ? 4 : 2.4} rx="3" />
                  ) : (
                    <circle cx={c.x} cy={c.y} r={r} fill={f?.color ?? '#888'} stroke="#2b1b0a" strokeWidth={isSel ? 4 : 2.4} />
                  )}
                  {c.size === 'capital' && <path d={`M ${c.x - 7} ${c.y + 4} L ${c.x} ${c.y - 8} L ${c.x + 7} ${c.y + 4} Z`} fill="#fff6d6" />}
                  <text x={c.x} y={c.y + r + 15} textAnchor="middle" className="map-label">{c.name}</text>
                  {hover === c.id && <text x={c.x} y={c.y - r - 7} textAnchor="middle" className="map-tip">{f?.name}</text>}
                </g>
              );
            })}
          </svg>
          <div className="map-legend">
            {map.factions.map((f) => (
              <span key={f.id} className="legend-item"><i style={{ background: f.color }} />{f.name}({f.cities})</span>
            ))}
            <span className="legend-item muted">■ 都城 ● 其他 · 虛線 = 跨勢力邊界</span>
          </div>
        </div>
      </section>

      {selected && (
        <section className="panel">
          <CityDetail
            city={selected}
            faction={fById.get(selected.factionId)}
            travel={travelInfo.get(selected.id)}
            isHere={selected.id === map.here}
            traveling={!!world.traveling}
            busy={busy}
            gold={char.gold}
            onGo={() => void go(selected.id)}
            onScout={() => void scout(selected.id)}
            isHome={selected.id === world.home.id}
            homeCost={world.home.changeCost}
            homeReadyAt={world.home.readyAt}
            onSetHome={() => void setHome()}
            wars={map.wars.filter((w) => w.from === selected.id || w.to === selected.id)}
            nowMs={nowMs}
            byId={byId}
          />
        </section>
      )}

      <section className="panel">
        <h2 style={{ marginTop: 0 }}>我的足跡</h2>
        <div className="small muted">
          出生於 {world.born.name}({when(world.born.at)})· 家在 <b>{world.home.name}</b>
          {world.home.id === map.here ? '(你就在家裡)' : ''}。在自己家靜養,效果 +{world.home.restBonusPct}%。
        </div>
        <ul className="small trail-list">
          {world.log.map((l) => <LogLine key={l.id} l={l} nowMs={nowMs} />)}
          {world.log.length === 0 && <li className="muted">還沒有出過遠門。在地圖上點一座城再按「前往」。</li>}
        </ul>
      </section>

      <section className="panel">
        <h2 style={{ marginTop: 0 }}>天下動態</h2>
        <div className="small muted">其他武將最近的行蹤。</div>
        <ul className="small trail-list">
          {world.traffic.map((l) => <LogLine key={l.id} l={l} nowMs={nowMs} who={l.who} />)}
          {world.traffic.length === 0 && <li className="muted">最近沒有人出遠門。</li>}
        </ul>
      </section>
    </div>
  );
}

const bar = (v: number) => (
  <span className="statbar" title={`${Math.round(v)}`}>
    <i style={{ width: `${Math.max(0, Math.min(100, v))}%` }} />
  </span>
);

function CityDetail({
  city, faction, travel, isHere, traveling, busy, gold, onGo, onScout, wars, nowMs, byId, isHome, homeCost, homeReadyAt, onSetHome,
}: {
  city: MapCity;
  faction: { name: string; lord: string; color: string } | undefined;
  travel: WorldView['cities'][number] | undefined;
  isHere: boolean;
  traveling: boolean;
  busy: boolean;
  gold: number;
  onGo: () => void;
  onScout: () => void;
  wars: MapView['wars'];
  nowMs: number;
  byId: Map<string, MapCity>;
  isHome: boolean;
  homeCost: number;
  homeReadyAt: number;
  onSetHome: () => void;
}) {
  const approx = city.exact ? '' : '約 ';
  return (
    <div>
      <h3 style={{ marginTop: 0 }}>
        <span className="legend-dot" style={{ background: faction?.color }} />
        {city.name} <span className="tag">{SIZE_NAME[city.size]}</span> {isHere && <span className="tag">所在地</span>}{isHome && <span className="tag boss">我的家</span>}
      </h3>
      <div className="muted small">{city.description}</div>
      <div className="small">屬於 <b>{faction?.name}</b>(君主 {faction?.lord}){!city.exact && <span className="muted"> · 只知道大概,偵察後看得到準確數字</span>}</div>
      <div className="statgrid">
        <div>兵力 <b>{approx}{city.troops.toLocaleString()}</b> / {city.troopCap.toLocaleString()}</div>
        <div>金 <b>{approx}{city.gold.toLocaleString()}</b></div>
        <div>糧 <b>{approx}{city.food.toLocaleString()}</b></div>
        <div>農業 {bar(city.agri)} {approx}{city.agri}</div>
        <div>商業 {bar(city.commerce)} {approx}{city.commerce}</div>
        <div>技術 {bar(city.tech)} {approx}{city.tech}</div>
        <div>訓練 {bar(city.training)} {approx}{city.training}</div>
        <div>城防 {bar(city.defense)} {approx}{city.defense}</div>
        <div>民忠 {bar(city.loyalty)} {approx}{city.loyalty}</div>
      </div>
      {wars.map((w) => (
        <div key={w.id} className="notice-travel">
          戰事:{byId.get(w.from)?.name} → {byId.get(w.to)?.name},還有 {formatDuration(Math.max(0, w.resolvesAt - nowMs))} 開戰。到「軍務」可以參戰。
        </div>
      ))}
      <div className="row">
        {!isHere && travel && travel.hops !== null && (
          <>
            <span className="small">{travel.hops} 站 · {formatDuration(travel.travelMs)} · <span className={travel.canAfford ? '' : 'bad'}>{travel.cost} 金幣</span></span>
            <button className="btn primary" disabled={busy || traveling || !travel.canAfford} onClick={onGo}>前往</button>
          </>
        )}
        {isHere && !isHome && (
          <button className="btn" disabled={busy || traveling || nowMs < homeReadyAt} title={nowMs < homeReadyAt ? `還要 ${formatDuration(homeReadyAt - nowMs)} 才能再搬家` : ''} onClick={onSetHome}>
            在此定居({homeCost.toLocaleString()} 金幣)
          </button>
        )}
        {!city.exact && <button className="btn" disabled={busy || traveling} onClick={onScout}>偵察(1 行動力)</button>}
        {travel && <span className="muted small">出征區域:{travel.regions.map((x) => `${x.name} Lv.${x.unlockLevel}+`).join('、')}</span>}
      </div>
      <div className="muted small">目前持有 {gold.toLocaleString()} 金幣。</div>
    </div>
  );
}

const when = (t: number) => new Date(t).toLocaleString('zh-TW', { hour12: false });

function LogLine({ l, nowMs, who }: { l: TravelLogEntry; nowMs: number; who?: string }) {
  if (l.kind === 'home') {
    return <li>{when(l.departAt)} · {who ? <b>{who}</b> : '你'}在 <b>{l.toName}</b> 定居{l.cost > 0 && <span className="muted">(花了 {l.cost.toLocaleString()} 金幣)</span>}</li>;
  }
  return (
    <li>
      {when(l.departAt)} · {who ? <b>{who}</b> : '你'}從 <b>{l.fromName}</b> 前往 <b>{l.toName}</b>
      {l.arrived ? <span className="good"> · 已抵達</span> : <span className="mid"> · 趕路中,還要 {formatDuration(Math.max(0, l.arriveAt - nowMs))}</span>}
      {!who && l.cost > 0 && <span className="muted"> · {l.cost.toLocaleString()} 金幣</span>}
    </li>
  );
}
