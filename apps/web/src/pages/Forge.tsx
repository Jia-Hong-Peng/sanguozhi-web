import { useCallback, useEffect, useState } from 'react';
import { MATERIALS, MATERIAL_NAMES, RARITY_NAMES, SLOT_NAMES, type Item, type MaterialKind, type Rarity, type Slot } from '@sgz/core';
import { api, type CharacterView, type InventoryView } from '../api';
import type { ForgeView, Materials, RecipeView, RefinePreview } from '../api3';
import { Scene } from '../components/Art';
import { ItemCard } from '../components/ItemCard';
import { useAction, useGame } from '../game';

type Tab = 'craft' | 'dismantle' | 'refine';
const TIER_NAMES = { normal: '一般', fine: '精鍛', master: '神鍛' } as const;

/** 鍛造爐:拆解裝備得材料、用材料鍛造新裝備、精煉強化已有裝備。 */
export function Forge() {
  const { char, setChar } = useGame();
  const [tab, setTab] = useState<Tab>('craft');
  const [forge, setForge] = useState<ForgeView | null>(null);
  const [inv, setInv] = useState<InventoryView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [made, setMade] = useState<Item | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const { run, busy, error } = useAction();

  const load = useCallback(async () => {
    try {
      const [f, i] = await Promise.all([api<ForgeView>('GET', '/api/forge'), api<InventoryView>('GET', '/api/inventory')]);
      setForge(f);
      setInv(i);
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : '讀取失敗');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, char.level]);

  const finish = async (character: CharacterView) => {
    setChar(character);
    await load();
  };

  if (loadError) return <div className="panel"><div className="error">{loadError}</div><button className="btn" onClick={() => void load()}>重試</button></div>;
  if (!forge || !inv) return <div className="panel muted loading">讀取中…</div>;

  return (
    <div>
      <Scene kind="smith" title="鍛造爐" />
      <section className="panel">
        <MaterialBar m={forge.materials} gold={char.gold} />
        <div className="tabs">
          {(['craft', 'dismantle', 'refine'] as Tab[]).map((t) => (
            <button key={t} className={tab === t ? 'tab on' : 'tab'} onClick={() => { setTab(t); setMade(null); setNote(null); }}>
              {{ craft: '鍛造', dismantle: '拆解', refine: '精煉' }[t]}
            </button>
          ))}
        </div>
        {error && <div className="error">{error}</div>}
        {note && <div className="notice-travel">{note}</div>}
        {tab === 'craft' && (
          <Craft
            recipes={forge.recipes}
            level={char.level}
            busy={busy}
            made={made}
            onCraft={async (id) => {
              setNote(null);
              const r = await run(() => api<{ item: Item; character: CharacterView }>('POST', '/api/forge/craft', { recipeId: id }));
              if (r) {
                setMade(r.item);
                await finish(r.character);
              }
            }}
          />
        )}
        {tab === 'dismantle' && (
          <Dismantle
            inv={inv}
            busy={busy}
            onDone={async (ids) => {
              const r = await run(() => api<{ gained: Materials; character: CharacterView }>('POST', '/api/forge/dismantle', { itemIds: ids }));
              if (r) {
                setNote(`拆解完成:${MATERIALS.filter((k) => r.gained[k] > 0).map((k) => `${MATERIAL_NAMES[k]} +${r.gained[k]}`).join('、')}`);
                await finish(r.character);
              }
            }}
          />
        )}
        {tab === 'refine' && (
          <Refine
            inv={inv}
            gold={char.gold}
            iron={forge.materials.iron}
            busy={busy}
            onRefined={async (ok, item, character) => {
              setNote(ok ? `精煉成功!${item.name} 現在是 +${item.refine}。` : '精煉失敗,材料與金幣已經消耗,裝備沒有變化。');
              await finish(character);
            }}
            run={run}
          />
        )}
      </section>
    </div>
  );
}

function MaterialBar({ m, gold }: { m: Materials; gold: number }) {
  return (
    <div className="materials">
      {MATERIALS.map((k) => (
        <span key={k} className="mat"><b>{MATERIAL_NAMES[k]}</b> {m[k]}</span>
      ))}
      <span className="mat"><b>金幣</b> {gold.toLocaleString()}</span>
    </div>
  );
}

