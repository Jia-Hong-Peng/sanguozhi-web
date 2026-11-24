import { useCallback, useEffect, useState } from 'react';
import { MATERIALS, MATERIAL_NAMES, type MaterialKind } from '@sgz/core';
import { api, type CharacterView } from '../api';
import { Scene } from '../components/Art';
import { useAction, useGame } from '../game';

interface Listing {
  id: string;
  kind: MaterialKind;
  kindName: string;
  qty: number;
  price: number;
  unitPrice: number;
  sellerName: string;
  sellerNpc: boolean;
  mine: boolean;
}
interface Browse {
  total: number;
  pageSize: number;
  offset: number;
  listings: Listing[];
  maxListings: number;
  feePct: number;
  /** 每種材料的參考價:公道單價、最近成交的平均單價、目前最低的上架單價 */
  reference?: Record<MaterialKind, { fair: number; recent: number | null; recentCount: number; lowest: number | null }>;
}
interface Mine {
  listings: Listing[];
  maxListings: number;
}

/** 市集:玩家之間以固定價格買賣整批材料。 */
export function Market() {
  const { char, setChar } = useGame();
  const [kind, setKind] = useState('');
  const [sort, setSort] = useState('unit');
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<Browse | null>(null);
  const [mine, setMine] = useState<Mine | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [sellKind, setSellKind] = useState<MaterialKind>('iron');
  const [qty, setQty] = useState('10');
  const [price, setPrice] = useState('');
  const { run, busy, error } = useAction();

  const load = useCallback(async () => {
    try {
      const q = new URLSearchParams({ sort, offset: String(offset) });
      if (kind) q.set('kind', kind);
      const [b, m] = await Promise.all([api<Browse>('GET', `/api/market?${q.toString()}`), api<Mine>('GET', '/api/market/mine')]);
      setData(b);
      setMine(m);
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : '讀取失敗');
    }
  }, [kind, sort, offset]);

  useEffect(() => {
    void load();
  }, [load]);

  const after = async (r: { character: CharacterView } | undefined, msg: string) => {
    if (!r) return;
    setChar(r.character);
    setNote(msg);
    await load();
  };

  const owned = char.materials[sellKind];
  const qtyN = Number(qty);
  const priceN = Number(price);

  return (
    <div>
      <Scene kind="market" title="市集" />
      <section className="panel">
        <div className="row" style={{ marginTop: 0 }}>
          <span>持有金:<b>{char.gold.toLocaleString()}</b></span>
          {MATERIALS.map((m) => <span key={m} className="tag">{MATERIAL_NAMES[m]} {char.materials[m]}</span>)}
        </div>
        <p className="muted small">整批固定價格買賣。賣出所得扣 {Math.round((data?.feePct ?? 0.05) * 100)}% 手續費後寄到郵箱;買到的材料直接入帳。同一組買賣雙方 24 小時內最多成交 3 次。</p>
        {error && <div className="error">{error}</div>}
        {loadError && <div className="error">{loadError}</div>}
        {note && <div className="notice-travel">{note}</div>}

        {data?.reference && (
          <table className="table">
            <thead><tr><th>參考單價</th>{MATERIALS.map((m) => <th key={m}>{MATERIAL_NAMES[m]}</th>)}</tr></thead>
            <tbody>
              <tr><td>公道價(NPC 商人的基準)</td>{MATERIALS.map((m) => <td key={m}>{data.reference![m].fair}</td>)}</tr>
              <tr><td>最近成交的平均</td>{MATERIALS.map((m) => <td key={m}>{data.reference![m].recent ?? '還沒有成交'}</td>)}</tr>
              <tr><td>目前最低的上架</td>{MATERIALS.map((m) => <td key={m}>{data.reference![m].lowest ?? '沒有人在賣'}</td>)}</tr>
            </tbody>
          </table>
        )}

        <h3>上架材料</h3>
        <div className="row">
          <label className="inline">材料<select value={sellKind} onChange={(e) => setSellKind(e.target.value as MaterialKind)}>
            {MATERIALS.map((m) => <option key={m} value={m}>{MATERIAL_NAMES[m]}</option>)}
          </select></label>
          <label className="inline">數量<input className="num" value={qty} onChange={(e) => setQty(e.target.value)} /></label>
          <label className="inline">總價<input className="num" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="金幣" /></label>
          <button className="btn primary" disabled={busy || !(qtyN >= 1) || qtyN > owned || !(priceN >= 1)} onClick={() => void run(() => api<{ character: CharacterView }>('POST', '/api/market', { kind: sellKind, qty: qtyN, price: priceN })).then((r) => after(r, '上架成功。'))}>上架</button>
          <span className="muted small">持有 {owned}{qtyN >= 1 && priceN >= 1 ? ` · 單價 ${Math.round((priceN / qtyN) * 100) / 100}` : ''}{data?.reference ? `(公道價 ${data.reference[sellKind].fair})` : ''}</span>
        </div>

        <h3>我的上架({mine?.listings.length ?? 0} / {mine?.maxListings ?? 10})</h3>
        {mine && mine.listings.length === 0 && <div className="muted">沒有上架中的材料。</div>}
        <table className="table">
          <tbody>
            {mine?.listings.map((l) => (
              <tr key={l.id}>
                <td><b>{l.kindName}</b> ×{l.qty}</td>
                <td>{l.price.toLocaleString()} 金幣(單價 {l.unitPrice})</td>
                <td><button className="btn" disabled={busy} onClick={() => void run(() => api<{ character: CharacterView }>('POST', `/api/market/${l.id}/cancel`)).then((r) => after(r, '已下架,材料退回。'))}>下架</button></td>
              </tr>
            ))}
          </tbody>
        </table>

        <h3>市場</h3>
        <div className="row">
          <label className="inline">材料<select value={kind} onChange={(e) => { setKind(e.target.value); setOffset(0); }}>
            <option value="">全部</option>
            {MATERIALS.map((m) => <option key={m} value={m}>{MATERIAL_NAMES[m]}</option>)}
          </select></label>
          <label className="inline">排序<select value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="unit">單價低到高</option>
            <option value="price">總價低到高</option>
            <option value="newest">最新上架</option>
          </select></label>
          <button className="btn" onClick={() => void load()}>重新整理</button>
        </div>
        {data && data.listings.length === 0 && <div className="muted">目前沒有符合的上架。</div>}
        <table className="table">
          <thead><tr><th>材料</th><th>數量</th><th>總價</th><th>單價</th><th>賣家</th><th /></tr></thead>
          <tbody>
            {data?.listings.map((l) => (
              <tr key={l.id}>
                <td><b>{l.kindName}</b></td>
                <td>{l.qty}</td>
                <td>{l.price.toLocaleString()}</td>
                <td>{l.unitPrice}</td>
                <td>{l.sellerName}{l.sellerNpc && <span className="tag">NPC</span>}</td>
                <td>{l.mine ? <span className="muted small">我的</span> : <button className="btn primary" disabled={busy || l.price > char.gold} onClick={() => void run(() => api<{ character: CharacterView }>('POST', `/api/market/${l.id}/buy`)).then((r) => after(r, `已購買 ${l.kindName} ×${l.qty}。`))}>購買</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && data.total > data.pageSize && (
          <div className="row">
            <button className="btn" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - data.pageSize))}>上一頁</button>
            <span className="muted small">{offset + 1}–{Math.min(data.total, offset + data.pageSize)} / {data.total}</span>
            <button className="btn" disabled={offset + data.pageSize >= data.total} onClick={() => setOffset(offset + data.pageSize)}>下一頁</button>
          </div>
        )}
      </section>
    </div>
  );
}
