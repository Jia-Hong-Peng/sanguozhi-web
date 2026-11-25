import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import type { HistoryFigureView, HistoryView } from '../api8';
import { Scene } from '../components/Art';
import { formatDuration, useTick } from '../game';

const STATUS: Record<HistoryFigureView['status'], string> = { unborn: '尚未登場', active: '登場中', gone: '已退場' };

/** 史書:天下大事、時代加成、登場的歷史人物。 */
export function History() {
  const [data, setData] = useState<HistoryView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const [fig, setFig] = useState<HistoryFigureView | null>(null);
  const [camp, setCamp] = useState<string>('all');
  useTick();

  const load = useCallback(async () => {
    try {
      setData(await api<HistoryView>('GET', '/api/history'));
      setAt(Date.now());
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : '讀取失敗');
    }
  }, []);
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 30_000);
    return () => clearInterval(t);
  }, [load]);

  const open = async (id: string) => {
    try {
      setFig(await api<HistoryFigureView>('GET', `/api/history/figures/${id}`));
    } catch (e) {
      setErr(e instanceof Error ? e.message : '讀取失敗');
    }
  };

  if (err) return <div className="panel"><div className="error">{err}</div><button className="btn" onClick={() => void load()}>重試</button></div>;
  if (!data) return <div className="panel muted loading">讀取中…</div>;
  const elapsed = Date.now() - at;
  const shown = data.figures.filter((f) => camp === 'all' || f.camp === camp);

  return (
    <div>
      <Scene kind="gate" title="史書" />
      <section className="panel">
        <div className="row" style={{ marginTop: 0 }}>
          <h2 style={{ margin: 0 }}>{data.date.year} 年 {data.date.month} 月</h2>
          <span className="muted small">大事 {data.done} / {data.total}</span>
          {data.next ? (
            <span className="small">下一件大事約在 {formatDuration(Math.max(0, data.next.inMs - elapsed))} 後(天下將有變化)</span>
          ) : (
            <span className="small">史書已經寫到最後一頁,三國歸晉。</span>
          )}
        </div>
        {data.eras.length > 0 && (
          <div className="notice-travel small">
            {data.eras.map((e) => (
              <div key={e.id}>
                時代:<b>{e.name}</b>
                {e.expMult !== 1 && ` · 經驗 ×${e.expMult}`}
                {e.goldMult !== 1 && ` · 金幣 ×${e.goldMult}`}
                {e.dropMult !== 1 && ` · 掉落 ×${e.dropMult}`}
                {e.factions.length > 0 && <span> · 主角勢力 {e.factions.map((f) => f.name).join('、')}(戰功加成)</span>}
                <span className="muted"> · 還有 {formatDuration(Math.max(0, e.msLeft - elapsed))}</span>
              </div>
            ))}
          </div>
        )}
        <div className="row small">
          {data.factions.map((f) => (
            <span key={f.id} className="legend-item"><i style={{ background: f.color }} />{f.name}:{f.lord}</span>
          ))}
        </div>
      </section>

      {fig && (
        <section className="panel">
          <div className="row" style={{ marginTop: 0 }}>
            <h2 style={{ margin: 0 }}>{fig.name}{fig.courtesy && <span className="muted small"> 字{fig.courtesy}</span>}</h2>
            <span className="tag">{fig.roleName}</span>
            <span className="tag">Lv.{fig.level}</span>
            <span className={fig.status === 'active' ? 'good small' : 'muted small'}>{STATUS[fig.status]}</span>
            <span style={{ flex: 1 }} />
            <button className="btn" onClick={() => setFig(null)}>關閉</button>
          </div>
          <div className="muted small">{fig.birth ? `${fig.birth} 年生` : '生年不詳'} · {fig.death ? `${fig.death} 年卒` : '卒年不詳'}</div>
          <p>{fig.bio}</p>
          {fig.card && (
            <div className="small">
              現在:<b style={{ color: fig.card.campColor }}>{fig.card.campName}</b> · 在 <b>{fig.card.cityName}</b> · {fig.card.doing}
              {fig.says && <div className="say muted">「{fig.says}」</div>}
            </div>
          )}
          {fig.status === 'unborn' && <div className="muted small">這個人還沒有登場,時候到了自然會出現在天下。</div>}
          {fig.trait && (
            <div className="small" style={{ marginTop: 6 }}>
              招牌特技:<b>{fig.trait.name}</b>{!fig.trait.teachable && <span className="tag boss">獨門</span>} <span className="muted">{fig.trait.effect}</span>
            </div>
          )}
          {fig.bond && (
            <div className="small">
              交情:<b>{fig.bond.tierName}</b> {fig.bond.points}{fig.bond.nextAt !== null && ` / ${fig.bond.nextAt}`}
              {fig.bond.gate && <span className="bad"> · 名望要 {fig.bond.gate.need.toLocaleString()} 才會開始累積</span>}
              {' · '}<a href="#/bonds">名將錄</a>
            </div>
          )}
          <h3>參與過的大事</h3>
          <ul className="small trail-list">
            {fig.events.map((e) => <li key={e.id}>{e.year} 年 {e.month} 月 · {e.title}</li>)}
            {fig.events.length === 0 && <li className="muted">還沒有。</li>}
          </ul>
        </section>
      )}

      <section className="panel">
        <h2 style={{ marginTop: 0 }}>登場的歷史人物({data.figures.length})</h2>
        <div className="row" style={{ marginTop: 0 }}>
          <button className={camp === 'all' ? 'btn primary' : 'btn'} onClick={() => setCamp('all')}>全部</button>
          {data.camps.map((c) => (
            <button key={c.id} className={camp === c.id ? 'btn primary' : 'btn'} onClick={() => setCamp(c.id)}>{c.name}({c.members})</button>
          ))}
        </div>
        <table className="table">
          <thead><tr><th>人物</th><th>勢力</th><th>職分</th><th>等級</th><th>所在</th><th>近況</th></tr></thead>
          <tbody>
            {shown.map((f) => (
              <tr key={f.id}>
                <td><a href="#/history" onClick={(e) => { e.preventDefault(); void open(f.id); }}><b>{f.name}</b></a> <span className="muted small">{f.courtesy}</span></td>
                <td><span className="faction-dot" style={{ background: f.campColor }} /> {f.campName}</td>
                <td>{f.roleName}</td>
                <td>{f.level}</td>
                <td>{f.cityName}</td>
                <td className="small">{f.doing}</td>
              </tr>
            ))}
            {shown.length === 0 && <tr><td colSpan={6} className="muted">現在沒有這一方的人物登場。</td></tr>}
          </tbody>
        </table>
        <div className="muted small">到人物所在的城,在「城內」就能看到他們、聽他們說話,也可以請他們切磋。</div>
      </section>

      <section className="panel">
        <h2 style={{ marginTop: 0 }}>年表</h2>
        <div className="muted small">這個天下的人做過的事:誰拿下了哪座城、哪支小隊贏了勢力戰、誰是第一個。</div>
        <ul className="small trail-list">
          {data.chronicle.map((c) => <li key={c.id}><span className="muted">{c.year} 年 {c.month} 月</span> · {c.text}</li>)}
          {data.chronicle.length === 0 && <li className="muted">還沒有人留下紀錄。</li>}
        </ul>
      </section>

      <section className="panel">
        <h2 style={{ marginTop: 0 }}>天下大事</h2>
        <div className="timeline">
          {data.events.map((e) => (
            <div key={e.id} className="tl-item">
              <div className="tl-date">{e.year} 年 {e.month} 月</div>
              <div>
                <b>{e.title}</b>
                {e.era && <span className="tag boss">{e.era.name}</span>}
                <div className="small">{e.text}</div>
                <div className="small muted">
                  {e.actors.map((a, i) => (
                    <span key={a.id}>{i > 0 && '、'}<a href="#/history" onClick={(ev) => { ev.preventDefault(); void open(a.id); }}>{a.name}</a></span>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
