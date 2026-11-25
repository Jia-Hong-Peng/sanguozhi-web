import { useCallback, useEffect, useState } from 'react';
import { RARITIES, RARITY_NAMES, SLOTS, SLOT_NAMES } from '@sgz/core';
import { api, type CharacterView, type InventoryView } from '../api';
import type { AuctionList, AuctionView, MyAuctions } from '../api4';
import { Scene } from '../components/Art';
import { ItemCard } from '../components/ItemCard';
import { formatDuration, useAction, useGame, useTick } from '../game';

type Tab = 'browse' | 'mine' | 'create';

/** 拍賣行:和同一台伺服器上的其他玩家交易。成交後金幣與物品都送進郵箱。 */
export function Auction() {
  const { char, setChar } = useGame();
  const [tab, setTab] = useState<Tab>('browse');
  const [note, setNote] = useState<string | null>(null);
  const { run, busy, error } = useAction();

  const refreshChar = async () => setChar(await api<CharacterView>('GET', '/api/character'));

  return (
    <div>
      <Scene kind="market" title="拍賣行" />
      <section className="panel">
        <div className="row" style={{ marginTop: 0 }}>
          <span>持有金:<b>{char.gold.toLocaleString()}</b></span>
          <span className="muted small">成交手續費 5%,上架費 2%(不退)。出價的金幣會先託管,被超越時全額退還。</span>
        </div>
        <div className="tabs">
          {([['browse', '瀏覽'], ['mine', '我的拍賣'], ['create', '上架']] as Array<[Tab, string]>).map(([k, l]) => (
            <button key={k} className={tab === k ? 'tab on' : 'tab'} onClick={() => { setTab(k); setNote(null); }}>{l}</button>
          ))}
        </div>
        {error && <div className="error">{error}</div>}
        {note && <div className="notice-travel">{note}</div>}
        {tab === 'browse' && <Browse run={run} busy={busy} setNote={setNote} refreshChar={refreshChar} gold={char.gold} />}
        {tab === 'mine' && <Mine run={run} busy={busy} setNote={setNote} refreshChar={refreshChar} />}
        {tab === 'create' && <Create run={run} busy={busy} setNote={setNote} refreshChar={refreshChar} onDone={() => setTab('mine')} />}
      </section>
    </div>
  );
}

interface Common {
  run: <T>(fn: () => Promise<T>) => Promise<T | undefined>;
  busy: boolean;
  setNote: (s: string | null) => void;
  refreshChar: () => Promise<void>;
}

function Timer({ endsAt, serverTime, loadedAt }: { endsAt: number; serverTime: number; loadedAt: number }) {
  useTick();
  const remain = endsAt - (serverTime + (Date.now() - loadedAt));
  return <span className={remain < 600_000 ? 'bad' : ''}>{remain > 0 ? formatDuration(remain) : '已結束'}</span>;
}

