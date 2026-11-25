import { useCallback, useEffect, useState } from 'react';
import { api, type CharacterView, type ShopView } from '../api';
import { Scene, type SceneKind } from '../components/Art';
import { ItemCard } from '../components/ItemCard';
import { formatDuration, useAction, useGame, useTick } from '../game';

const SCENES: Record<string, SceneKind> = {
  weaponsmith: 'smith',
  armorsmith: 'smith',
  general: 'market',
  alchemist: 'apothecary',
};

export function Shop({ merchant }: { merchant: 'weaponsmith' | 'armorsmith' | 'general' | 'alchemist' }) {
  const { char, setChar } = useGame();
  const [shop, setShopRaw] = useState<ShopView | null>(null);
  const [loadedAt, setLoadedAt] = useState(0);
  const setShop = (s: ShopView | null) => {
    setShopRaw(s);
    setLoadedAt(Date.now());
  };
  const [loadError, setLoadError] = useState<string | null>(null);
  const { run, busy, error } = useAction();
  useTick();

  const load = useCallback(async () => {
    try {
      setShop(await api<ShopView>('GET', `/api/shops/${merchant}`));
      setLoadError(null);
    } catch (e) {
      setShop(null);
      setLoadError(e instanceof Error ? e.message : '讀取失敗');
    }
  }, [merchant]);

  useEffect(() => {
    setShop(null);
    void load();
  }, [load, char.city.id, char.level]);

  const buy = async (body: Record<string, unknown>) => {
    const r = await run(() => api<{ shop: ShopView; character: CharacterView }>('POST', `/api/shops/${merchant}/buy`, body));
    if (r) {
      setShop(r.shop);
      setChar(r.character);
    }
  };

  if (loadError) {
    return (
      <div>
        <Scene kind={SCENES[merchant]!} title="商店" />
        <div className="panel"><div className="error">{loadError}</div><button className="btn" onClick={() => void load()}>重試</button></div>
      </div>
    );
  }
  if (!shop) return <div className="panel muted loading">讀取中…</div>;

  return (
    <div>
      <Scene kind={SCENES[merchant]!} title={`${shop.city.name} · ${shop.name}`} />
      <section className="panel">
        <div className="row" style={{ marginTop: 0 }}>
          <span>持有金:<b>{char.gold.toLocaleString()}</b></span>
          {shop.refreshAt && <RefreshTimer at={shop.refreshAt} serverTime={shop.serverTime} loadedAt={loadedAt} />}
        </div>
        {error && <div className="error">{error}</div>}

        {merchant === 'alchemist' ? (
          <table className="table">
            <thead><tr><th>道具</th><th>效果</th><th>價格</th><th>持有</th><th /></tr></thead>
            <tbody>
              {shop.consumables.map((c) => (
                <tr key={c.kind}>
                  <td><b>{c.name}</b><div className="muted small">{c.description}</div></td>
                  <td className="small">{c.kind.startsWith('heal') ? '回復生命' : '限時屬性加成'}</td>
                  <td className={c.price > char.gold ? 'bad' : ''}>{c.price} 金幣</td>
                  <td>{c.owned}</td>
                  <td className="row" style={{ marginTop: 0 }}>
                    <button className="btn primary" disabled={busy || c.price > char.gold} onClick={() => void buy({ kind: c.kind, count: 1 })}>買 1 個</button>
                    <button className="btn" disabled={busy || c.price * 5 > char.gold} onClick={() => void buy({ kind: c.kind, count: 5 })}>買 5 個</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : shop.items.length === 0 ? (
          <div className="muted">貨都賣光了,等下一批進貨。</div>
        ) : (
          <div className="stock">
            {shop.items.map(({ item, price, levelOk }) => (
              <div key={item.id} className="stock-row">
                <ItemCard item={item} worn={char.equipped[item.slot]} level={char.level} />
                <div className="stock-buy">
                  <div className={price > char.gold ? 'bad' : ''}><b>{price.toLocaleString()}</b> 金幣</div>
                  {!levelOk && <div className="bad small">需要等級 {item.levelReq}</div>}
                  <button className="btn primary" disabled={busy || price > char.gold} onClick={() => void buy({ itemId: item.id })}>購買</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function RefreshTimer({ at, serverTime, loadedAt }: { at: number; serverTime: number; loadedAt: number }) {
  useTick();
  const remain = at - (serverTime + (Date.now() - loadedAt));
  return <span className="muted">下次進貨:{remain > 0 ? formatDuration(remain) : '即將刷新(重新整理)'}</span>;
}
