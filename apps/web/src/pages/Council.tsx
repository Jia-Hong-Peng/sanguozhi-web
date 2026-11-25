import { useCallback, useEffect, useState } from 'react';
import { api, type CharacterView } from '../api';
import { Scene } from '../components/Art';
import { formatDuration, useAction, useGame, useTick } from '../game';

interface PledgeView {
  id: 'safe' | 'normal' | 'vow';
  name: string;
  description: string;
  target: number;
  merit: number;
  fame: number;
  gold: number;
  jade: number;
  favor: number;
  growth: boolean;
}
interface MissionView {
  id: string;
  title: string;
  brief: string;
  situation: string | null;
  unit: string;
  link: string;
  attrName: string;
  ambitionBonus: number;
  pledges: PledgeView[];
}
interface ResultView {
  gradeName: string;
  over: boolean;
  great: boolean;
  vowFailed: boolean;
  merit: number;
  fame: number;
  gold: number;
  jade: number;
  favor: number;
  favorAfter: number;
  attrName: string | null;
  early: boolean;
}
interface TermView {
  periodKey: number;
  title: string;
  unit: string;
  link: string;
  attrName: string;
  pledge: 'safe' | 'normal' | 'vow';
  pledgeName: string;
  target: number;
  progress: number;
  overAt: number;
  greatAt: number;
  overNow: boolean;
  greatNow: boolean;
  status: 'active' | 'done';
  gradeNowName: string;
  canReport: boolean;
  result: ResultView | null;
}
export interface CouncilView {
  serverTime: number;
  period: { key: number; endsAt: number; days: number };
  lord: { name: string; title: string; wanderer: boolean };
  favor: { value: number; max: number; rewardBonus: number; rerollAt: number; extraAt: number; canReroll: boolean };
  term: TermView | null;
  proposals: MissionView[];
  unseen: TermView | null;
  history: TermView[];
  growth: { cap: number; attrs: Array<{ attr: string; name: string; points: number }> };
  rules: { grades: Array<{ name: string; min: number; mult: number }>; overAt: number; overMult: number; greatAt: number; greatMult: number; vowFail: { merit: number; favor: number }; wanderer: boolean };
}

function ResultLine({ r }: { r: ResultView }) {
  if (r.vowFailed) return <span className="bad">軍令狀沒有做到:考核{r.gradeName}等,戰功 {r.merit},器重 {r.favor}。</span>;
  const parts = [
    r.merit > 0 ? `戰功 +${r.merit}` : null,
    r.fame > 0 ? `名望 +${r.fame}` : null,
    r.gold > 0 ? `金幣 +${r.gold}` : null,
    r.jade > 0 ? `玉石 +${r.jade}` : null,
    r.favor !== 0 ? `器重 ${r.favor > 0 ? '+' : ''}${r.favor}` : null,
    r.attrName ? `${r.attrName} +1(歷練)` : null,
  ].filter(Boolean);
  return <span>考核 <b>{r.gradeName}等</b>{r.great ? '(大功)' : r.over ? '(超額)' : ''}{parts.length > 0 ? `:${parts.join(' · ')}` : ',沒有賞賜。'}</span>;
}

/** 差事的進度條:以「大功」為滿格,標出甲等、超額、大功三個位置。 */
function Track({ t }: { t: TermView }) {
  const full = Math.max(1, t.greatAt);
  const at = (v: number) => `${Math.min(100, (v / full) * 100)}%`;
  const marks = [
    { v: t.target, label: '甲等' },
    { v: t.overAt, label: '超額' },
    { v: t.greatAt, label: '大功' },
  ];
  return (
    <div className="track" aria-label={`進度 ${t.progress} / ${t.target}`}>
      <div className="bar exp"><div style={{ width: at(t.progress) }} /></div>
      {marks.map((m) => (
        <span key={m.label} className={t.progress >= m.v ? 'mark on' : 'mark'} style={{ left: at(m.v) }}>
          <i />
          {m.label} {m.v}
        </span>
      ))}
    </div>
  );
}

