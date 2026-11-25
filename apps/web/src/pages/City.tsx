import { useCallback, useEffect, useState } from 'react';
import { api, type CharacterView } from '../api';
import type { ActivityReward, CityView, ClaimedReward } from '../api7';
import { encounterRewardText, type EncounterView } from '../api10';
import { Scene } from '../components/Art';
import { Care } from '../components/Care';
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
  if (r.companion) out.push(`結伴加成 +${r.companion}%`);
  if (r.consult) out.push(`向${r.consult}請教,經驗提高`);
  if (r.bondName) out.push(`與${r.bondName}的交情 +${r.bondGain}`);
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
  const [met, setMet] = useState<EncounterView | null>(null);
  const [filter, setFilter] = useState<'all' | 'player' | 'npc' | 'figure'>('all');
  const [chat, setChat] = useState('');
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
    const t = setInterval(() => void load(), 10_000);
    return () => clearInterval(t);
  }, [load]);

  if (err) return <div className="panel"><div className="error">{err}</div><button className="btn" onClick={() => void load()}>重試</button></div>;
  if (!data) return <div className="panel muted loading">讀取中…</div>;

  const now = data.serverTime + (Date.now() - at);
  const act = data.me.activity;
  const remain = act ? act.endsAt - now : 0;
  const pct = act ? Math.min(100, Math.max(0, Math.round(((now - act.startedAt) / Math.max(1, act.endsAt - act.startedAt)) * 100))) : 0;
  const finished = !!act && remain <= 0;
  const shown = data.roster.filter((x) => (filter === 'all' ? true : filter === 'npc' ? x.npc : filter === 'figure' ? x.figure : !x.npc && !x.figure));
  const players = data.roster.filter((x) => !x.npc && !x.figure).length;
  const legends = data.roster.filter((x) => x.figure).length;

  const apply = (r: { city: CityView; character: CharacterView; reward?: ClaimedReward; encounter?: EncounterView | null } | undefined | null | void) => {
    if (!r) return;
    setData(r.city);
    setAt(Date.now());
    setChar(r.character);
    setGot(r.reward ?? null);
    setMet(r.encounter ?? null);
  };
  /** 聊天、結伴這類「回傳最新城內畫面」的動作 */
  const post = async (path: string, body: unknown) => {
    const v = await run(() => api<CityView>('POST', path, body));
    if (v) {
      setData(v);
      setAt(Date.now());
    }
    return !!v;
  };
  const say = async () => {
    const text = chat.trim();
    if (!text) return;
    if (await post('/api/city/chat', { text })) setChat('');
  };
  const spar = async (target: string) => {
    const r = await run(() => api<{ battleId: string; city: CityView; character: CharacterView }>('POST', '/api/city/spar', { target }));
    if (r) {
      setChar(r.character, true);
      window.location.hash = `#/battle/${r.battleId}`;
    }
  };
  const partner = data.companion?.partner ?? null;
  const sparLeft = data.spar?.left ?? 0;
  const claim = async () => apply(await run(() => api<{ city: CityView; character: CharacterView; reward: ClaimedReward; encounter: EncounterView | null }>('POST', '/api/city/activity/claim', {})));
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

      <Care />

      <section className="panel">
        <h2>我的安排</h2>
        {error && <div className="error">{error}</div>}
        {got && <div className="notice-travel small">回報完成:{got.name} — {claimText(got)}</div>}
        {met && (
          <div className="notice-travel small">
            <b>見聞:{met.title}</b>
            <div>{met.text}</div>
            {encounterRewardText(met.reward) && <div className="good">{encounterRewardText(met.reward)}</div>}
          </div>
        )}
        {data.consult && !act && <div className="small good">{data.consult.name}在這座城。你們已經相識,在這裡閉關練武的經驗 +{Math.round(data.consult.bonus * 100)}%。</div>}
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
          <span className="muted small">玩家 {players} · 江湖客 {data.roster.length - players - legends} · 歷史人物 {legends}</span>
          <span style={{ flex: 1 }} />
          {(['all', 'player', 'npc', 'figure'] as const).map((f) => (
            <button key={f} className={filter === f ? 'btn primary' : 'btn'} onClick={() => setFilter(f)}>{f === 'all' ? '全部' : f === 'player' ? '玩家' : f === 'npc' ? '江湖客' : '歷史人物'}</button>
          ))}
        </div>
        <table className="table">
          <thead><tr><th>武將</th><th>等級</th><th>職業</th><th>勢力</th><th>小隊</th><th>現在</th><th>互動</th></tr></thead>
          <tbody>
            {shown.map((x) => {
              const wait = data.spar?.cooldowns[x.id] ?? 0;
              const isPartner = partner?.id === x.id;
              const invited = data.companion?.sent.includes(x.id) ?? false;
              return (
              <tr key={x.id} className={x.me ? 'me-row' : ''}>
                <td>
                  <b>{x.name}</b>{x.me && <span className="tag">我</span>}{x.npc && <span className="tag">江湖客</span>}{x.figure && <span className="tag boss">名將</span>}{x.bond && x.bond.tier >= 1 && <span className="tag">{x.bond.tierName}</span>}{x.courtesy && <span className="muted small"> 字{x.courtesy}</span>}{isPartner && <span className="tag boss">伴侶</span>}
                  {x.says && <div className="small muted say">「{x.says}」</div>}
                  {x.bond && (
                    <div className="small">
                      {x.bond.gate
                        ? <span className="bad">名望要 {x.bond.gate.need.toLocaleString()} 才會把你放在眼裡(現在 {x.bond.gate.have.toLocaleString()})</span>
                        : <span className="muted">交情 {x.bond.points}{x.bond.nextAt !== null && ` / ${x.bond.nextAt}`}{x.bond.sameFaction && ' · 同勢力'}</span>}
                    </div>
                  )}
                </td>
                <td>{x.level}</td>
                <td>{x.className ?? '—'}</td>
                <td>{x.faction ? `${x.faction} ${x.rank}` : '—'}</td>
                <td>{x.guild ?? '—'}</td>
                <td className="small">
                  {x.doing}
                  {x.busyUntil && <span className="muted"> · 還要 {formatDuration(x.busyUntil - now)}</span>}
                </td>
                <td>
                  {!x.me && (
                    <div className="row" style={{ marginTop: 0, gap: 6 }}>
                      <button className="btn" disabled={busy || sparLeft < 1 || wait > 0} title={sparLeft < 1 ? '今天的切磋次數用完了' : wait > 0 ? `還要 ${formatDuration(wait)}` : '友好比試,不會受傷'} onClick={() => void spar(x.npc ? `npc:${x.name}` : x.id)}>
                        {wait > 0 ? `切磋(${formatDuration(wait)})` : '切磋'}
                      </button>
                      {x.figure && <a className="btn" href="#/bonds" title="到名將錄登門拜訪:敘談、請益或贈禮">拜訪</a>}
                      {!x.npc && !x.figure && !isPartner && (
                        <button className="btn" disabled={busy || !!partner || invited} title={partner ? '你已經有伴侶了' : invited ? '已送出邀請' : `結伴後同城時行程獎勵 +${data.companion?.bonusPct ?? 0}%`} onClick={() => void post('/api/city/companion/invite', { targetId: x.id })}>
                          {invited ? '已邀請' : '結伴'}
                        </button>
                      )}
                    </div>
                  )}
                </td>
              </tr>
              );
            })}
            {shown.length === 0 && <tr><td colSpan={7} className="muted">這裡現在沒有人。</td></tr>}
          </tbody>
        </table>
      </section>

      {data.storyOffers.length > 0 && (
        <section className="panel">
          <h2>名將的請託</h2>
          {data.storyOffers.map((o) => (
            <div key={o.id} className="quest">
              <div className="quest-head"><b>{o.title}</b><span className="muted small">{o.giver} · 需要等級 {o.levelReq}</span></div>
              <div className="small say">「{o.brief}」</div>
              <div className="small">目標:{o.goal}</div>
              <div className="row" style={{ marginTop: 4 }}>
                <button className="btn primary" disabled={busy || !o.ok} title={o.ok ? '' : `需要等級 ${o.levelReq}`} onClick={() => void run(() => api('POST', `/api/story/${o.id}/accept`, {})).then((r) => r && void load())}>接受</button>
                <a className="btn" href="#/story">劇情任務</a>
              </div>
            </div>
          ))}
        </section>
      )}

      <section className="panel">
        <div className="row" style={{ marginTop: 0 }}>
          <h2 style={{ margin: 0 }}>見聞</h2>
          <span className="muted small">做完行程、切磋、抵達一座城時,偶爾會遇到一些事。今天還可能遇到 {data.encounters?.left ?? 0} 件。</span>
          <span style={{ flex: 1 }} />
          <a className="btn" href="#/bonds">名將錄</a>
        </div>
        <ul className="small trail-list">
          {(data.encounters?.recent ?? []).map((e, i) => (
            <li key={`${e.at}-${i}`}>
              <b>{e.title}</b><span className="muted"> · {e.cityName}</span>
              <div>{e.text}</div>
              {encounterRewardText(e.reward) && <div className="good">{encounterRewardText(e.reward)}</div>}
            </li>
          ))}
          {(data.encounters?.recent ?? []).length === 0 && <li className="muted">還沒有遇到什麼事。</li>}
        </ul>
        {data.chronicle.length > 0 && (
          <>
            <h3>本城紀事</h3>
            <ul className="small trail-list">
              {data.chronicle.map((c) => <li key={c.id}><span className="muted">{c.year} 年 {c.month} 月</span> · {c.text}</li>)}
            </ul>
          </>
        )}
      </section>

      <section className="panel">
        <h2>最近進出</h2>
        <ul className="small trail-list">
          {data.traffic.map((t) => (
            <li key={t.id}>
              <b>{t.who}</b>{t.from === data.city.id ? ` 離開了 ${t.fromName},前往 ${t.toName}` : ` 從 ${t.fromName} 趕來${t.arrived ? '(已到)' : '(還在路上)'}`}
            </li>
          ))}
          {data.traffic.length === 0 && <li className="muted">最近沒有人進出這座城。</li>}
        </ul>
        {data.isHome && <div className="small muted">這裡是你的家,靜養的效果更好。</div>}
      </section>

      <section className="panel">
        <h2>結伴與切磋</h2>
        {partner ? (
          <div className="row" style={{ marginTop: 0 }}>
            <span>伴侶:<b>{partner.name}</b>(Lv.{partner.level})</span>
            <span className={partner.together ? 'good small' : 'muted small'}>{partner.together ? `在同一座城,行程獎勵 +${data.companion?.bonusPct}%` : '不在這座城,沒有加成'}</span>
            <button className="btn" disabled={busy} onClick={() => window.confirm('解除結伴?') && void post('/api/city/companion/dissolve', {})}>解除</button>
          </div>
        ) : (
          <div className="muted small">還沒有伴侶。在名冊上對同城的玩家按「結伴」,對方同意後,兩人在同一座城時,行程獎勵 +{data.companion?.bonusPct ?? 0}%。</div>
        )}
        {(data.companion?.incoming ?? []).map((i) => (
          <div key={i.fromId} className="row">
            <span><b>{i.name}</b>(Lv.{i.level})邀請你結伴</span>
            <button className="btn primary" disabled={busy || !!partner} onClick={() => void post('/api/city/companion/respond', { fromId: i.fromId, accept: true })}>接受</button>
            <button className="btn" disabled={busy} onClick={() => void post('/api/city/companion/respond', { fromId: i.fromId, accept: false })}>婉拒</button>
          </div>
        ))}
        <h3>切磋紀錄</h3>
        <div className="muted small">今天還能切磋 {sparLeft} 次。切磋不會受傷,只有發起的人得到一點經驗;同一位對手要隔一陣子才能再比。</div>
        <ul className="small">
          {(data.spar?.history ?? []).map((h) => (
            <li key={h.id}>
              {h.initiated ? '你找' : ''}<b>{h.opponent}</b>{h.initiated ? '切磋' : '找你切磋'}:{h.won ? <b className="good">勝</b> : <b className="bad">敗</b>}
              {h.battleId && <> · <a href={`#/battle/${h.battleId}`}>戰報</a></>}
            </li>
          ))}
          {(data.spar?.history ?? []).length === 0 && <li className="muted">還沒有。</li>}
        </ul>
      </section>

      <section className="panel">
        <h2>城內聊天</h2>
        <div className="chat-box">
          {data.chat.map((m) => (
            <div key={m.id} className={m.me ? 'chat-line me' : 'chat-line'}>
              <b>{m.name}</b>:{m.text}
            </div>
          ))}
          {data.chat.length === 0 && <div className="muted small">這座城很安靜。說句話吧。</div>}
        </div>
        <form className="row" onSubmit={(e) => { e.preventDefault(); void say(); }}>
          <input className="chat-input" value={chat} maxLength={80} disabled={data.traveling} placeholder={data.traveling ? '旅途中' : '對同城的人說點什麼(80 字內)'} onChange={(e) => setChat(e.target.value)} />
          <button className="btn primary" disabled={busy || !chat.trim() || data.traveling}>送出</button>
        </form>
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
