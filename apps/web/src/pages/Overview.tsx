import { useCallback, useEffect, useState } from 'react';
import { ATTRS, ATTR_HINTS, ATTR_NAMES, SLOTS, SLOT_NAMES, type Item, type Slot } from '@sgz/core';
import { api, type CharacterView, type InventoryView, type ItemsView } from '../api';
import { Avatar, Scene, SlotIcon } from '../components/Art';
import { ItemCard } from '../components/ItemCard';
import { DailyBanner, FeedPanel } from './Social';
import { GoalPanel } from './Ambition';
import { formatDuration, useAction, useGame, useTick } from '../game';

const BOON_TEXT: Record<string, string> = { boon_exp: '經驗', boon_gold: '金幣', boon_drop: '掉寶' };

export function Overview() {
  const { char, setChar } = useGame();
  const [inv, setInv] = useState<InventoryView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Item | null>(null);
  const { run, busy, error } = useAction();

  const load = useCallback(async () => {
    try {
      setInv(await api<InventoryView>('GET', '/api/inventory'));
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : '讀取背包失敗');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const mutate = (fn: () => Promise<InventoryView | { inventory: InventoryView; character: CharacterView }>) =>
    run(async () => {
      const r = await fn();
      if ('inventory' in r) {
        setInv(r.inventory);
        setChar(r.character);
      } else {
        setInv(r);
        setChar(await api<CharacterView>('GET', '/api/character'));
      }
      setSelected(null);
    });

  const equip = (item: Item) => mutate(() => api('POST', '/api/inventory/equip', { itemId: item.id }));
  const unequip = (slot: Slot) => mutate(() => api('POST', '/api/inventory/unequip', { slot }));
  const sell = (item: Item) => mutate(() => api('POST', '/api/inventory/sell', { itemId: item.id }));
  const moveTo = (item: Item, p: number, cell: number) => mutate(() => api('POST', '/api/inventory/move', { itemId: item.id, page: p, cell }));

  const cells = inv ? inv.cols * inv.rows : 0;
  const bagMap = new Map(inv?.bag.filter((b) => b.page === page).map((b) => [b.cell, b.item]));
  const used = inv?.bag.length ?? 0;
  const hpPct = Math.round((char.hp / char.maxHp) * 100);
  const expPct = Math.round((char.exp / char.expToNext) * 100);

  return (
    <div>
      <Scene kind="gate" title={`${char.city.name}城門`} />
      <DailyBanner />
      <GoalPanel />
      <FeedPanel />
      <div className="profile">
        <section className="panel info">
          <div className="banner">{char.name}</div>
          <div className="portrait"><Avatar index={char.avatar} gender={char.gender} size={238} /></div>
          <div className="statebox">
            <Row label="等級" value={char.level} />
            <Bar label="生命值" pct={hpPct} kind="hp" tip={`生命值:${char.hp} / ${char.maxHp}\n回復量:${char.hpPerHour} 每小時`} />
            <Bar label="經驗值" pct={expPct} kind="exp" tip={`經驗值:${char.exp} / ${char.expToNext}`} />
            {ATTRS.map((a) => {
              const d = char.attributes[a];
              const tip = `${ATTR_NAMES[a]}:${d.effective}\n基本:${d.base}\n透過訓練:+${d.trained}(上限 ${d.cap})\n透過歷練(評定):+${d.growth ?? 0}\n透過物品:+${d.equipment}\n透過藥物:+${d.temporary}\n小提示:${ATTR_HINTS[a]}`;
              return <Bar key={a} label={ATTR_NAMES[a]} pct={Math.round((d.trained / d.cap) * 100)} kind="attr" valueText={String(d.effective)} tip={tip} />;
            })}
            <Row label="防禦值" value={char.combat.armor} />
            <Row label="傷害" value={`${char.combat.minDamage} – ${char.combat.maxDamage}`} />
            <Row label="暴擊率" value={`${(char.combat.crit * 100).toFixed(1)}%`} />
            <Row label="戰績" value={`${char.wins} 勝 ${char.losses} 敗`} />
          </div>
        </section>

        <section className="panel gear">
          <div className="doll" aria-label="裝備欄">
            {SLOTS.map((slot) => {
              const item = char.equipped[slot];
              return (
                <div key={slot} className={`doll-slot slot-${slot}`}>
                  {item ? (
                    <button className={`cell item rarity-border-${item.rarity}`} disabled={busy} onClick={() => void unequip(slot)} aria-label={`卸下 ${item.name}`}>
                      <SlotIcon slot={slot} color="#f3e6c4" />
                      <div className="tooltip"><ItemCard item={item} /><div className="item-sub">點擊卸下</div></div>
                    </button>
                  ) : (
                    <div className="cell empty" title={SLOT_NAMES[slot]}><SlotIcon slot={slot} color="#00000033" /></div>
                  )}
                  <span className="slot-label">{SLOT_NAMES[slot]}</span>
                </div>
              );
            })}
          </div>

          <div className="bag">
            <div className="tabs">
              {Array.from({ length: inv?.pages ?? 2 }, (_, i) => (
                <button key={i} className={i === page ? 'tab on' : 'tab'} onClick={() => setPage(i)}>
                  {['壹', '貳', '參', '肆'][i]}
                </button>
              ))}
              <span className="muted small bag-count">{used} / {inv?.capacity ?? 0}</span>
            </div>
            {loadError && <div className="error">{loadError} <button className="link" onClick={() => void load()}>重試</button></div>}
            {!inv && !loadError && <div className="muted loading">讀取背包中…</div>}
            {inv && (
              <div className="grid" style={{ gridTemplateColumns: `repeat(${inv.cols}, 1fr)` }}>
                {Array.from({ length: cells }, (_, i) => {
                  const it = bagMap.get(i);
                  if (!it) {
                    return (
                      <button
                        key={i}
                        className={selected ? 'cell empty target' : 'cell empty'}
                        disabled={!selected || busy}
                        onClick={() => selected && void moveTo(selected, page, i)}
                        aria-label="空格"
                      />
                    );
                  }
                  const worn = char.equipped[it.slot];
                  return (
                    <button
                      key={i}
                      className={`cell item rarity-border-${it.rarity}${selected?.id === it.id ? ' selected' : ''}`}
                      onClick={() => (selected && selected.id !== it.id ? void moveTo(selected, page, i) : setSelected(selected?.id === it.id ? null : it))}
                      aria-label={it.name}
                    >
                      <SlotIcon slot={it.slot} color="#f3e6c4" />
                      <div className="tooltip"><ItemCard item={it} worn={worn} level={char.level} /></div>
                    </button>
                  );
                })}
              </div>
            )}
            {selected ? (
              <div className="actions">
                <div className="selected-card"><ItemCard item={selected} worn={char.equipped[selected.slot]} level={char.level} /></div>
                <div><strong className={`rarity-${selected.rarity}`}>{selected.name}</strong>
                  <span className="muted small"> 已選取。點其他格子可移動或交換。</span></div>
                <button className="btn primary" disabled={busy || char.level < selected.levelReq} onClick={() => void equip(selected)}>
                  {char.level < selected.levelReq ? `需要等級 ${selected.levelReq}` : '裝備'}
                </button>
                <button className="btn" disabled={busy} onClick={() => void sell(selected)}>出售({selected.sellValue} 金幣)</button>
                <button className="btn" onClick={() => setSelected(null)}>取消</button>
              </div>
            ) : (
              <div className="muted small">點擊背包裡的物品,可以裝備、出售或移動。滑鼠移上去可以看詳細數值與比較。</div>
            )}
            {error && <div className="error">{error}</div>}
          </div>
          <ItemsPanel />
        </section>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="srow">
      <span>{label}</span>
      <b>{value}</b>
    </div>
  );
}

function Bar({ label, pct, kind, tip, valueText }: { label: string; pct: number; kind: 'hp' | 'exp' | 'attr'; tip: string; valueText?: string }) {
  return (
    <div className="srow bar-row" title={tip}>
      <span>{label}</span>
      <div className={`bar ${kind}`}><div style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} /></div>
      <b>{valueText ?? `${pct} %`}</b>
    </div>
  );
}

/** 道具:回復藥與限時增益(計謀)。 */
function ItemsPanel() {
  const { setChar } = useGame();
  const [data, setData] = useState<ItemsView | null>(null);
  const [loadedAt, setLoadedAt] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const { run, busy, error } = useAction();
  useTick();

  const load = useCallback(async () => {
    try {
      setData(await api<ItemsView>('GET', '/api/items'));
      setLoadedAt(Date.now());
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : '讀取道具失敗');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const use = async (kind: string) => {
    const r = await run(() => api<{ items: ItemsView; character: CharacterView }>('POST', '/api/items/use', { kind }));
    if (r) {
      setData(r.items);
      setLoadedAt(Date.now());
      setChar(r.character);
    }
  };

  if (loadError) return <div className="items-panel error">{loadError}</div>;
  if (!data) return null;
  const owned = data.items.filter((i) => i.count > 0);
  const now = data.serverTime + (Date.now() - loadedAt);

  return (
    <div className="items-panel">
      <b>道具</b>
      {data.effects.length > 0 && (
        <div className="effects">
          {data.effects.map((e) => (
            <span key={e.attr} className="effect-chip">
              {e.attr.startsWith('boon_') ? `${BOON_TEXT[e.attr] ?? e.attr} +${e.amount}%` : `${ATTR_NAMES[e.attr as keyof typeof ATTR_NAMES]} +${e.amount}`}({formatDuration(Math.max(0, e.expiresAt - now))})
            </span>
          ))}
        </div>
      )}
      {owned.length === 0 ? (
        <div className="muted small">沒有道具。到「藥鋪」可以買回復藥與增益藥。</div>
      ) : (
        owned.map((i) => (
          <div key={i.kind} className="consumable">
            <div style={{ flex: 1 }}>
              <b>{i.name}</b> × {i.count}
              <div className="muted small">{i.effectText}</div>
            </div>
            <button className="btn primary" disabled={busy} onClick={() => void use(i.kind)}>使用</button>
          </div>
        ))
      )}
      {error && <div className="error">{error}</div>}
    </div>
  );
}
