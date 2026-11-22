import { useCallback, useEffect, useState } from 'react';
import { api, type CharacterView } from '../api';
import type { GuildWarReportView, GuildWarView } from '../api6';
import { Scene } from '../components/Art';
import { formatDuration, useAction, useGame, useTick } from '../game';
import { PartyReport } from './PartyReport';

const when = (t: number) => new Date(t).toLocaleString('zh-TW', { hour12: false });

/** 公會戰:設定戰隊、挑戰其他公會(含 NPC 公會)。成員用「現在」的裝備、技能與戰術出戰。 */
export function GuildWar() {
  const { setChar } = useGame();
  const [data, setData] = useState<GuildWarView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const { run, busy, error } = useAction();
  useTick();

  const load = useCallback(async () => {
    try {
      const v = await api<GuildWarView>('GET', '/api/guild/war');
      setData(v);
      setPicked(v.team.map((t) => t.id));
      setAt(Date.now());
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
  if (!data.inGuild) {
    return (
      <div>
        <Scene kind="arena" title="公會戰" />
        <section className="panel"><div className="muted">你還沒有加入公會。到「公會」加入或創立一個,就能參加公會戰。</div><a className="btn" href="#/guild">前往公會</a></section>
      </div>
    );
  }

  const now = data.serverTime + (Date.now() - at);
  const readyIn = data.guild ? data.guild.readyAt - now : 0;
  const save = async () => {
    const r = await run(() => api<GuildWarView>('POST', '/api/guild/war/team', { memberIds: picked }));
    if (r) {
      setData(r);
      setPicked(r.team.map((t) => t.id));
      setAt(Date.now());
    }
  };
  const challenge = async (guildId: string) => {
    const r = await run(() => api<{ id: string; view: GuildWarView; character: CharacterView }>('POST', '/api/guild/war/challenge', { guildId }));
    if (r) {
      setChar(r.character);
      window.location.hash = `#/guildwar/${r.id}`;
    }
  };
  const dirty = JSON.stringify([...picked].sort()) !== JSON.stringify(data.team.map((t) => t.id).sort());

  return (
    <div>
      <Scene kind="arena" title="公會戰" />
      <section className="panel">
        <div className="row" style={{ marginTop: 0 }}>
          <span><b>{data.guild?.name}</b> 戰績 <b>{data.guild?.wins}</b> 勝 {data.guild?.losses} 敗</span>
          <span className="muted small">{readyIn > 0 ? `休整中,${formatDuration(readyIn)} 後可再挑戰` : '可以挑戰'}</span>
        </div>
        <p className="muted small">
          雙方各派最多 {data.rules.teamMax} 人的戰隊打一場隊伍戰,成員用<b>現在的裝備、職業、技能與戰術</b>出戰,不需要在線。
          勝方的真人出戰者得到 {data.rules.goldFights} 場出征的金幣與 {data.rules.fame} 點名聲(同一組對手 {data.rules.rewardCooldownHours} 小時內只有第一場有獎勵)。
          被挑戰的公會有 {data.rules.shieldHours} 小時保護期。
        </p>
        {error && <div className="error">{error}</div>}

        <h3>我的戰隊({data.team.length} / {data.rules.teamMax})</h3>
        {data.canManage ? (
          <>
            <div className="dis-list">
              {data.candidates.map((c) => (
                <label key={c.id} className={picked.includes(c.id) ? 'dis-item on' : 'dis-item'}>
                  <input
                    type="checkbox"
                    checked={picked.includes(c.id)}
                    disabled={!picked.includes(c.id) && picked.length >= data.rules.teamMax}
                    onChange={(e) => setPicked(e.target.checked ? [...picked, c.id] : picked.filter((x) => x !== c.id))}
                  />
                  <b>{c.name}</b> <span className="muted small">Lv.{c.level} · {c.className ?? '無職業'}</span>
                </label>
              ))}
            </div>
            <div className="row"><button className="btn primary" disabled={busy || !dirty} onClick={() => void save()}>儲存戰隊</button></div>
          </>
        ) : (
          <ul className="small">{data.team.map((t) => <li key={t.id}>{t.name} Lv.{t.level} · {t.className ?? '無職業'}</li>)}{data.team.length === 0 && <li className="muted">會長或幹部還沒有設定戰隊。</li>}</ul>
        )}

        <h3>挑戰</h3>
        {!data.canManage && <div className="muted small">只有會長與幹部能發起公會戰。</div>}
        <table className="table">
          <thead><tr><th>公會</th><th>會長</th><th>戰隊</th><th>戰績</th><th /></tr></thead>
          <tbody>
            {data.rivals.map((r) => (
              <tr key={r.id}>
                <td><b>{r.name}</b>{r.npc && <span className="tag">NPC</span>}</td>
                <td>{r.leader}</td>
                <td>{r.team} 人</td>
                <td>{r.wins} 勝 {r.losses} 敗</td>
                <td>
                  <button className="btn primary" disabled={busy || !data.canManage || readyIn > 0 || r.shielded || r.team === 0 || data.team.length === 0} onClick={() => void challenge(r.id)}>
                    {r.shielded ? `保護中 ${formatDuration(r.shieldedUntil - now)}` : '挑戰'}
                  </button>
                </td>
              </tr>
            ))}
            {data.rivals.length === 0 && <tr><td colSpan={5} className="muted">沒有其他公會。</td></tr>}
          </tbody>
        </table>

        <h3>最近的公會戰</h3>
        {data.history.length === 0 && <div className="muted">還沒有。</div>}
        <ul className="small">
          {data.history.map((h) => (
            <li key={h.id}>
              <a href={`#/guildwar/${h.id}`}>{h.attacker} 對 {h.defender}</a>:{h.mineWon ? <b className="good">我方獲勝</b> : <b className="bad">我方落敗</b>}
              <span className="muted"> · {when(h.createdAt)}{h.rewarded ? '' : ' · 無獎勵'}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/** 公會戰戰報。 */
export function GuildWarReport({ id }: { id: string }) {
  const [r, setR] = useState<GuildWarReportView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setR(null);
    api<GuildWarReportView>('GET', `/api/guild/wars/${id}`).then(setR).catch((e: Error) => setErr(e.message));
  }, [id]);
  if (err) return <div className="panel"><div className="error">{err}</div><a className="btn" href="#/guildwar">回公會戰</a></div>;
  if (!r) return <div className="panel muted">讀取戰報中…</div>;
  const paid = Object.values(r.rewards);
  return (
    <PartyReport
      b={{ ...r, rewards: { exp: 0, gold: 0, fame: 0, jade: 0, item: null, materials: null, levelsGained: 0, newLevel: 0, completed: false, firstClear: null, unique: false } }}
      guildWar={{ winnerText: r.won ? '挑戰方獲勝' : '應戰方獲勝', sides: ['挑戰方', '應戰方'], paid: paid.length }}
    />
  );
}
