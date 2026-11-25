import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import type { BondEntry, BondsView, TraitsView } from '../api10';
import { Scene } from '../components/Art';
import { HerePanel, RelationPanel, SceneBox, useRelationActions } from './Relations';
import { ApproachPanel } from './Approaches';

const TIER_CLASS = ['muted', '', 'good', 'good'];

function progress(f: BondEntry, max: number): number {
  return Math.max(0, Math.min(100, Math.round((f.points / max) * 100)));
}

/** 名將錄:我見過的歷史人物與交情。交情來自切磋、他發的劇情任務、在他所在的城做事、見聞。 */
export function Bonds() {
  const [data, setData] = useState<BondsView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const rel = useRelationActions(setData);

  /** 拜師與換特技:伺服器會把更新後的名將錄一起回傳 */
  const act = async (url: string, body: unknown, done: (r: { teacher?: string; trait?: { name: string } }) => string) => {
    setBusy(true);
    try {
      const r = await api<{ bonds: BondsView; teacher?: string; trait?: { name: string } }>('POST', url, body);
      setData(r.bonds);
      setMsg({ ok: true, text: done(r) });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : '操作失敗' });
    } finally {
      setBusy(false);
    }
  };

  const load = useCallback(async () => {
    try {
      setData(await api<BondsView>('GET', '/api/bonds'));
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : '讀取失敗');
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  if (err) return <div className="panel"><div className="error">{err}</div><button className="btn" onClick={() => void load()}>重試</button></div>;
  if (!data) return <div className="panel muted loading">讀取中…</div>;

  const R = data.rules;
  const top = R.tiers[R.tiers.length - 1]?.need ?? 100;
  const known = data.figures.filter((f) => f.tier >= 1).length;

  return (
    <div>
      <Scene kind="gate" title="名將錄" />
      <section className="panel">
        <div className="row" style={{ marginTop: 0 }}>
          <span>見過 <b>{data.figures.filter((f) => f.met).length}</b> 位 · 相識以上 <b>{known}</b> 位</span>
          <span className="muted small">你的名望 {data.fame.toLocaleString()}</span>
        </div>
        <details className="rules">
          <summary>交情怎麼來?有什麼用?</summary>
          <div>
        <p className="muted small" style={{ marginTop: 0 }}>
          登門拜訪是最直接的方法(看下面「城裡的人物」)。另外,交情也來自你本來就在做的事:和他切磋(+{R.spar},贏了 +{R.sparWin})、完成他發的劇情任務(+{R.story})、
          在他所在的城領取行程獎勵(每小時 +{R.activityPerHour},只算已相識且交情最高的一位)、見聞(+{R.encounter})。
          同一位人物每天最多 +{R.dailyCap}(劇情任務不受限);和他同勢力時 ×{R.sameFactionMult}。
        </p>
        <ul className="small">
          {R.tiers.map((t, i) => (
            <li key={t.name}>
              <b>{t.name}</b>(交情 {t.need}):
              {i === 0 && `請教——在他所在的城閉關練武、或和他切磋,經驗 +${R.consultPct}%。`}
              {i === 1 && '可以向他拜師,學他的招牌特技(獨門的除外);也可以請他當名師,替你帶出門生(在「部將」頁)。'}
              {i === 2 && '門生更容易學到他的招牌特技,和他的門生之間也更容易連鎖。'}
            </li>
          ))}
        </ul>
        <div className="muted small">英才級的人物要名望 {R.fameGate.A.toLocaleString()}、奇才級要 {R.fameGate.S.toLocaleString()} 才會把你放在眼裡;沒到之前可以切磋,但交情不會增加,登門也會吃閉門羹。</div>
          </div>
        </details>
      </section>

      {rel.scene && <SceneBox scene={rel.scene} onClose={() => rel.setScene(null)} />}
      <ApproachPanel data={data.approaches} setData={setData} />
      <RelationPanel rel={data.relations} now={data.serverTime} busy={rel.busy} onDuel={() => void rel.duel()} onAbandon={() => void rel.abandon()} />
      <HerePanel data={data} busy={rel.busy} onVisit={(f, k) => void rel.visit(f, k)} onSwear={(f) => void rel.swear(f)} />

      {msg && <div className={msg.ok ? 'notice-travel' : 'error'} style={{ marginBottom: 12 }}>{msg.text}</div>}
      <TraitPanel traits={data.traits} busy={busy} onEquip={(slot, traitId) => void act('/api/traits/equip', { slot, traitId }, () => (traitId ? '特技已換上。' : '已卸下特技。'))} />

      <section className="panel">
        <h2 style={{ marginTop: 0 }}>人物</h2>
        <table className="table">
          <thead><tr><th>人物</th><th>品級</th><th>陣營</th><th>所在</th><th>交情</th><th>今天還能增加</th><th>招牌特技</th></tr></thead>
          <tbody>
            {data.figures.map((f) => (
              <tr key={f.id} className={f.here ? 'me-row' : ''}>
                <td>
                  <b>{f.name}</b>{f.courtesy && <span className="muted small"> 字{f.courtesy}</span>}
                  {f.here && <span className="tag">同城</span>}
                  {f.status === 'gone' && <span className="tag">故交</span>}
                  {f.sameFaction && f.status === 'active' && <span className="tag boss">同勢力</span>}
                  {f.pupils > 0 && <span className="tag">門生 {f.pupils}</span>}
                  {f.rel?.relationText && <span className="tag boss">{f.rel.relationText}</span>}
                  <div className="small muted">{f.roleName} · Lv.{f.level}</div>
                  {f.rel?.rival.can && <button className="btn" style={{ marginTop: 4 }} disabled={rel.busy} title="你在切磋裡敗給過他。立為宿敵之後可以找他對決。" onClick={() => void rel.declare(f)}>立為宿敵</button>}
                </td>
                <td>{f.gradeName}</td>
                <td style={{ color: f.campColor }}>{f.campName}</td>
                <td>{f.status === 'gone' ? <span className="muted">已退場</span> : f.cityName}</td>
                <td style={{ minWidth: 160 }}>
                  <span className={TIER_CLASS[f.tier]}><b>{f.tierName}</b></span> {f.points}{f.nextAt !== null && <span className="muted small"> / {f.nextAt}</span>}
                  <div className="bar exp" style={{ height: 6, marginTop: 4 }}><div style={{ width: `${progress(f, top)}%` }} /></div>
                  {f.gate && <div className="small bad">名望要 {f.gate.need.toLocaleString()}(現在 {f.gate.have.toLocaleString()})</div>}
                </td>
                <td>{f.status === 'gone' || f.gate ? '—' : f.nextAt === null && f.points >= 100 ? '已滿' : `+${f.todayLeft}`}</td>
                <td style={{ minWidth: 200 }}>
                  {f.trait ? (
                    <>
                      <b>{f.trait.name}</b>{!f.trait.teachable && <span className="tag boss">獨門</span>}{f.trait.learned && <span className="tag">已學會</span>}
                      <div className="small muted">{f.trait.effect}</div>
                      {f.trait.teachable && !f.trait.learned && (
                        <div className="small" style={{ marginTop: 4 }}>
                          {f.trait.need && <span className={f.trait.need.have >= f.trait.need.count ? 'good' : 'muted'}>條件:{f.trait.need.text}({Math.min(f.trait.need.have, f.trait.need.count).toLocaleString()} / {f.trait.need.count.toLocaleString()}) </span>}
                          {f.trait.canLearn
                            ? <button className="btn" disabled={busy} onClick={() => void act('/api/traits/learn', { figureId: f.id }, (r) => `你拜${r.teacher ?? f.name}為師,學會了「${r.trait?.name ?? f.trait!.name}」。`)}>拜師</button>
                            : !f.trait.block?.startsWith('還要') && <span className="muted">{f.trait.block}</span>}
                        </div>
                      )}
                    </>
                  ) : '—'}
                </td>
              </tr>
            ))}
            {data.figures.length === 0 && <tr><td colSpan={7} className="muted">你還沒有見過任何歷史人物。到有名將的城(看「史書」),在「城內」就能遇到他們。</td></tr>}
          </tbody>
        </table>
        <div className="muted small">人物退場後交情會保留,標為「故交」。</div>
      </section>
    </div>
  );
}

/** 我的特技槽、學過的特技,以及「哪個特技要找誰學」的總表。 */
function TraitPanel({ traits, busy, onEquip }: { traits: TraitsView; busy: boolean; onEquip: (slot: number, traitId: string | null) => void }) {
  const byId = new Map(traits.learned.map((t) => [t.id, t]));
  return (
    <section className="panel">
      <h2 style={{ marginTop: 0 }}>我的招牌特技</h2>
      <p className="muted small">
        特技是被動效果,只在隊伍戰鬥(關隘、參戰、勢力戰)生效,出征與擂台的單挑不算。交情到{traits.learnTierName}、並做到該特技的條件,就能在下面的人物表拜師;學會後永久保留,可以隨時換。
      </p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
        {traits.slots.map((s) => {
          const cur = s.traitId ? byId.get(s.traitId) : undefined;
          return (
            <div key={s.slot} style={{ border: '1px solid #a8905a', padding: '8px 12px' }}>
              <div className="row" style={{ marginTop: 0 }}>
                <b>特技槽 {s.slot}</b>
                {!s.open && <span className="muted small">等級 {s.level} 開放</span>}
              </div>
              {s.open && (
                <>
                  <select value={s.traitId ?? ''} disabled={busy || traits.learned.length === 0} onChange={(e) => onEquip(s.slot, e.target.value || null)}>
                    <option value="">(空)</option>
                    {traits.learned.map((t) => <option key={t.id} value={t.id}>{t.name}{t.slot !== null && t.slot !== s.slot ? `(在槽 ${t.slot})` : ''}</option>)}
                  </select>
                  <div className="small muted" style={{ marginTop: 4 }}>{cur ? cur.effect : traits.learned.length === 0 ? '還沒有學會任何特技。' : '沒有裝特技。'}</div>
                </>
              )}
            </div>
          );
        })}
      </div>
      {traits.learned.length > 0 && (
        <div className="small" style={{ marginTop: 8 }}>
          已學會:{traits.learned.map((t) => `${t.name}${t.from ? `(師從${t.from})` : ''}`).join('、')}
        </div>
      )}
      <details style={{ marginTop: 8 }}>
        <summary className="small">可以學的特技與教的人({traits.catalog.length} 個)</summary>
        <table className="table">
          <thead><tr><th>特技</th><th>效果</th><th>條件</th><th>誰會教</th></tr></thead>
          <tbody>
            {traits.catalog.map((t) => (
              <tr key={t.id}>
                <td><b>{t.name}</b>{byId.has(t.id) && <span className="tag">已學會</span>}<div className="small muted">{t.lore}</div></td>
                <td>{t.effect}</td>
                <td>{t.need}</td>
                <td className="small">{t.teachers.join('、')}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="muted small">奇才級人物的招牌特技是獨門的,不外傳。「前幾回合」指開戰後的 {traits.rules.openRounds} 回合。</div>
      </details>
    </section>
  );
}
