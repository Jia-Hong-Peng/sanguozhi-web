import { useEffect, useRef, useState, type ReactNode } from 'react';

export function lineView(l: string) {
  const cls = /迴避|閃|未命中|落空/.test(l) ? 'ln-miss' : /暴擊|會心|重擊/.test(l) ? 'ln-crit' : /回復|治療/.test(l) ? 'ln-heal' : '';
  return <div className={cls}>{l.split(/(\d+ 點)/).map((p, i) => (/^\d+ 點$/.test(p) ? <b key={i} className="dmg">{p}</b> : p))}</div>;
}

/** 逐回合播放戰鬥紀錄;children 取得目前進度(0–1,播完為 1)以便同步畫面。 */
export function Replay({ id, rounds, children }: { id: string; rounds: Array<{ round: number; lines: string[] }>; children?: (progress: number) => ReactNode }) {
  const total = rounds.length;
  const [shown, setShown] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => setShown(0), [id]);
  useEffect(() => {
    if (shown >= total) return;
    const t = setTimeout(() => setShown((n) => n + 1), 550);
    return () => clearTimeout(t);
  }, [shown, total]);
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight, behavior: 'smooth' });
  }, [shown]);
  const done = shown >= total;
  return (
    <>
      {children?.(total === 0 ? 1 : shown / total)}
      <div className="log" ref={box} aria-label="戰鬥過程">
        <div className="log-start">戰鬥開始!</div>
        {rounds.slice(0, shown).map((rd) => (
          <div key={rd.round} className="log-round">
            <div className="log-title">第 {rd.round} 回合</div>
            {rd.lines.map((l, i) => <div key={i}>{lineView(l)}</div>)}
          </div>
        ))}
        {done && <div className="log-start">戰鬥結束!</div>}
      </div>
      {!done && <button className="btn" onClick={() => setShown(total)}>略過</button>}
    </>
  );
}