/** 評定:主公每隔幾天交代差事,挑一件、選一種領命方式,期末考核。 */
export function Council() {
  const { setChar } = useGame();
  const [data, setData] = useState<CouncilView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const [pick, setPick] = useState<Record<string, PledgeView['id']>>({});
  const { run, busy, error } = useAction();
  useTick();

  const got = (v: CouncilView) => {
    setData(v);
    setAt(Date.now());
    setErr(null);
  };
  const load = useCallback(async () => {
    try {
      got(await api<CouncilView>('GET', '/api/council'));
    } catch (e) {
      setErr(e instanceof Error ? e.message : '讀取失敗');
    }
  }, []);
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 20_000);
    return () => clearInterval(t);
  }, [load]);

  if (err) return <div className="panel"><div className="error">{err}</div><button className="btn" onClick={() => void load()}>重試</button></div>;
  if (!data) return <div className="panel muted loading">讀取中…</div>;
  const left = Math.max(0, data.period.endsAt - data.serverTime - (Date.now() - at));

  const act = async (path: string, body: Record<string, unknown> = {}) => {
    const r = await run(() => api<{ council: CouncilView; character?: CharacterView }>('POST', `/api/council/${path}`, body));
    if (r) {
      got(r.council);
      if (r.character) setChar(r.character);
    }
  };
  const t = data.term;
  const R = data.rules;

  return (
    <div>
      <Scene kind="hall" title="評定" />
      <section className="panel">
        <div className="quest-head">
          <b>{data.lord.name}的評定</b>
          <span className="tag">這一期還有 {formatDuration(left)}</span>
        </div>
        <details className="rules">
          <summary>評定怎麼算?</summary>
          <div className="small muted">
          每 {data.period.days} 個遊戲日開一次評定。{data.lord.title}拿出幾件差事,你挑一件、選一種領命方式;期末依完成的比例考核(做滿可以提早覆命)。
          甲等 {R.grades[0]!.min}%、乙等 {R.grades[1]!.min}%(賞賜 ×{R.grades[1]!.mult})、丙等 {R.grades[2]!.min}%(×{R.grades[2]!.mult}),不到丙等沒有賞賜;做到 {R.overAt}% 算超額(賞賜 ×{R.overMult}),{R.greatAt}% 算大功(×{R.greatMult}):做滿之後要馬上覆命還是繼續衝,由你決定。
          {R.wanderer ? '你還沒有仕官,差事是所在城的太守交代的:沒有戰功,名望加倍。仕官之後器重會帶一半過去。' : `器重越高,戰功與金幣的賞賜越多(現在 +${data.favor.rewardBonus}%);器重 ${data.favor.rerollAt} 可以請主公重議一次,${data.favor.extraAt} 會多一件差事可挑。`}
          </div>
        </details>
        <div className="meter-row" title={`器重越高,賞賜越多(現在 +${data.favor.rewardBonus}%)`}>
          <span className="small">{data.lord.title}的器重</span>
          <div className="bar favor"><div style={{ width: `${Math.round((data.favor.value / data.favor.max) * 100)}%` }} /></div>
          <b className="small">{data.favor.value} / {data.favor.max}</b>
        </div>
        {error && <div className="error">{error}</div>}
        {data.unseen?.result && (
          <div className="notice-travel small">
            <b>上一期「{data.unseen.title}」({data.unseen.pledgeName}):{data.unseen.progress} / {data.unseen.target}</b>
            <div><ResultLine r={data.unseen.result} /></div>
            <button className="btn" disabled={busy} onClick={() => void act('ack')}>知道了</button>
          </div>
        )}
      </section>

      {t && (
        <section className="panel">
          <h2 style={{ marginTop: 0 }}>這一期的差事</h2>
          <div className={`quest${t.canReport ? ' quest-ready' : ''}${t.status === 'done' ? ' quest-claimed' : ''}`}>
            <div className="quest-head">
              <b>{t.title}</b>
              <span className="tag">{t.pledgeName}</span>
              <span className="tag">{t.status === 'done' ? '已覆命' : `目前 ${t.gradeNowName}等${t.greatNow ? '·大功' : t.overNow ? '·超額' : ''}`}</span>
            </div>
            <div className="small">目標:{t.target} {t.unit}(現在 {t.progress}{t.status === 'active' && `;${t.overAt} 超額、${t.greatAt} 大功`})</div>
            {t.status === 'active' ? <Track t={t} /> : <div className="quest-progress"><div className="bar exp"><div style={{ width: `${Math.min(100, Math.round((t.progress / t.target) * 100))}%` }} /></div></div>}
            {t.status === 'active' && t.pledge === 'vow' && <div className="small bad">立了軍令狀:期末不到乙等,扣{!R.wanderer && `戰功 ${R.vowFail.merit}、`}器重 {R.vowFail.favor}。</div>}
            {t.result && <div className="small"><ResultLine r={t.result} /></div>}
            {t.status === 'active' && (
              <div className="quest-actions">
                <a className={t.canReport ? 'btn' : 'btn primary'} href={`#/${t.link}`}>去做</a>
                <button className={t.canReport ? 'btn primary glow' : 'btn'} disabled={busy || !t.canReport} onClick={() => void act('report')}>{t.canReport ? '回去覆命' : '做滿才能覆命'}</button>
              </div>
            )}
            {t.status === 'done' && <div className="small muted">下一次評定在 {formatDuration(left)} 後。</div>}
          </div>
        </section>
      )}

      {!t && (
        <section className="panel">
          <h2 style={{ marginTop: 0 }}>這一期的差事(挑一件)</h2>
          {data.favor.canReroll && <button className="btn" disabled={busy} onClick={() => void act('reroll')}>請{data.lord.title}重議(這一期一次)</button>}
          <div className="quests">
            {data.proposals.map((m) => {
              const sel = pick[m.id] ?? 'normal';
              const p = m.pledges.find((x) => x.id === sel)!;
              return (
                <div key={m.id} className="quest">
                  <div className="quest-head">
                    <b>{m.title}</b>
                    <span className="tag">歷練:{m.attrName}</span>
                    {m.ambitionBonus > 0 && <span className="tag boss">本行 +{m.ambitionBonus}%</span>}
                  </div>
                  <div className="small say">「{m.brief}」</div>
                  {m.situation && <div className="small muted">{m.situation}</div>}
                  <div className="pledges" role="radiogroup" aria-label="領命方式">
                    {m.pledges.map((x) => (
                      <button key={x.id} role="radio" aria-checked={x.id === sel} className={`pledge pledge-${x.id}${x.id === sel ? ' on' : ''}`} title={x.description} onClick={() => setPick({ ...pick, [m.id]: x.id })}>
                        <b>{x.name}</b>
                        <span className="pledge-target">{x.target} <small>{m.unit}</small></span>
                        <span className="small">{x.merit > 0 && `戰功 ${x.merit} · `}名望 {x.fame} · 金幣 {x.gold}{x.jade > 0 && ` · 玉石 ${x.jade}`}</span>
                        <span className="small">器重 +{x.favor}{x.growth ? ` · ${m.attrName} +1` : ' · 沒有歷練'}</span>
                      </button>
                    ))}
                  </div>
                  <div className="small muted">{p.description}(上面是做到甲等的賞賜)</div>
                  <div className="quest-actions">
                    <button className="btn primary" disabled={busy} onClick={() => void act('take', { missionId: m.id, pledge: sel })}>領命({p.name})</button>
                  </div>
                </div>
              );
            })}
          </div>
          {data.proposals.length === 0 && <p className="muted">這一期沒有適合你的差事。</p>}
        </section>
      )}

      <section className="panel">
        <h2 style={{ marginTop: 0 }}>歷練與過去的考核</h2>
        <div className="small">
          屬性歷練(每項最多 {data.growth.cap}):{data.growth.attrs.map((a) => `${a.name} +${a.points}`).join(' · ')}
        </div>
        {data.history.length === 0 && <p className="muted small">還沒有考核紀錄。</p>}
        {data.history.map((h) => (
          <div key={h.periodKey} className="small muted">
            「{h.title}」({h.pledgeName}){h.progress} / {h.target}{h.result && <>:<ResultLine r={h.result} /></>}
          </div>
        ))}
      </section>
    </div>
  );
}
