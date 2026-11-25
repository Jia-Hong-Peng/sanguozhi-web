import { useCallback, useEffect, useState } from 'react';
import { api, type CharacterView } from '../api';
import { Scene } from '../components/Art';
import { formatDuration, useAction, useGame, useTick } from '../game';

interface Need { metric: string; text: string; target: number; have: number; ok: boolean }
interface StageView { stage: number; title: string; needs: Need[]; met: boolean; claimed: boolean; reward: { gold: number; jade: number; fame: number } }
interface PathView { id: string; name: string; motto: string; description: string; claimed: number; title: string | null; stages: StageView[] }
interface CurrentView { id: string; name: string; title: string | null; claimed: number; total: number; next: StageView | null; canClaim: boolean; councilBonus: number }
interface AmbitionView {
  serverTime: number;
  current: CurrentView | null;
  canSwitch: boolean;
  switchAt: number | null;
  paths: PathView[];
  rules: { switchDays: number; councilBonusPerStage: number };
}
interface GoalsView {
  serverTime: number;
  ambition: CurrentView | null;
  council: {
    lord: string;
    endsAt: number;
    favor: number;
    proposals: number;
    term: { title: string; pledgeName: string; progress: number; target: number; status: string; canReport: boolean; gradeNowName: string; link: string } | null;
    unseen: { title: string; result: { gradeName: string } | null } | null;
  };
  hints: Array<{ id: string; text: string; link: string }>;
}

/** 提示裡和「人」有關的幾條,在目標卡上標出來 */
const PEOPLE_HINTS = new Set(['approach', 'approach_result', 'rival_duel', 'visit']);

function Needs({ needs }: { needs: Need[] }) {
  return (
    <>
      {needs.map((n) => (
        <div key={n.metric} className="quest-progress small">
          <span className={n.ok ? 'need ok' : 'need'}>{n.ok ? '✓' : '・'} {n.text} {n.have} / {n.target}</span>
          <div className="bar exp"><div style={{ width: `${Math.min(100, Math.round((n.have / n.target) * 100))}%` }} /></div>
        </div>
      ))}
    </>
  );
}

