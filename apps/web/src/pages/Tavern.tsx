import { useCallback, useEffect, useState } from 'react';
import { RARITY_NAMES, SLOT_NAMES, type Item, type Rarity, type Slot } from '@sgz/core';
import { api, type CharacterView, type QuestsView, type QuestView } from '../api';
import { Scene } from '../components/Art';
import { ItemCard } from '../components/ItemCard';
import { formatDuration, useAction, useGame } from '../game';

const STATE_TEXT: Record<QuestView['state'], string> = {
  available: '可接',
  active: '進行中',
  ready: '可領獎',
  claimed: '已完成',
  cooldown: '冷卻中',
};

/** 酒館:任務布告欄。 */
export function Tavern() {
  const { setChar } = useGame();
  const [data, setData] = useState<QuestsView | null>(null);
  const [loadedAt, setLoadedAt] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [gained, setGained] = useState<Item | null>(null);
  const { run, busy, error } = useAction();

  const load = useCallback(async () => {
    try {
      setData(await api<QuestsView>('GET', '/api/quests'));
      setLoadedAt(Date.now());
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : '讀取失敗');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const accept = async (id: string) => {
    setGained(null);
    const r = await run(() => api<QuestsView>('POST', `/api/quests/${id}/accept`));
    if (r) {
      setData(r);
      setLoadedAt(Date.now());
    }
  };
  const claim = async (id: string) => {
    const r = await run(() => api<{ quests: QuestsView; character: CharacterView; item: Item | null }>('POST', `/api/quests/${id}/claim`));
    if (r) {
      setData(r.quests);
      setLoadedAt(Date.now());
      setChar(r.character);
      setGained(r.item);
    }
  };

  if (loadError) return <div className="panel"><div className="error">{loadError}</div><button className="btn" onClick={() => void load()}>重試</button></div>;
  if (!data) return <div className="panel muted loading">讀取中…</div>;

  const order: Record<string, number> = { ready: 0, active: 1, available: 2, cooldown: 3, claimed: 4 };
  const list = [...data.quests].sort((a, b) => order[a.state]! - order[b.state]! || a.levelReq - b.levelReq);

  return (
    <div>
      <Scene kind="tavern" title="酒館" />
      <section className="panel">
        <p>布告欄上貼滿了各種差事。同時最多進行 <b>{data.maxActive}</b> 個任務(目前 {data.activeCount} 個),做完要回來領獎。</p>
        {error && <div className="error">{error}</div>}
        {gained && (
          <div className="panel" style={{ background: '#f0e4c0' }}>
            <b className="good">獲得裝備:</b>
            <ItemCard item={gained} />
          </div>
        )}
        {list.length === 0 && <div className="muted">目前沒有適合你的任務。</div>}
        <div className="quests">
          {list.map((q) => (
            <div key={q.id} className={`quest quest-${q.state}`}>
              <div className="quest-head">
                <b>{q.title}</b>
                <span className="tag">{STATE_TEXT[q.state]}</span>
                {q.repeatable && <span className="tag">可重複</span>}
                <span className="muted small">需求等級 {q.levelReq}</span>
              </div>
              <div className="muted">{q.description}</div>
              {(q.state === 'active' || q.state === 'ready') && (
                <div className="quest-progress">
                  <div className="bar exp"><div style={{ width: `${Math.min(100, (q.progress / q.amount) * 100)}%` }} /></div>
                  <span>{q.progress} / {q.amount}</span>
                </div>
              )}
              <div className="small">
                獎勵:{q.rewards.gold} 金幣
                {q.rewards.exp > 0 && `、${q.rewards.exp} 經驗`}
                {q.rewards.jade ? `、${q.rewards.jade} 玉石` : ''}
                {q.rewards.item && `、${RARITY_NAMES[q.rewards.item.rarity as Rarity]}${q.rewards.item.slot ? SLOT_NAMES[q.rewards.item.slot as Slot] : '裝備'}`}
              </div>
              <div>
                {q.state === 'available' && <button className="btn primary" disabled={busy || data.activeCount >= data.maxActive} onClick={() => void accept(q.id)}>接任務</button>}
                {q.state === 'ready' && <button className="btn primary" disabled={busy} onClick={() => void claim(q.id)}>領獎</button>}
                {q.state === 'cooldown' && q.availableAt && (
                  <span className="muted small">
                    {formatDuration(Math.max(0, q.availableAt - (data.serverTime + (Date.now() - loadedAt))))} 後可再接
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
