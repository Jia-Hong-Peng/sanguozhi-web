import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import type { BondEntry, BondsView } from '../api10';
import { Scene } from '../components/Art';

const TIER_CLASS = ['muted', '', 'good', 'good'];

function progress(f: BondEntry, max: number): number {
  return Math.max(0, Math.min(100, Math.round((f.points / max) * 100)));
}

/** 名將錄:我見過的歷史人物與交情。交情來自切磋、他發的劇情任務、在他所在的城做事、見聞。 */
export function Bonds() {
  const [data, setData] = useState<BondsView | null>(null);
  const [err, setErr] = useState<string | null>(null);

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
  if (!data) return <div className="panel muted">讀取中…</div>;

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
        <p className="muted small">
          和歷史人物的交情來自你本來就在做的事:和他切磋(+{R.spar},贏了 +{R.sparWin})、完成他發的劇情任務(+{R.story})、
          在他所在的城領取行程獎勵(每小時 +{R.activityPerHour},只算已相識且交情最高的一位)、見聞(+{R.encounter})。
          同一位人物每天最多 +{R.dailyCap}(劇情任務不受限);和他同勢力時 ×{R.sameFactionMult}。
        </p>
        <ul className="small">
          {R.tiers.map((t, i) => (
            <li key={t.name}>
              <b>{t.name}</b>(交情 {t.need}):
              {i === 0 && `請教——在他所在的城閉關練武、或和他切磋,經驗 +${R.consultPct}%。`}
              {i === 1 && '之後可以向他拜師、請他當名師(尚未開放)。'}
              {i === 2 && '之後門生更容易學到他的招牌特技(尚未開放)。'}
            </li>
          ))}
        </ul>
        <div className="muted small">英才級的人物要名望 {R.fameGate.A.toLocaleString()}、奇才級要 {R.fameGate.S.toLocaleString()} 才會把你放在眼裡;沒到之前可以切磋,但交情不會增加。</div>
      </section>

      <section className="panel">
        <h2 style={{ marginTop: 0 }}>人物</h2>
        <table className="table">
          <thead><tr><th>人物</th><th>品級</th><th>陣營</th><th>所在</th><th>交情</th><th>今天還能增加</th></tr></thead>
          <tbody>
            {data.figures.map((f) => (
              <tr key={f.id} className={f.here ? 'me-row' : ''}>
                <td>
                  <b>{f.name}</b>{f.courtesy && <span className="muted small"> 字{f.courtesy}</span>}
                  {f.here && <span className="tag">同城</span>}
                  {f.status === 'gone' && <span className="tag">故交</span>}
                  {f.sameFaction && f.status === 'active' && <span className="tag boss">同勢力</span>}
                  <div className="small muted">{f.roleName} · Lv.{f.level}</div>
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
              </tr>
            ))}
            {data.figures.length === 0 && <tr><td colSpan={6} className="muted">你還沒有見過任何歷史人物。到有名將的城(看「史書」),在「城內」就能遇到他們。</td></tr>}
          </tbody>
        </table>
        <div className="muted small">人物退場後交情會保留,標為「故交」。</div>
      </section>
    </div>
  );
}
