import { useMemo, useState } from 'react';
import { api, type CharacterView } from '../api';
import type { ApproachCard, ApproachesView, BondsView } from '../api10';
import { formatDuration, useGame, useTick } from '../game';

const SEAL: Record<string, string> = { letter: '信', call: '訪', plea: '託' };
const STATUS_TEXT: Record<string, string> = { done: '做到了', answered: '已回應', failed: '失信', expired: '沒有回應' };

/**
 * 人物主動來往:來信、登門、求助。
 * 最上面是等你回應的,再來是你答應了、正在做的,最後是最近的結果。
 */
export function ApproachPanel({ data, setData }: { data: ApproachesView; setData: (v: BondsView) => void }) {
  const { setChar } = useGame();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [said, setSaid] = useState<{ id: string; text: string } | null>(null);
  // 每次拿到新資料就重新對時,倒數才不會越跑越偏
  const at = useMemo(() => Date.now(), [data.serverTime]);
  useTick();
  const now = data.serverTime + (Date.now() - at);

  const choose = async (c: ApproachCard, option: string) => {
    if (busy) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ chosen: { id: string; text: string }; bonds: BondsView; character: CharacterView }>('POST', `/api/approaches/${c.id}/choose`, { option });
      setData(r.bonds);
      setChar(r.character);
      setSaid(r.chosen);
    } catch (e) {
      setErr(e instanceof Error ? e.message : '操作失敗');
    } finally {
      setBusy(false);
    }
  };
  const ack = async () => {
    try {
      setData((await api<{ bonds: BondsView }>('POST', '/api/approaches/ack', {})).bonds);
    } catch {
      /* 標不掉就下次再標 */
    }
  };

  const empty = data.open.length === 0 && data.active.length === 0 && data.recent.length === 0;
  return (
    <section className="panel">
      <div className="quest-head">
        <h2 style={{ margin: 0 }}>人物來往</h2>
        {data.open.length > 0 && <span className="tag boss">{data.open.length} 件等你回應</span>}
        {data.unseen > 0 && <button className="link" onClick={() => void ack()}>有 {data.unseen} 件新的結果,標成看過</button>}
      </div>
      {empty && <p className="muted small">還沒有人來找過你。和歷史人物相識之後,他們偶爾會來信、登門,或是有事相求;交情越深越常來。</p>}
      {err && <div className="error">{err}</div>}

      {data.open.map((c) => (
        <div key={c.id} className={`approach approach-${c.kind}`}>
          <div className="rel-row">
            <span className={c.who === 'rival' ? 'seal small-seal dark' : 'seal small-seal'}>{SEAL[c.kind]}</span>
            <div style={{ flex: 1 }}>
              <b>{c.title}</b> <span className="tag">{c.kindName}</span>
              <div className="small muted">{c.figureName}在{c.figureCity} · {formatDuration(c.expiresAt - now)}內要回應{c.ignored && `;放著不理:${c.ignored}`}</div>
            </div>
          </div>
          {c.recall && <p className="approach-recall">{c.recall}</p>}
          <p className="story-line">{c.text}</p>
          <div className="approach-options">
            {c.options.map((o) => (
              <button key={o.id} className="pledge" disabled={busy || !o.canAfford} onClick={() => void choose(c, o.id)}>
                <b>{o.label}</b>
                {o.cost > 0 && <span className={o.canAfford ? 'small' : 'small bad'}>花費 {o.cost.toLocaleString()} 金幣</span>}
                {o.effect && <span className="small muted">{o.effect}</span>}
                {o.task && (
                  <>
                    <span className="small">要做:{o.task.text}</span>
                    <span className="small good">做到:{o.task.reward}</span>
                    <span className="small bad">沒做到:{o.task.fail}</span>
                  </>
                )}
              </button>
            ))}
          </div>
        </div>
      ))}

      {data.active.map((c) => (
        <div key={c.id} className="approach approach-active">
          <div className="rel-row">
            <span className="seal small-seal">{SEAL[c.kind]}</span>
            <div style={{ flex: 1 }}>
              <b>{c.title}</b> <span className="tag">答應了</span>
              {c.task && <div className="small">要做:{c.task.text}(還有 {formatDuration(c.task.dueAt - now)})</div>}
            </div>
          </div>
          {said?.id === c.id && <p className="story-line">{said.text}</p>}
          {c.task && (
            <div className="quest-progress small">
              <span>{c.task.progress} / {c.task.amount}</span>
              <div className="bar exp"><div style={{ width: `${Math.min(100, Math.round((c.task.progress / Math.max(1, c.task.amount)) * 100))}%` }} /></div>
            </div>
          )}
          {c.task && <div className="small muted">做到:{c.task.reward};沒做到:{c.task.fail}</div>}
        </div>
      ))}

      {data.recent.length > 0 && (
        <details className="rules" open={data.unseen > 0 || !!said}>
          <summary>最近的往來({data.recent.length})</summary>
          <div>
            {data.recent.map((c) => (
              <div key={c.id} className={c.seen ? 'approach-past' : 'approach-past new'}>
                <b>{c.title}</b> <span className={c.status === 'failed' ? 'pill lose' : c.status === 'done' ? 'pill win' : 'tag'}>{STATUS_TEXT[c.status] ?? c.status}</span>
                {c.chosen && <span className="small muted"> 你選了「{c.chosen}」</span>}
                <div className="small">{c.result}</div>
              </div>
            ))}
          </div>
        </details>
      )}
    </section>
  );
}
