import { useCallback, useEffect, useState } from 'react';
import { PRIORITIES, PRIORITY_NAMES, ROLE_HINTS, SLOTS, SLOT_NAMES, ATTRS, ATTR_NAMES, type Slot, type TargetPriority } from '@sgz/core';
import { api, type CharacterView, type InventoryView } from '../api';
import type { MercView, MercsView } from '../api3';
import { Avatar, Scene } from '../components/Art';
import { mercLook } from '../components/Portrait';
import { ItemCard } from '../components/ItemCard';
import { formatDuration, useAction, useGame, useTick } from '../game';

/** 部將:招募、訓練、穿裝備、設定攻擊優先順序。 */
export function Mercenaries() {
  const { char, setChar } = useGame();
  const [data, setData] = useState<MercsView | null>(null);
  const [inv, setInv] = useState<InventoryView | null>(null);
  const [loadedAt, setLoadedAt] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const { run, busy, error } = useAction();
  useTick();

  const load = useCallback(async () => {
    try {
      const [m, i] = await Promise.all([api<MercsView>('GET', '/api/mercenaries'), api<InventoryView>('GET', '/api/inventory')]);
      setData(m);
      setInv(i);
      setLoadedAt(Date.now());
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : '讀取失敗');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, char.level]);

  /** 所有會改部將的動作:成功後重新讀取名冊與背包。 */
  const act = async (url: string, body: Record<string, unknown>) => {
    const r = await run(() => api<unknown>('POST', url, body));
    if (r !== undefined) {
      setChar(await api<CharacterView>('GET', '/api/character'));
      await load();
    }
  };

  if (loadError) return <div className="panel"><div className="error">{loadError}</div><button className="btn" onClick={() => void load()}>重試</button></div>;
  if (!data || !inv) return <div className="panel muted loading">讀取中…</div>;

  return (
    <div>
      <Scene kind="tavern" title="部將" />
      {!data.unlocked ? (
        <section className="panel"><div className="bad">需要等級 {data.minLevel} 才能招募部將。</div></section>
      ) : (
        <>
          <section className="panel">
            <p>
              部將會跟你一起闖關隘。最多養 <b>{data.maxRoster}</b> 名(目前 {data.roster.length} 名),每次最多帶 <b>{data.maxParty}</b> 名出戰。
              他們的基本能力隨等級成長,<b>裝備是額外加成</b>,沒穿裝備的部將會相當脆弱。
            </p>
            {error && <div className="error">{error}</div>}
            {data.roster.length === 0 && <div className="muted">還沒有部將。從下面的人選招募吧。</div>}
            <div className="mercs">
              {data.roster.map((m) => (
                <MercCard key={m.id} m={m} inv={inv} busy={busy} gold={char.gold} playerLevel={char.level} act={act} />
              ))}
            </div>
          </section>

          <section className="panel">
            <h2>招募</h2>
            <div className="muted small">
              人選每 4 小時更新,下次更新 {formatDuration(Math.max(0, data.refreshAt - (data.serverTime + (Date.now() - loadedAt))))} 後。
            </div>
            <table className="table">
              <thead><tr><th>姓名</th><th>職位</th><th>資質</th><th>等級</th><th>費用</th><th /></tr></thead>
              <tbody>
                {data.candidates.map((c) => (
                  <tr key={c.id}>
                    <td><b>{c.name}</b></td>
                    <td>{c.roleName}<div className="muted small">{ROLE_HINTS[c.role]}</div></td>
                    <td><b>{c.gradeName}</b></td>
                    <td>{c.level}</td>
                    <td className={c.cost > char.gold ? 'bad' : ''}>{c.cost.toLocaleString()} 金幣</td>
                    <td><button className="btn primary" disabled={busy || c.cost > char.gold || data.roster.length >= data.maxRoster} onClick={() => void act('/api/mercenaries/hire', { candidateId: c.id })}>招募</button></td>
                  </tr>
                ))}
                {data.candidates.length === 0 && <tr><td colSpan={6} className="muted">目前沒有人選。</td></tr>}
              </tbody>
            </table>
          </section>
        </>
      )}
    </div>
  );
}

