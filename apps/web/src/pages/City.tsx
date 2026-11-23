import { useCallback, useEffect, useState } from 'react';
import { api, type CharacterView } from '../api';
import type { ActivityReward, CityView, ClaimedReward } from '../api7';
import { Scene } from '../components/Art';
import { formatDuration, useAction, useGame, useTick } from '../game';

const rewardText = (r: ActivityReward): string => {
  const out: string[] = [];
  if (r.exp) out.push(`經驗 +${r.exp}`);
  if (r.gold) out.push(`金幣 +${r.gold}`);
  if (r.heal) out.push(`生命 +${r.heal}`);
  if (r.contribution) out.push(`功勳 +${r.contribution}`);
  if (r.defense) out.push(`城防 +${Math.round(r.defense * 10) / 10}`);
  if (r.intel) out.push('相鄰城池的情報');
  return out.join(' · ') || '—';
};

const claimText = (r: ClaimedReward): string => {
  const out: string[] = [];
  if (r.exp) out.push(`經驗 +${r.exp}`);
  if (r.gold) out.push(`金幣 +${r.gold}`);
  if (r.heal) out.push(`生命 +${r.heal}`);
  if (r.contribution) out.push(`功勳 +${r.contribution}`);
  if (r.defense) out.push(`城防 +${r.defense}`);
  if (r.intel) out.push(`取得情報:${r.intel}`);
  return out.join(' · ') || '沒有特別的收穫';
};

