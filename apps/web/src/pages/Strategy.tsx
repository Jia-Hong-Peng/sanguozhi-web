import { useCallback, useEffect, useState } from 'react';
import { PRIORITIES, PRIORITY_NAMES, type TargetPriority } from '@sgz/core';
import { api, type CharacterView } from '../api';
import type { MercsView, PartyBattleView } from '../api3';
import type { HallView, IntrigueView, WarsView, WarView } from '../api5';
import { Scene } from '../components/Art';
import { formatDuration, useAction, useGame, useTick } from '../game';

function useLoad<T>(url: string) {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const load = useCallback(async () => {
    try {
      setData(await api<T>('GET', url));
      setAt(Date.now());
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : '讀取失敗');
    }
  }, [url]);
  useEffect(() => {
    void load();
  }, [load]);
  return { data, setData, err, load, at };
}

const Fail = ({ err, load }: { err: string; load: () => void }) => (
  <div className="panel"><div className="error">{err}</div><button className="btn" onClick={load}>重試</button></div>
);

function GovBar({ gov, at, serverTime }: { gov: { current: number; max: number; msToNext: number | null }; at: number; serverTime: number }) {
  useTick();
  void serverTime;
  const remain = gov.msToNext === null ? null : gov.msToNext - (Date.now() - at);
  return (
    <span>
      行動力 <b>{gov.current} / {gov.max}</b>
      {remain !== null && <span className="muted small">(下一點 {formatDuration(Math.max(0, remain))})</span>}
    </span>
  );
}

