import { useCallback, useEffect, useState } from 'react';
import { PRIORITIES, PRIORITY_NAMES, ROLE_HINTS, SLOTS, SLOT_NAMES, ATTRS, ATTR_NAMES, type Slot, type TargetPriority } from '@sgz/core';
import { api, type CharacterView, type InventoryView } from '../api';
import type { MercView, MercsView } from '../api3';
import type { ProspectResult, ProspectsView } from '../api10';
import { Avatar, Scene } from '../components/Art';
import { mercLook } from '../components/Portrait';
import { ItemCard } from '../components/ItemCard';
import { formatDuration, useAction, useGame, useTick } from '../game';

/** 部將:招募、訓練、穿裝備、設定攻擊優先順序。 */
export function Mercenaries() {
  const { char, setChar } = useGame();
  const [data, setData] = useState<MercsView | null>(null);
  const [inv, setInv] = useState<InventoryView | null>(null);
  const [pros, setPros] = useState<ProspectsView | null>(null);
  const [result, setResult] = useState<ProspectResult | null>(null);
  const [loadedAt, setLoadedAt] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const { run, busy, error } = useAction();
  useTick();

  const load = useCallback(async () => {
    try {
      const [m, i, p] = await Promise.all([api<MercsView>('GET', '/api/mercenaries'), api<InventoryView>('GET', '/api/inventory'), api<ProspectsView>('GET', '/api/prospects')]);
      setData(m);
      setInv(i);
      setPros(p);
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
    const r = await run(() => api<{ result?: ProspectResult }>('POST', url, body));
    if (r !== undefined) {
      setResult(r.result ?? null);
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

          {pros && <ProspectPanel v={pros} loadedAt={loadedAt} busy={busy} full={data.roster.length >= data.maxRoster} result={result} act={act} />}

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

const pc = (v: number) => `${Math.round(v * 1000) / 10}%`;

/** 拔擢:可造之材、選名師與職位、等出師。 */
function ProspectPanel({ v, loadedAt, busy, full, result, act }: { v: ProspectsView; loadedAt: number; busy: boolean; full: boolean; result: ProspectResult | null; act: (url: string, body: Record<string, unknown>) => Promise<void> }) {
  const [role, setRole] = useState<Record<string, string>>({});
  const [mentor, setMentor] = useState<Record<string, string>>({});
  const R = v.rules;
  const now = v.serverTime + (Date.now() - loadedAt);
  const training = v.prospects.filter((p) => p.status === 'training').length;
  return (
    <section className="panel">
      <h2>拔擢</h2>
      <p className="muted small">
        擊敗首領({pc(R.find.boss)})、通關關隘({pc(R.find.dungeon)})、參戰獲勝({pc(R.find.war)})、遇到見聞({pc(R.find.encounter)})時,有機會發現一名可造之材;最多留 {R.maxHeld} 名、同時培養 {R.maxTraining} 名。
        選好職位、請一位名師(交情{R.mentorTierName}以上的歷史人物)或自己帶,{R.trainHours} 小時後出師成為部將,等級比你低 {R.levelGap} 級,<b>出師時才知道資質</b>。
        名師帶出來的門生可能學到名師的招牌特技;同一位名師的門生(以及向他拜過師的你)是<b>同門</b>,隊伍戰鬥中一人出招後,同門有 {pc(R.chain.chance)}(和名師是知交時 {pc(R.chain.closeChance)})的機會接一下,威力 {pc(R.chain.power)}。
      </p>
      {result && (
        <div className="notice-travel" style={{ marginBottom: 8 }}>
          <b>{result.name}</b> 出師了:{result.roleName},Lv.{result.level},資質 <b>{result.gradeName}</b>
          {result.mentorName && `,${result.mentorName}門下`}
          {result.trait ? `,學到了「${result.trait.name}」(${result.trait.effect})。` : result.mentorName ? ',沒有學到名師的招牌特技。' : '。'}
        </div>
      )}
      {v.prospects.length === 0 && <div className="muted">目前沒有可造之材。</div>}
      {v.prospects.map((p) => {
        const m = v.mentors.find((x) => x.id === (mentor[p.id] ?? ''));
        return (
          <div key={p.id} className="row" style={{ borderTop: '1px solid #cdb67e', paddingTop: 8 }}>
            <span><b>{p.name}</b> <span className="muted small">{p.foundText}發現</span></span>
            {p.status === 'found' ? (
              <>
                <label className="inline">職位
                  <select value={role[p.id] ?? 'dps'} disabled={busy} onChange={(e) => setRole({ ...role, [p.id]: e.target.value })}>
                    {v.roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </select>
                </label>
                <label className="inline">名師
                  <select value={mentor[p.id] ?? ''} disabled={busy} onChange={(e) => setMentor({ ...mentor, [p.id]: e.target.value })}>
                    <option value="">自己帶</option>
                    {v.mentors.map((x) => <option key={x.id} value={x.id} disabled={x.busyUntil > now}>{x.name}({x.gradeName}){x.busyUntil > now ? ` 沒空,${formatDuration(x.busyUntil - now)}後` : ''}</option>)}
                  </select>
                </label>
                <button className="btn primary" disabled={busy || training >= R.maxTraining} title={training >= R.maxTraining ? '已經有人在培養中' : ''} onClick={() => void act(`/api/prospects/${p.id}/train`, { role: role[p.id] ?? 'dps', mentorId: mentor[p.id] || null })}>開始培養</button>
                <button className="btn" disabled={busy} onClick={() => void act(`/api/prospects/${p.id}/dismiss`, {})}>放棄</button>
                {m?.trait && <div className="small muted" style={{ flexBasis: '100%' }}>{m.name}的招牌特技「{m.trait.name}」({m.trait.effect}){m.trait.teachable ? '' : ',獨門'}:門生有 {pc(m.trait.chance)} 的機會學到。</div>}
              </>
            ) : (
              <>
                <span className="small">{p.roleName} · {p.mentorName ? `名師 ${p.mentorName}` : '自己帶'}</span>
                {p.readyAt !== null && p.readyAt > now
                  ? <span className="muted small">還要 {formatDuration(p.readyAt - now)}</span>
                  : <button className="btn primary" disabled={busy || full} title={full ? '部將已滿' : ''} onClick={() => void act(`/api/prospects/${p.id}/finish`, {})}>出師</button>}
                <button className="btn" disabled={busy} onClick={() => void act(`/api/prospects/${p.id}/dismiss`, {})}>放棄</button>
              </>
            )}
          </div>
        );
      })}
      <details style={{ marginTop: 8 }}>
        <summary className="small">資質的機率</summary>
        <table className="table">
          <thead><tr><th>誰帶</th>{R.grades.names.map((n) => <th key={n}>{n}</th>)}</tr></thead>
          <tbody>
            <tr><td>自己帶</td>{R.grades.self.map((x, i) => <td key={i}>{x}%</td>)}</tr>
            <tr><td>名師(良才以下)</td>{R.grades.low.map((x, i) => <td key={i}>{x}%</td>)}</tr>
            <tr><td>名師(英才、奇才)</td>{R.grades.high.map((x, i) => <td key={i}>{x}%</td>)}</tr>
          </tbody>
        </table>
        <div className="muted small">
          師承:可傳授的特技 {pc(R.inherit.teachable)}、獨門的 {pc(R.inherit.signature)};和名師是知交時 ×{R.inherit.closeMult}。同一位名師帶完一名門生後,要隔 {R.mentorCooldownDays} 天才能再帶。酒館招募的部將沒有師承。
        </div>
      </details>
    </section>
  );
}