/** 總覽最上面的目標卡:志向(這一生)、評定(這幾天)、現在可以做的事,由遠到近三層。 */
export function GoalPanel() {
  const [data, setData] = useState<GoalsView | null>(null);
  const [at, setAt] = useState(0);
  useTick(30_000);
  const load = useCallback(async () => {
    try {
      setData(await api<GoalsView>('GET', '/api/goals'));
      setAt(Date.now());
    } catch {
      /* 目標卡讀不到就不顯示,不擋總覽 */
    }
  }, []);
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 60_000);
    return () => clearInterval(t);
  }, [load]);
  if (!data) return null;
  const a = data.ambition;
  const c = data.council;
  const left = Math.max(0, c.endsAt - data.serverTime - (Date.now() - at));
  return (
    <section className="panel">
      <h2>我的目標</h2>
      <div className="goal">
        <div className="quest-head">
          <span className="tag">這一生</span>
          {a ? <b>志向「{a.name}」{a.title ? ` · 人稱${a.title}` : ''}({a.claimed} / {a.total} 階)</b> : <b>還沒有立下志向</b>}
          <a href="#/ambition">{a ? (a.canClaim ? '可以立名了' : '看志向') : '去立志'}</a>
        </div>
        {a?.next && (
          <>
            <div className="small muted">下一階「{a.next.title}」還需要:</div>
            <Needs needs={a.next.needs} />
          </>
        )}
        {a && !a.next && <div className="small muted">這條路已經走到頂了。可以改立別的志向,立過的名都留著。</div>}
      </div>
      <div className="goal">
        <div className="quest-head">
          <span className="tag">這幾天</span>
          {c.term ? <b>{c.lord}交代的差事「{c.term.title}」({c.term.pledgeName})</b> : <b>{c.lord}的評定有 {c.proposals} 件差事等你挑</b>}
          <a href="#/council">{c.term ? (c.term.canReport ? '可以覆命了' : '看評定') : '去領命'}</a>
          <span className="muted small">這一期還有 {formatDuration(left)} · 器重 {c.favor}</span>
        </div>
        {c.term && c.term.status === 'active' && (
          <div className="quest-progress small">
            <span className="need">{c.term.progress} / {c.term.target}(目前{c.term.gradeNowName}等)<a href={`#/${c.term.link}`}> 去做</a></span>
            <div className="bar exp"><div style={{ width: `${Math.min(100, Math.round((c.term.progress / c.term.target) * 100))}%` }} /></div>
          </div>
        )}
        {c.term && c.term.status === 'done' && <div className="small muted">這一期已經覆命,等下一次評定。</div>}
        {c.unseen?.result && <div className="small">上一期「{c.unseen.title}」考核出來了:{c.unseen.result.gradeName}等。<a href="#/council">去看</a></div>}
      </div>
      {data.hints.length > 0 && (
        <div className="goal">
          <div className="quest-head"><span className="tag">現在</span><b>接下來可以做的事</b></div>
          <ul className="small feed">
            {data.hints.map((h) => (
              <li key={h.id}>{PEOPLE_HINTS.has(h.id) && <span className="tag boss">人物</span>} {h.text} <a href={h.link}>前往</a></li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** 志向:選一條路,分五階立名。 */
export function Ambition() {
  const { setChar } = useGame();
  const [data, setData] = useState<AmbitionView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const [done, setDone] = useState<{ title: string; reward: { gold: number; jade: number; fame: number } } | null>(null);
  const { run, busy, error } = useAction();
  useTick();
  const got = (v: AmbitionView) => {
    setData(v);
    setAt(Date.now());
    setErr(null);
  };
  const load = useCallback(async () => {
    try {
      got(await api<AmbitionView>('GET', '/api/ambition'));
    } catch (e) {
      setErr(e instanceof Error ? e.message : '讀取失敗');
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  if (err) return <div className="panel"><div className="error">{err}</div><button className="btn" onClick={() => void load()}>重試</button></div>;
  if (!data) return <div className="panel muted loading">讀取中…</div>;

  const choose = async (path: string) => {
    const r = await run(() => api<{ ambition: AmbitionView }>('POST', '/api/ambition/choose', { path }));
    if (r) got(r.ambition);
  };
  const claim = async () => {
    const r = await run(() => api<{ claimed: { title: string; reward: { gold: number; jade: number; fame: number } }; ambition: AmbitionView; character: CharacterView }>('POST', '/api/ambition/claim', {}));
    if (r) {
      got(r.ambition);
      setChar(r.character);
      setDone(r.claimed);
    }
  };
  const wait = data.switchAt ? Math.max(0, data.switchAt - data.serverTime - (Date.now() - at)) : 0;

  return (
    <div>
      <Scene kind="peak" title="志向" />
      <section className="panel">
        <details className="rules" open={!data.current}>
          <summary>志向是什麼?</summary>
          <div className="small muted">
          志向是你這名武將想成為什麼樣的人。選一條路,條件達成就可以回來「立名」:得到稱號與獎勵,而且每立一階,本行的評定差事賞賜多 {data.rules.councilBonusPerStage}%。
          條件都是照你現在的狀態算的,所以以前做過的事都算數。改志要隔 {data.rules.switchDays} 個遊戲日;每條路立過的名都留著,換回來不用重來。
          </div>
        </details>
        {error && <div className="error">{error}</div>}
        {done && <div className="result win"><span className="seal">名</span><div><div className="result-text">從今以後,人稱「{done.title}」</div><div className="small">獲得:金幣 {done.reward.gold} · 玉石 {done.reward.jade} · 名望 {done.reward.fame}</div></div></div>}
        {data.current && <div className="small">現在的志向:<b>{data.current.name}</b>{data.current.title && `(人稱${data.current.title})`};本行的評定差事賞賜 +{data.current.councilBonus}%。{wait > 0 && ` ${formatDuration(wait)} 後可以改志。`}</div>}
      </section>

      {data.paths.map((p) => {
        const mine = data.current?.id === p.id;
        return (
          <section key={p.id} className={mine ? 'panel path mine' : 'panel path'}>
            <div className="quest-head">
              <h2 style={{ margin: 0 }}>{p.name}</h2>
              {mine && <span className="tag boss">我的志向</span>}
              {p.title && <span className="tag">已立名:{p.title}</span>}
              {!mine && <button className={data.current ? 'btn' : 'btn primary'} disabled={busy || !data.canSwitch} onClick={() => void choose(p.id)}>{data.current ? '改立這個志向' : '立下這個志向'}</button>}
            </div>
            <div className="small say">「{p.motto}」</div>
            <div className="small muted">{p.description}</div>
            <div className="stage-track" aria-label="五階進度">
              {p.stages.map((s) => (
                <div key={s.stage} className={`stage-step${s.claimed ? ' done' : ''}${s.stage === p.claimed + 1 ? ' now' : ''}`}>
                  <span className={`stage-dot${s.claimed ? ' done' : ''}${s.stage === p.claimed + 1 ? ' now' : ''}`}>{s.claimed ? '✓' : s.stage}</span>
                  <span className="small">{s.title}</span>
                </div>
              ))}
            </div>
            <div className="quests">
              {p.stages.map((s) => {
                const isNext = s.stage === p.claimed + 1;
                return (
                  <div key={s.stage} className={`quest${s.claimed ? ' quest-claimed' : ''}${isNext && s.met ? ' quest-ready' : ''}`}>
                    <div className="quest-head">
                      <b>第 {s.stage} 階 · {s.title}</b>
                      <span className="tag">{s.claimed ? '已立名' : s.met ? '條件達成' : '未達成'}</span>
                      <span className="small muted">獎勵:金幣 {s.reward.gold} · 玉石 {s.reward.jade} · 名望 {s.reward.fame}</span>
                    </div>
                    {!s.claimed && (isNext || s.stage === p.claimed + 2) && <Needs needs={s.needs} />}
                    {!s.claimed && !isNext && s.stage !== p.claimed + 2 && <div className="small muted">{s.needs.map((n) => `${n.text} ${n.target}`).join(' · ')}</div>}
                    {mine && isNext && <div className="quest-actions"><button className={s.met ? 'btn primary glow' : 'btn'} disabled={busy || !s.met} onClick={() => void claim()}>{s.met ? `立名「${s.title}」` : '條件還沒達成'}</button></div>}
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