/* ───────── 官府:仕官、官階、薪俸、內政 ───────── */
export function Hall() {
  const { setChar } = useGame();
  const { data, setData, err, load, at } = useLoad<HallView>('/api/hall');
  const { run, busy, error } = useAction();
  const [note, setNote] = useState<string | null>(null);
  const [donate, setDonate] = useState('1000');
  useTick();

  const act = async (url: string, body?: unknown, msg?: (r: any) => string) => {
    const r = await run(() => api<{ hall: HallView; character: CharacterView; result?: any; paid?: number }>('POST', url, body));
    if (r) {
      setData(r.hall);
      setChar(r.character);
      setNote(msg ? msg(r) : null);
    }
  };

  if (err) return <Fail err={err} load={() => void load()} />;
  if (!data) return <div className="panel muted loading">讀取中…</div>;
  const m = data.member;
  const city = data.city;
  const own = !!m && m.factionId === city.factionId;
  const salaryRemain = m ? m.salaryReadyAt - (data.serverTime + (Date.now() - at)) : 0;

  return (
    <div>
      <Scene kind="hall" title="官府" />
      <section className="panel">
        <div className="row" style={{ marginTop: 0 }}>
          <GovBar gov={data.gov} at={at} serverTime={data.serverTime} />
          <span className="muted small">內政、謀略與參戰都花行動力。</span>
        </div>
        {error && <div className="error">{error}</div>}
        {note && <div className="notice-travel">{note}</div>}
        {m ? (
          <>
            <h3>我的仕途</h3>
            <div>
              <span className="legend-dot" style={{ background: data.factions.find((f) => f.id === m.factionId)?.color }} />
              <b>{m.factionName}</b>(君主 {m.lord}) · 官階 <b>{m.rank}</b> · 貢獻 {m.contribution.toLocaleString()}
              {m.next && <span className="muted small">(升{m.next.name}需要 {m.next.contribution.toLocaleString()})</span>}
            </div>
            <div className="small muted">
              戰功:出征、擂台、關隘的勝利也會替{m.factionName}累積貢獻。官階特權:部將名額 +{m.perks.rosterBonus};在{m.factionName}的城池,商店、醫館與客棧折扣 {Math.round(m.perks.discountAtRank * 100)}%{m.perks.ownCity ? '(這座城正適用)' : ''}。
            </div>
            <div className="row">
              <span>薪俸 <b>{m.salary.toLocaleString()}</b> 金幣 / 天,由勢力府庫支付</span>
              <button className="btn primary" disabled={busy || !m.salaryAvailable} onClick={() => void act('/api/hall/salary', undefined, (r) => `領到薪俸 ${r.paid.toLocaleString()} 金幣。`)}>
                {m.salaryAvailable ? '領薪俸' : `${formatDuration(Math.max(0, salaryRemain))} 後可領`}
              </button>
              <button className="btn" disabled={busy} onClick={() => { if (window.confirm('離開勢力?貢獻會歸零,而且一陣子不能再仕官。')) void act('/api/hall/leave'); }}>辭官</button>
            </div>
          </>
        ) : (
          <>
            <h3>仕官</h3>
            <p className="small">你現在在 <b>{city.name}</b>,這裡屬於 <b>{city.factionName}</b>。仕官後就是這個勢力的一員,可以下內政指令、領薪俸、參戰,貢獻累積後升官階。</p>
            <div className="row">
              <button className="btn primary" disabled={busy || !data.canJoin} onClick={() => void act('/api/hall/join')}>在 {city.factionName} 仕官</button>
              {data.joinBlock && <span className="bad small">{data.joinBlock}</span>}
            </div>
          </>
        )}
      </section>

      <section className="panel">
        <h3 style={{ marginTop: 0 }}>{city.name}的內政 <span className="muted small">({city.factionName})</span></h3>
        <div className="statgrid">
          <div>兵力 <b>{city.troops.toLocaleString()}</b> / {city.troopCap.toLocaleString()}</div>
          <div>金 <b>{city.gold.toLocaleString()}</b></div>
          <div>糧 <b>{city.food.toLocaleString()}</b></div>
          <div>農業 {Math.round(city.agri)}</div>
          <div>商業 {Math.round(city.commerce)}</div>
          <div>技術 {Math.round(city.tech)}</div>
          <div>訓練 {Math.round(city.training)}</div>
          <div>城防 {Math.round(city.defense)}</div>
          <div>民忠 {Math.round(city.loyalty)}</div>
        </div>
        {!own ? (
          <div className="muted">{m ? '這不是你所屬勢力的城池,不能下內政指令。' : '仕官後才能下內政指令。'}</div>
        ) : (
          <table className="table">
            <tbody>
              {data.commands.map((c) => (
                <tr key={c.id}>
                  <td><b>{c.name}</b><div className="small muted">{c.hint}</div></td>
                  <td className="small">
                    {c.id === 'donate' ? '' : c.id === 'draft' ? `預計募兵 ${c.preview.toLocaleString()}(花城裡 ${c.cost.toLocaleString()} 金)` : `預計 +${c.preview}`}
                  </td>
                  <td>
                    {c.id === 'donate' ? (
                      <span className="row" style={{ margin: 0 }}>
                        <input className="num" value={donate} onChange={(e) => setDonate(e.target.value)} aria-label="捐獻金額" />
                        <button className="btn" disabled={busy} onClick={() => void act('/api/hall/command', { command: 'donate', amount: Number(donate) }, (r) => `捐出 ${r.result.gold.toLocaleString()} 金幣,民忠 +${r.result.loyalty},貢獻 +${r.result.contribution}。`)}>捐獻</button>
                      </span>
                    ) : (
                      <button className="btn primary" disabled={busy || data.gov.current < 1} onClick={() => void act('/api/hall/command', { command: c.id }, (r) => `${c.name}完成,貢獻 +${r.result.contribution}。`)}>
                        執行(1 點)
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="panel">
        <h3 style={{ marginTop: 0 }}>天下的勢力</h3>
        <table className="table">
          <thead><tr><th>勢力</th><th>君主</th><th>城池</th><th>主張</th></tr></thead>
          <tbody>
            {data.factions.map((f) => (
              <tr key={f.id}>
                <td><span className="legend-dot" style={{ background: f.color }} /><b>{f.name}</b></td>
                <td>{f.lord}</td>
                <td>{f.cities}</td>
                <td className="small muted">{f.motto}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

/* ───────── 軍務:戰爭 ───────── */
export function WarRoom() {
  const { char, setChar } = useGame();
  const { data, setData, err, load, at } = useLoad<WarsView>('/api/wars');
  const mercs = useLoad<MercsView>('/api/mercenaries');
  const [picked, setPicked] = useState<string[]>([]);
  const [priority, setPriority] = useState<TargetPriority>('weakest');
  const [from, setFrom] = useState('');
  const [target, setTarget] = useState('');
  const { run, busy, error } = useAction();
  const [note, setNote] = useState<string | null>(null);
  useTick();

  const declare = async () => {
    const r = await run(() => api<WarsView>('POST', '/api/wars/declare', { from, target }));
    if (r) {
      setData(r);
      setNote('進軍的命令已經下達。');
    }
  };
  const fight = async (w: WarView) => {
    const r = await run(() => api<{ battle: PartyBattleView; war: WarsView; character: CharacterView }>('POST', `/api/wars/${w.id}/fight`, { mercIds: picked, priority }));
    if (r) {
      setData(r.war);
      setChar(r.character, true);
      window.location.hash = `#/battle/${r.battle.id}`;
    }
  };

  if (err) return <Fail err={err} load={() => void load()} />;
  if (!data) return <div className="panel muted loading">讀取中…</div>;
  const now = data.serverTime + (Date.now() - at);
  const opt = data.options.find((o) => o.from === from);
  const roster = mercs.data?.roster ?? [];

  return (
    <div>
      <Scene kind="arena" title="軍務" />
      <section className="panel">
        <div className="row" style={{ marginTop: 0 }}>
          <GovBar gov={char.gov} at={at} serverTime={data.serverTime} />
          <span className="muted small">參戰一次 {data.rules.fightPoints} 點;贏一場替自己的一方 +{Math.round(data.rules.bonusPerWin * 100)}% 戰力(上限 {Math.round(data.rules.bonusCap * 100)}%),每場戰爭最多 {data.rules.maxFights} 次。</span>
        </div>
        {error && <div className="error">{error}</div>}
        {note && <div className="notice-travel">{note}</div>}
        <div className="row">
          <label className="inline">你的攻擊優先
            <select value={priority} onChange={(e) => setPriority(e.target.value as TargetPriority)}>
              {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_NAMES[p]}</option>)}
            </select>
          </label>
        </div>
        {roster.length > 0 && (
          <div className="row">
            <span className="small">帶部將:</span>
            {roster.map((m) => (
              <label key={m.id} className="inline small">
                <input type="checkbox" checked={picked.includes(m.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, m.id].slice(0, 4) : picked.filter((x) => x !== m.id))} />
                {m.name} Lv.{m.level}
              </label>
            ))}
          </div>
        )}

        <h3>進行中的戰事</h3>
        {data.pending.length === 0 && <div className="muted">目前天下太平。</div>}
        {data.pending.map((w) => (
          <div key={w.id} className="war-card">
            <div>
              <span className="legend-dot" style={{ background: w.attacker.color }} /><b>{w.attacker.name}</b> 出兵 {w.troops.toLocaleString()},
              從 {w.fromName} 攻 <span className="legend-dot" style={{ background: w.defender.color }} /><b>{w.defender.name}</b> 的 <b>{w.targetName}</b>
            </div>
            <div className="small">
              開戰還有 <b>{formatDuration(Math.max(0, w.resolvesAt - now))}</b> · 進攻方加成 +{Math.round(w.atkBonus * 100)}% · 守方加成 +{Math.round(w.defBonus * 100)}%
            </div>
            {w.mySide ? (
              <div className="row">
                <span className="small">你在<b>{w.mySide === 'attacker' ? '進攻方' : '守方'}</b>,已參戰 {w.myFights} / {data.rules.maxFights} 次(贏 {w.myWins})</span>
                <button className="btn primary" disabled={busy || w.myFights >= data.rules.maxFights || char.gov.current < data.rules.fightPoints} onClick={() => void fight(w)}>
                  {w.mySide === 'attacker' ? '攻城' : '守城'}
                </button>
              </div>
            ) : (
              <div className="muted small">你不屬於交戰的任何一方,只能旁觀。</div>
            )}
          </div>
        ))}

        <h3>發起進軍</h3>
        {!data.canDeclare ? (
          <div className="muted small">要官階到「{['士卒', '伍長', '什長', '都伯', '校尉', '將軍', '大將軍'][data.rules.declareRank]}」以上才能發起進軍(先到官府仕官、累積貢獻)。</div>
        ) : data.options.length === 0 ? (
          <div className="muted">你的勢力沒有相鄰的敵城。</div>
        ) : (
          <div className="row">
            <label className="inline">從<select value={from} onChange={(e) => { setFrom(e.target.value); setTarget(''); }}>
              <option value="">選擇出兵的城</option>
              {data.options.map((o) => <option key={o.from} value={o.from}>{o.fromName}(兵 {o.troops.toLocaleString()})</option>)}
            </select></label>
            <label className="inline">攻<select value={target} onChange={(e) => setTarget(e.target.value)} disabled={!opt}>
              <option value="">選擇目標</option>
              {opt?.targets.map((t) => <option key={t.id} value={t.id}>{t.name}({t.faction})</option>)}
            </select></label>
            <button className="btn primary" disabled={busy || !from || !target} onClick={() => void declare()}>出兵</button>
            <span className="muted small">來源城至少 {data.rules.minTroops.toLocaleString()} 兵;派出約六成,打完要休整。</span>
          </div>
        )}

        <h3>最近的戰事</h3>
        {data.recent.length === 0 && <div className="muted">還沒有戰事結束。</div>}
        <ul className="small">
          {data.recent.map((w) => (
            <li key={w.id}>
              {w.attacker.name} → {w.defender.name} {w.targetName}:
              {w.result?.cancelled ? '取消(目標已易主)' : w.result?.attackerWins ? <b className="good">進攻方奪城</b> : <b>守方守住</b>}
              {w.result && !w.result.cancelled && <span className="muted">(攻 {w.result.attackerPower?.toLocaleString()} 對 守 {w.result.defenderPower?.toLocaleString()})</span>}
              {w.myFights > 0 && <span className="muted"> · 你參戰 {w.myFights} 次</span>}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/* ───────── 謀略與挖角 ───────── */
export function Intrigue() {
  const { setChar } = useGame();
  const { data, setData, err, load, at } = useLoad<IntrigueView>('/api/intrigue');
  const { run, busy, error } = useAction();
  const [note, setNote] = useState<string | null>(null);
  useTick();

  const act = async (url: string, body: unknown, msg: (o: any) => string) => {
    const r = await run(() => api<{ outcome?: any; view: IntrigueView; character: CharacterView }>('POST', url, body));
    if (r) {
      setData(r.view);
      setChar(r.character);
      setNote(msg(r.outcome));
    }
  };

  if (err) return <Fail err={err} load={() => void load()} />;
  if (!data) return <div className="panel muted loading">讀取中…</div>;
  const now = data.serverTime + (Date.now() - at);

  return (
    <div>
      <Scene kind="tavern" title="謀略" />
      <section className="panel">
        <div className="row" style={{ marginTop: 0 }}>
          <GovBar gov={data.gov} at={at} serverTime={data.serverTime} />
          <span className="muted small">謀略每次花 {data.points} 點與 {data.gold.toLocaleString()} 金幣;失手會受傷。成功得到貢獻。</span>
        </div>
        {error && <div className="error">{error}</div>}
        {note && <div className="notice-travel">{note}</div>}

        <h3>對敵城施展謀略</h3>
        {!data.member && <div className="muted">要先到官府仕官才能用謀略。</div>}
        {data.targets.length === 0 && <div className="muted">你所在與相鄰的城都是自己人的,沒有可以下手的目標。</div>}
        <table className="table">
          <tbody>
            {data.targets.map((t) => (
              <tr key={t.id}>
                <td><b>{t.name}</b><div className="small muted">{t.faction} · 成功率約 {t.chance}%</div></td>
                <td>
                  <div className="row" style={{ margin: 0 }}>
                    {data.kinds.map((k) => {
                      const cd = t.cooldowns[k.id];
                      const wait = cd ? cd - now : 0;
                      return (
                        <button key={k.id} className="btn" title={k.hint} disabled={busy || !data.member || data.gov.current < data.points || wait > 0}
                          onClick={() => void act('/api/intrigue/scheme', { kind: k.id, cityId: t.id }, (o) => (o.success ? `${o.target}:${k.name}成功!` : `${o.target}:${k.name}失手,被守軍抓住,吃了點苦頭。`))}>
                          {k.name}{wait > 0 ? `(${formatDuration(wait)})` : ''}
                        </button>
                      );
                    })}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="muted small">{data.kinds.map((k) => `${k.name}:${k.hint}`).join(' ')}</div>

        <h3>這座城的人才(挖角)</h3>
        {data.officers.length === 0 && <div className="muted">這座城現在沒有可以延攬的武將。去別的城看看。</div>}
        <table className="table">
          <tbody>
            {data.officers.map((o) => (
              <tr key={o.id}>
                <td><b>{o.name}</b> <span className="tag">{o.roleName}</span> <span className="tag">資質 {o.gradeName}</span> <span className="muted">Lv.{o.level}</span><div className="small muted">{o.note}</div></td>
                <td className="small">禮金 {o.cost.toLocaleString()} · 成功率約 {o.chance}%<div className="muted">失敗退回一半禮金。加入時等級最高到你的等級({o.joinLevel})。</div></td>
                <td>
                  <button className="btn primary" disabled={busy || data.gov.current < 2} onClick={() => void act('/api/intrigue/poach', { officerId: o.id }, (r) => (r.success ? `${r.name}答應加入你的麾下!` : `${r.name}婉拒了你,損失 ${r.lost.toLocaleString()} 金幣。`))}>
                    延攬(2 點)
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