function Browse({ run, busy, setNote, refreshChar, gold }: Common & { gold: number }) {
  const [list, setList] = useState<AuctionList | null>(null);
  const [loadedAt, setLoadedAt] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [f, setF] = useState({ slot: '', rarity: '', minLevel: '', maxLevel: '', sort: 'ending', offset: 0 });
  const [bids, setBids] = useState<Record<string, string>>({});
  const { char } = useGame();

  const load = useCallback(async () => {
    const q = new URLSearchParams();
    if (f.slot) q.set('slot', f.slot);
    if (f.rarity) q.set('rarity', f.rarity);
    if (f.minLevel) q.set('minLevel', f.minLevel);
    if (f.maxLevel) q.set('maxLevel', f.maxLevel);
    q.set('sort', f.sort);
    q.set('offset', String(f.offset));
    try {
      setList(await api<AuctionList>('GET', `/api/auctions?${q.toString()}`));
      setLoadedAt(Date.now());
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : '讀取失敗');
    }
  }, [f]);

  useEffect(() => {
    void load();
  }, [load]);

  const bid = async (a: AuctionView, amount: number) => {
    const r = await run(() => api<{ price: number; bought: boolean }>('POST', `/api/auctions/${a.id}/bid`, { amount }));
    if (r) {
      setNote(r.bought ? `直購成功!${a.item.name} 已寄到郵箱。` : `出價 ${r.price.toLocaleString()} 金幣成功。`);
      await refreshChar();
    }
    await load();
  };

  return (
    <div>
      <div className="row" style={{ marginTop: 6 }}>
        <label className="inline">部位<select value={f.slot} onChange={(e) => setF({ ...f, slot: e.target.value, offset: 0 })}>
          <option value="">全部</option>
          {SLOTS.map((s) => <option key={s} value={s}>{SLOT_NAMES[s]}</option>)}
        </select></label>
        <label className="inline">稀有度<select value={f.rarity} onChange={(e) => setF({ ...f, rarity: e.target.value, offset: 0 })}>
          <option value="">全部</option>
          {RARITIES.map((r) => <option key={r} value={r}>{RARITY_NAMES[r]}</option>)}
        </select></label>
        <label className="inline">等級<input className="num" value={f.minLevel} placeholder="最低" onChange={(e) => setF({ ...f, minLevel: e.target.value, offset: 0 })} />–<input className="num" value={f.maxLevel} placeholder="最高" onChange={(e) => setF({ ...f, maxLevel: e.target.value, offset: 0 })} /></label>
        <label className="inline">排序<select value={f.sort} onChange={(e) => setF({ ...f, sort: e.target.value })}>
          <option value="ending">快結標</option>
          <option value="price_asc">價格低到高</option>
          <option value="price_desc">價格高到低</option>
          <option value="newest">最新上架</option>
        </select></label>
        <button className="btn" onClick={() => void load()}>重新整理</button>
      </div>
      {loadError && <div className="error">{loadError}</div>}
      {!list && !loadError && <div className="muted loading">讀取中…</div>}
      {list && list.auctions.length === 0 && <div className="muted">目前沒有符合條件的拍賣。</div>}
      <div className="stock">
        {list?.auctions.map((a) => {
          const price = Math.max(a.currentBid, a.startPrice);
          const typed = Number(bids[a.id] ?? a.minBid);
          return (
            <div key={a.id} className="stock-row">
              <ItemCard item={a.item} worn={char.equipped[a.item.slot]} level={char.level} />
              <div className="stock-buy" style={{ minWidth: 230 }}>
                <div className="small muted">賣家:{a.sellerName}{a.sellerNpc && <span className="tag">NPC</span>}</div>
                <div>{a.currentBid > 0 ? '目前出價' : '起標價'}:<b>{price.toLocaleString()}</b> 金幣{a.highBidder && <span className="good"> (你是最高出價者)</span>}</div>
                <div className="small muted">{a.bidCount} 次出價 · 剩 {list && <Timer endsAt={a.endsAt} serverTime={list.serverTime} loadedAt={loadedAt} />}</div>
                {a.mine ? (
                  <div className="muted small">這是你的拍賣</div>
                ) : (
                  <>
                    <div className="row" style={{ marginTop: 2 }}>
                      <input className="num" value={bids[a.id] ?? String(a.minBid)} onChange={(e) => setBids({ ...bids, [a.id]: e.target.value })} aria-label="出價金額" />
                      <button className="btn primary" disabled={busy || !Number.isFinite(typed) || typed < a.minBid || typed > gold} onClick={() => void bid(a, typed)}>出價</button>
                    </div>
                    <div className="small muted">最低 {a.minBid.toLocaleString()}</div>
                    {a.buyoutPrice !== null && (
                      <button className="btn" disabled={busy || a.buyoutPrice > gold} onClick={() => void bid(a, a.buyoutPrice!)}>
                        直購 {a.buyoutPrice.toLocaleString()}
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {list && list.total > list.pageSize && (
        <div className="row">
          <button className="btn" disabled={f.offset === 0} onClick={() => setF({ ...f, offset: Math.max(0, f.offset - list.pageSize) })}>上一頁</button>
          <span className="muted small">{f.offset + 1}–{Math.min(list.total, f.offset + list.pageSize)} / {list.total}</span>
          <button className="btn" disabled={f.offset + list.pageSize >= list.total} onClick={() => setF({ ...f, offset: f.offset + list.pageSize })}>下一頁</button>
        </div>
      )}
    </div>
  );
}

function Mine({ run, busy, setNote, refreshChar }: Common) {
  const [data, setData] = useState<MyAuctions | null>(null);
  const [loadedAt, setLoadedAt] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api<MyAuctions>('GET', '/api/auctions/mine'));
      setLoadedAt(Date.now());
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : '讀取失敗');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const cancel = async (id: string) => {
    const r = await run(() => api<{ mine: MyAuctions }>('POST', `/api/auctions/${id}/cancel`));
    if (r) {
      setNote('已下架,物品寄回郵箱。');
      setData(r.mine);
      setLoadedAt(Date.now());
      await refreshChar();
    }
  };

  if (loadError) return <div className="error">{loadError}</div>;
  if (!data) return <div className="muted loading">讀取中…</div>;
  const statusText = { active: '進行中', sold: '已成交', expired: '流標', cancelled: '已下架' } as const;

  return (
    <div>
      <h3>我上架的({data.listed.filter((x) => x.status === 'active').length} / {data.maxListings})</h3>
      {data.listed.length === 0 && <div className="muted">沒有上架中的物品。</div>}
      <table className="table">
        <tbody>
          {data.listed.map((a) => (
            <tr key={a.id}>
              <td><b className={`rarity-${a.item.rarity}`}>{a.item.name}</b></td>
              <td className="small">{statusText[a.status]}</td>
              <td className="small">{a.currentBid > 0 ? `目前 ${a.currentBid.toLocaleString()}` : `起標 ${a.startPrice.toLocaleString()}`} · {a.bidCount} 次出價</td>
              <td className="small">{a.status === 'active' ? <Timer endsAt={a.endsAt} serverTime={data.serverTime} loadedAt={loadedAt} /> : ''}</td>
              <td>{a.status === 'active' && a.bidCount === 0 && <button className="btn" disabled={busy} onClick={() => void cancel(a.id)}>下架</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>我正在競標的</h3>
      {data.bidding.length === 0 && <div className="muted">沒有。</div>}
      <table className="table">
        <tbody>
          {data.bidding.map((a) => (
            <tr key={a.id}>
              <td><b className={`rarity-${a.item.rarity}`}>{a.item.name}</b></td>
              <td className="small">我的出價 {a.currentBid.toLocaleString()}</td>
              <td className="small"><Timer endsAt={a.endsAt} serverTime={data.serverTime} loadedAt={loadedAt} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Create({ run, busy, setNote, refreshChar, onDone }: Common & { onDone: () => void }) {
  const [inv, setInv] = useState<InventoryView | null>(null);
  const [pick, setPick] = useState('');
  const [start, setStart] = useState('');
  const [buyout, setBuyout] = useState('');
  const [hours, setHours] = useState(24);

  useEffect(() => {
    api<InventoryView>('GET', '/api/inventory').then(setInv).catch(() => setInv(null));
  }, []);

  const item = inv?.bag.find((b) => b.item.id === pick)?.item ?? null;
  const startN = Number(start);
  const fee = Number.isFinite(startN) && startN > 0 ? Math.max(1, Math.round(startN * 0.02)) : 0;

  const submit = async () => {
    const r = await run(() => api<{ id: string; fee: number }>('POST', '/api/auctions', { itemId: pick, startPrice: startN, buyoutPrice: buyout === '' ? null : Number(buyout), hours }));
    if (r) {
      setNote(`上架成功,收取上架費 ${r.fee} 金幣。`);
      await refreshChar();
      onDone();
    }
  };

  if (!inv) return <div className="muted loading">讀取中…</div>;
  return (
    <div className="refine-grid">
      <div className="dis-list">
        {inv.bag.length === 0 && <div className="muted">背包是空的。</div>}
        {inv.bag.map(({ item: it }) => (
          <label key={it.id} className={pick === it.id ? 'dis-item on' : 'dis-item'}>
            <input type="radio" name="auc" checked={pick === it.id} onChange={() => setPick(it.id)} />
            <span className={`rarity-${it.rarity}`}>{it.refine ? `+${it.refine} ` : ''}{it.name}</span>
            <span className="muted small">{SLOT_NAMES[it.slot]} · Lv.{it.itemLevel}</span>
          </label>
        ))}
      </div>
      <div>
        {item ? <ItemCard item={item} /> : <div className="muted">選一件背包裡的裝備。穿在身上的要先卸下。</div>}
        <div className="row">
          <label className="inline">起標價<input className="num" value={start} onChange={(e) => setStart(e.target.value)} placeholder="金幣" /></label>
          <label className="inline">直購價(選填)<input className="num" value={buyout} onChange={(e) => setBuyout(e.target.value)} placeholder="金幣" /></label>
        </div>
        <div className="row">
          <label className="inline">時間<select value={hours} onChange={(e) => setHours(Number(e.target.value))}>
            {[12, 24, 48].map((h) => <option key={h} value={h}>{h} 小時</option>)}
          </select></label>
          <span className="muted small">上架費 {fee} 金幣</span>
          <button className="btn primary" disabled={busy || !item || !(startN >= 1)} onClick={() => void submit()}>上架</button>
        </div>
      </div>
    </div>
  );
}
