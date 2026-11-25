import { useCallback, useEffect, useState } from 'react';
import { api, type CharacterView, type WorldView } from '../api';
import { Scene } from '../components/Art';
import { formatDuration, useAction, useGame, useTick } from '../game';

/** 馬廄:在城池之間移動。 */
export function Stable() {
  const { char, setChar } = useGame();
  const [world, setWorld] = useState<WorldView | null>(null);
  const [loadedAt, setLoadedAt] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const { run, busy, error } = useAction();
  useTick();

  const load = useCallback(async () => {
    try {
      setWorld(await api<WorldView>('GET', '/api/world'));
      setLoadedAt(Date.now());
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : '讀取失敗');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // 旅行抵達後重新讀取
  const arrivesAt = world?.traveling?.arrivesAt ?? null;
  const remain = world && arrivesAt ? arrivesAt - (world.serverTime + (Date.now() - loadedAt)) : null;
  useEffect(() => {
    if (remain === null || remain > 0) return;
    void (async () => {
      setChar(await api<CharacterView>('GET', '/api/character'));
      await load();
    })();
  }, [remain, load, setChar]);

  const go = async (cityId: string) => {
    const r = await run(() => api<{ world: WorldView; character: CharacterView }>('POST', '/api/world/travel', { cityId }));
    if (r) {
      setWorld(r.world);
      setLoadedAt(Date.now());
      setChar(r.character);
    }
  };

  if (loadError) return <div className="panel"><div className="error">{loadError}</div><button className="btn" onClick={() => void load()}>重試</button></div>;
  if (!world) return <div className="panel muted loading">讀取中…</div>;

  return (
    <div>
      <Scene kind="stable" title="馬廄" />
      <section className="panel">
        {world.traveling ? (
          <div className="notice-travel">
            <b>旅途中</b>:前往 {world.traveling.toName},還要 {formatDuration(Math.max(0, remain ?? 0))}。
            <div className="muted small">旅途中不能出征、逛商店、接任務或挑戰擂台,但可以整理背包與訓練。</div>
          </div>
        ) : (
          <p>你現在在 <b>{world.current.name}</b>。選一座城池前往;沿途要花時間與金幣,距離越遠越貴。</p>
        )}
        {error && <div className="error">{error}</div>}
        <div className="cities">
          {world.cities.map((c) => (
            <div key={c.id} className={c.current ? 'city here' : 'city'}>
              <div className="city-name">{c.name}{c.current && <span className="tag">所在地</span>}</div>
              <div className="muted small">{c.description}</div>
              <div className="small">
                出征區域:{c.regions.map((x) => `${x.name}(Lv.${x.unlockLevel}+)`).join('、')}
              </div>
              {!c.current && c.hops !== null && (
                <div className="small">
                  {c.hops} 站 · {formatDuration(c.travelMs)} · <span className={c.canAfford ? '' : 'bad'}>{c.cost} 金幣</span>
                </div>
              )}
              {!c.current && (
                <button className="btn primary" disabled={busy || !!world.traveling || !c.canAfford || c.hops === null} onClick={() => void go(c.id)}>
                  前往
                </button>
              )}
            </div>
          ))}
        </div>
        <p className="muted small">每座城池有自己的出征區域,商店的貨也不同:越往後的城池,鐵匠賣的貨越好。目前持有 {char.gold.toLocaleString()} 金幣。</p>
      </section>
    </div>
  );
}