function MercCard({ m, inv, busy, gold, playerLevel, act }: { m: MercView; inv: InventoryView; busy: boolean; gold: number; playerLevel: number; act: (url: string, body: Record<string, unknown>) => Promise<void> }) {
  const bagBySlot = (slot: Slot) => inv.bag.filter((b) => b.item.slot === slot && b.item.levelReq <= m.level);
  const s = m.stats;
  return (
    <div className="merc">
 <div className="merc-top">
        <div className="merc-face"><Avatar index={mercLook(m.role, m.id)} gender="male" size={72} /></div>
        <div className="merc-head">
        <b>{m.name}</b> <span className="tag">{m.roleName}</span> <span className="tag">資質 {m.gradeName}</span> <span className="muted">Lv.{m.level}</span>
        {m.mentorName && <span className="tag boss">{m.mentorName}門下</span>}
        <div className="bar exp" title={`經驗 ${m.exp} / ${m.expToNext}`}><div style={{ width: `${Math.min(100, (m.exp / m.expToNext) * 100)}%` }} /></div>
        </div>
      </div>
      <div className="small muted">{ROLE_HINTS[m.role]}</div>
      {m.trait && <div className="small">招牌特技「<b>{m.trait.name}</b>」:{m.trait.effect}</div>}
      <div className="small">
        生命 {s.maxHp} · 傷害 {s.minDamage}–{s.maxDamage} · 護甲 {s.armor}
        {s.block > 0 && ` · 格擋 ${(s.block * 100).toFixed(0)}%`}
      </div>
      <div className="small muted">{ATTRS.map((a) => `${ATTR_NAMES[a]}${s.attrs[a]}`).join(' ')}</div>
      <div className="row" style={{ marginTop: 6 }}>
        <label className="inline">
          攻擊優先
          <select value={m.priority} disabled={busy} onChange={(e) => void act('/api/mercenaries/priority', { mercId: m.id, priority: e.target.value as TargetPriority })}>
            {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_NAMES[p]}</option>)}
          </select>
        </label>
        {m.trainCost !== null && (
          <button className="btn" disabled={busy || m.trainCost > gold || m.level >= playerLevel} onClick={() => void act('/api/mercenaries/train', { mercId: m.id })}>
            訓練升 1 級({m.trainCost.toLocaleString()} 金幣)
          </button>
        )}
        <button className="btn" disabled={busy || Object.keys(m.equipped).length > 0} title={Object.keys(m.equipped).length > 0 ? '請先卸下裝備' : ''} onClick={() => void act('/api/mercenaries/dismiss', { mercId: m.id })}>解僱</button>
      </div>
      <div className="merc-slots">
        {SLOTS.map((slot) => {
          const it = m.equipped[slot];
          const options = bagBySlot(slot);
          return (
            <div key={slot} className="merc-slot">
              <span className="slot-label">{SLOT_NAMES[slot]}</span>
              {it ? (
                <span className="merc-item">
                  <span className={`rarity-${it.rarity}`}>{it.refine ? `+${it.refine} ` : ''}{it.name}</span>
                  <div className="tooltip left"><ItemCard item={it} /></div>
                  <button className="link" disabled={busy} onClick={() => void act('/api/mercenaries/unequip', { mercId: m.id, slot })}>卸下</button>
                </span>
              ) : (
                <span className="muted small">—</span>
              )}
              {options.length > 0 && (
                <select
                  disabled={busy}
                  value=""
                  onChange={(e) => e.target.value && void act('/api/mercenaries/equip', { mercId: m.id, itemId: e.target.value })}
                  aria-label={`給 ${m.name} 的${SLOT_NAMES[slot]}`}
                >
                  <option value="">{it ? '換裝…' : '裝備…'}</option>
                  {options.map((b) => (
                    <option key={b.item.id} value={b.item.id}>
                      {b.item.refine ? `+${b.item.refine} ` : ''}{b.item.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