function costText(c: RecipeView['cost']): string {
  const parts = MATERIALS.filter((k) => c[k] > 0).map((k) => `${MATERIAL_NAMES[k]} ${c[k]}`);
  return `${parts.join('、')}、${c.gold.toLocaleString()} 金幣`;
}

function Craft({ recipes, level, busy, made, onCraft }: { recipes: RecipeView[]; level: number; busy: boolean; made: Item | null; onCraft: (id: string) => Promise<void> }) {
  const groups: Array<[string, RecipeView[]]> = [
    ['一般鍛造', recipes.filter((r) => r.tier === 'normal')],
    ['精鍛(需要精華)', recipes.filter((r) => r.tier === 'fine')],
    ['神鍛(需要大量精華)', recipes.filter((r) => r.tier === 'master' && !r.unique)],
    ['神兵譜(固定神器)', recipes.filter((r) => r.unique)],
  ];
  return (
    <div>
      <p className="muted small">鍛造出的裝備與掉落、商店使用同一套產生器,屬性與詞綴隨機。階層越高,稀有度越好。你的等級 {level},裝備等級會等於你的等級。</p>
      {made && (
        <div className="panel" style={{ background: '#f0e4c0' }}>
          <b className="good">鍛造完成:</b>
          <ItemCard item={made} />
        </div>
      )}
      {groups.map(([title, list]) => (
        <div key={title}>
          <h3>{title}</h3>
          <table className="table">
            <thead><tr><th>配方</th><th>可能的品質</th><th>材料與金幣</th><th /></tr></thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id} className={r.locked ? 'muted' : ''}>
                  <td><b>{r.name}</b>{r.locked && <div className="bad small">需要等級 {r.minLevel}</div>}</td>
                  <td className="small">{r.unique ? '神器' : Object.entries(r.rarityWeights).filter(([, w]) => w > 0).map(([k]) => RARITY_NAMES[k as Rarity]).join('/')}</td>
                  <td className={`small ${r.affordable ? '' : 'bad'}`}>{costText(r.cost)}</td>
                  <td><button className="btn primary" disabled={busy || r.locked || !r.affordable} onClick={() => void onCraft(r.id)}>鍛造</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}

function Dismantle({ inv, busy, onDone }: { inv: InventoryView; busy: boolean; onDone: (ids: string[]) => Promise<void> }) {
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<Materials | null>(null);
  const items = [...inv.bag].sort((a, b) => a.item.slot.localeCompare(b.item.slot) || a.item.itemLevel - b.item.itemLevel);

  useEffect(() => {
    if (sel.size === 0) {
      setPreview(null);
      return;
    }
    let live = true;
    api<{ gained: Materials }>('POST', '/api/forge/preview', { itemIds: [...sel] })
      .then((r) => live && setPreview(r.gained))
      .catch(() => live && setPreview(null));
    return () => {
      live = false;
    };
  }, [sel]);

  const toggle = (id: string) => {
    const n = new Set(sel);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    setSel(n);
  };

  return (
    <div>
      <p className="muted small">只能拆背包裡的裝備(穿在身上的、部將身上的要先卸下)。精品以上會得到精華。拆掉就拿不回來了。</p>
      {items.length === 0 && <div className="muted">背包是空的。</div>}
      <div className="dis-list">
        {items.map(({ item }) => (
          <label key={item.id} className={sel.has(item.id) ? 'dis-item on' : 'dis-item'}>
            <input type="checkbox" checked={sel.has(item.id)} onChange={() => toggle(item.id)} />
            <span className={`rarity-${item.rarity}`}>{item.refine ? `+${item.refine} ` : ''}{item.name}</span>
            <span className="muted small">{SLOT_NAMES[item.slot as Slot]} · Lv.{item.itemLevel} · {RARITY_NAMES[item.rarity]}</span>
            <div className="tooltip left"><ItemCard item={item} /></div>
          </label>
        ))}
      </div>
      <div className="row">
        <button className="btn primary" disabled={busy || sel.size === 0} onClick={() => void onDone([...sel]).then(() => setSel(new Set()))}>
          拆解 {sel.size} 件
        </button>
        {preview && <span className="small">可得:{MATERIALS.filter((k: MaterialKind) => preview[k] > 0).map((k) => `${MATERIAL_NAMES[k]} ${preview[k]}`).join('、') || '—'}</span>}
        <button className="link" onClick={() => setSel(new Set(items.filter((x) => x.item.rarity === 'common').map((x) => x.item.id)))}>選取所有凡品</button>
        <button className="link" onClick={() => setSel(new Set())}>清除</button>
      </div>
    </div>
  );
}

function Refine({
  inv,
  gold,
  iron,
  busy,
  onRefined,
  run,
}: {
  inv: InventoryView;
  gold: number;
  iron: number;
  busy: boolean;
  onRefined: (ok: boolean, item: Item, character: CharacterView) => Promise<void>;
  run: <T>(fn: () => Promise<T>) => Promise<T | undefined>;
}) {
  const [pick, setPick] = useState<string | null>(null);
  const [pv, setPv] = useState<RefinePreview | null>(null);
  const all: Array<{ item: Item; where: string }> = [
    ...Object.values(inv.equipped).filter((x): x is Item => !!x).map((item) => ({ item, where: '身上' })),
    ...inv.bag.map((b) => ({ item: b.item, where: '背包' })),
  ];
  const chosen = all.find((x) => x.item.id === pick)?.item ?? null;

  const loadPreview = useCallback(async (id: string) => {
    try {
      setPv(await api<RefinePreview>('GET', `/api/forge/refine/${id}`));
    } catch {
      setPv(null);
    }
  }, []);

  useEffect(() => {
    if (pick) void loadPreview(pick);
    else setPv(null);
  }, [pick, loadPreview, inv]);

  const doRefine = async () => {
    if (!pick) return;
    const r = await run(() => api<{ success: boolean; item: Item; character: CharacterView }>('POST', '/api/forge/refine', { itemId: pick }));
    if (r) await onRefined(r.success, r.item, r.character);
  };

  return (
    <div>
      <p className="muted small">花鐵礦與金幣強化裝備,最高 +{pv?.max ?? 10}。每級提高傷害與護甲約 5%,每 3 級加強一項詞綴。越高級越容易失敗,失敗會損失材料與金幣,但裝備不會降級。</p>
      <div className="refine-grid">
        <div className="dis-list">
          {all.map(({ item, where }) => (
            <label key={item.id} className={pick === item.id ? 'dis-item on' : 'dis-item'}>
              <input type="radio" name="refine" checked={pick === item.id} onChange={() => setPick(item.id)} />
              <span className={`rarity-${item.rarity}`}>{item.refine ? `+${item.refine} ` : ''}{item.name}</span>
              <span className="muted small">{where} · {SLOT_NAMES[item.slot as Slot]}</span>
            </label>
          ))}
        </div>
        <div>
          {chosen && pv ? (
            <div>
              <div className="row" style={{ marginTop: 0 }}>
                <div><div className="small muted">目前</div><ItemCard item={chosen} /></div>
                {pv.next && <div><div className="small muted">精煉後</div><ItemCard item={pv.next} worn={chosen} /></div>}
              </div>
              {pv.next ? (
                <div className="row">
                  <span>成功率 <b>{Math.round(pv.chance * 100)}%</b></span>
                  <span className={iron < pv.cost.iron ? 'bad' : ''}>鐵礦 {pv.cost.iron}(持有 {iron})</span>
                  <span className={gold < pv.cost.gold ? 'bad' : ''}>{pv.cost.gold.toLocaleString()} 金幣</span>
                  <button className="btn primary" disabled={busy || iron < pv.cost.iron || gold < pv.cost.gold} onClick={() => void doRefine()}>精煉</button>
                </div>
              ) : (
                <div className="good">已經精煉到最高等級。</div>
              )}
            </div>
          ) : (
            <div className="muted">選一件裝備看看精煉的結果。</div>
          )}
        </div>
      </div>
    </div>
  );
}