/** 城中:同城的武將、這座城的狀況,以及安排自己這段時間要做什麼。 */
export function City() {
  const { setChar } = useGame();
  const [data, setData] = useState<CityView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const [kind, setKind] = useState('drill');
  const [hours, setHours] = useState(2);
  const [got, setGot] = useState<ClaimedReward | null>(null);
  const [filter, setFilter] = useState<'all' | 'player' | 'npc'>('all');
  const { run, busy, error } = useAction();
  useTick();

  const load = useCallback(async () => {
    try {
      setData(await api<CityView>('GET', '/api/city'));
      setAt(Date.now());
      setErr(null);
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
  if (!data) return <div className="panel muted">讀取中…</div>;

  const now = data.serverTime + (Date.now() - at);
  const act = data.me.activity;
  const remain = act ? act.endsAt - now : 0;
  const pct = act ? Math.min(100, Math.max(0, Math.round(((now - act.startedAt) / Math.max(1, act.endsAt - act.startedAt)) * 100))) : 0;
  const finished = !!act && remain <= 0;
  const shown = data.roster.filter((x) => (filter === 'all' ? true : filter === 'npc' ? x.npc : !x.npc));
  const players = data.roster.filter((x) => !x.npc).length;

  const apply = (r: { city: CityView; character: CharacterView; reward?: ClaimedReward } | undefined | null | void) => {
    if (!r) return;
    setData(r.city);
    setAt(Date.now());
    setChar(r.character);
    setGot(r.reward ?? null);
  };
  const claim = async () => apply(await run(() => api<{ city: CityView; character: CharacterView; reward: ClaimedReward }>('POST', '/api/city/activity/claim', {})));
  const cancel = async () => {
    if (!window.confirm('取消這件事?已經花的時間不會有任何獎勵。')) return;
    apply(await run(() => api<{ city: CityView; character: CharacterView }>('POST', '/api/city/activity/cancel', {})));
  };

  const sel = data.activities.find((a) => a.id === kind);
  const durations = data.durations.filter((d) => d.hours >= (sel?.minHours ?? 0));
  const hoursOk = durations.some((d) => d.hours === hours) ? hours : durations[0]?.hours ?? 1;

  return (
    <div>
      <Scene kind="gate" title={`${data.city.name}`} />
      <section className="panel">
        <div className="row" style={{ marginTop: 0 }}>
          <span className="faction-dot" style={{ background: data.city.faction.color }} />
          <b>{data.city.name}</b>
          <span className="muted small">{data.city.faction.name}{data.city.own ? ' · 你的勢力' : ''}</span>
          <span className="muted small">守軍 {data.city.troops.toLocaleString()} · 民心 {data.city.loyalty} · 城防 {data.city.defense}</span>
        </div>
        <p className="muted small">{data.city.description}</p>
        {data.heading > 0 && <div className="small muted">有 {data.heading} 位武將正在趕來這座城。</div>}
        <div className="row small">
          <a className="btn" href="#/hall">官府</a>
          <a className="btn" href="#/tavern">酒館</a>
          <a className="btn" href="#/arena">比武擂台</a>
          <a className="btn" href="#/intrigue">謀略</a>
        </div>
      </section>

      <section className="panel">
        <h2>我的安排</h2>
        {error && <div className="error">{error}</div>}
        {got && <div className="notice-travel small">回報完成:{got.name} — {claimText(got)}</div>}
        {data.traveling ? (
          <div className="muted">旅途中,抵達後才能安排行程。</div>
        ) : act ? (
          <div>
            <div>
              正在 <b>{act.name}</b>({act.hours} 小時)
              {finished ? <b className="good"> — 做完了!</b> : <span className="muted"> — 還要 {formatDuration(remain)}</span>}
            </div>
            <div className="bar exp" style={{ margin: '8px 0', height: 10 }}><div style={{ width: `${pct}%` }} /></div>
            <div className="row" style={{ marginTop: 0 }}>
              <button className="btn primary" disabled={busy || !finished} onClick={() => void claim()}>回報領賞</button>
              <button className="btn" disabled={busy} onClick={() => void cancel()}>取消</button>
            </div>
          </div>
        ) : (
          <div>
            <div className="act-grid">
              {data.activities.map((a) => (
                <button key={a.id} type="button" className={`act-card${kind === a.id ? ' on' : ''}${a.block ? ' off' : ''}`} onClick={() => setKind(a.id)}>
                  <b>{a.name}</b>
                  <span className="small muted">{a.hint}</span>
                  {a.block && <span className="small bad">{a.block}</span>}
                </button>
              ))}
            </div>
            {sel && (
              <div className="row">
                <span>時間:</span>
                {durations.map((d) => (
                  <label key={d.hours} className="radio">
                    <input type="radio" name="dur" checked={hoursOk === d.hours} onChange={() => setHours(d.hours)} /> {d.hours} 小時
                    <span className="muted small">({formatDuration(d.ms)})</span>
                  </label>
                ))}
              </div>
            )}
            {sel && <div className="small">預期收穫:<b>{rewardText(sel.preview[String(hoursOk)] as ActivityReward)}</b></div>}
            <div className="row">
              <button className="btn primary" disabled={busy || !sel || !!sel.block} onClick={() => void run(() => api<{ city: CityView; character: CharacterView }>('POST', '/api/city/activity', { kind, hours: hoursOk })).then(apply)}>
                就這麼辦
              </button>
              <span className="muted small">一次只能安排一件事;出發旅行會取消目前的安排。</span>
            </div>
          </div>
        )}
      </section>

      <section className="panel">
        <div className="row" style={{ marginTop: 0 }}>
          <h2 style={{ margin: 0 }}>同城武將({data.roster.length})</h2>
          <span className="muted small">玩家 {players} · 江湖客 {data.roster.length - players}</span>
          <span style={{ flex: 1 }} />
          {(['all', 'player', 'npc'] as const).map((f) => (
            <button key={f} className={filter === f ? 'btn primary' : 'btn'} onClick={() => setFilter(f)}>{f === 'all' ? '全部' : f === 'player' ? '玩家' : '江湖客'}</button>
          ))}
        </div>
        <table className="table">
          <thead><tr><th>武將</th><th>等級</th><th>職業</th><th>勢力</th><th>公會</th><th>現在</th></tr></thead>
          <tbody>
            {shown.map((x) => (
              <tr key={x.id} className={x.me ? 'me-row' : ''}>
                <td><b>{x.name}</b>{x.me && <span className="tag">我</span>}{x.npc && <span className="tag">江湖客</span>}</td>
                <td>{x.level}</td>
                <td>{x.className ?? '—'}</td>
                <td>{x.faction ? `${x.faction} ${x.rank}` : '—'}</td>
                <td>{x.guild ?? '—'}</td>
                <td className="small">
                  {x.doing}
                  {x.busyUntil && <span className="muted"> · 還要 {formatDuration(x.busyUntil - now)}</span>}
                </td>
              </tr>
            ))}
            {shown.length === 0 && <tr><td colSpan={6} className="muted">這裡現在沒有人。</td></tr>}
          </tbody>
        </table>
      </section>

      {data.officers.length > 0 && (
        <section className="panel">
          <h2>在野名士</h2>
          <p className="muted small">這幾位名士目前在城裡,可以到「謀略」嘗試延攬。</p>
          <ul className="small">
            {data.officers.map((o) => <li key={o.id}><b>{o.name}</b> · {o.roleName} · Lv.{o.level} · {o.note}</li>)}
          </ul>
          <a className="btn" href="#/intrigue">前往謀略</a>
        </section>
      )}
    </div>
  );
}
