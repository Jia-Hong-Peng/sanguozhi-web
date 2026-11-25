import { useEffect, useRef, useState, type ReactNode } from 'react';

export function lineView(l: string) {
  const cls = /迴避|閃|未命中|落空/.test(l) ? 'ln-miss' : /暴擊|會心|重擊/.test(l) ? 'ln-crit' : /回復|治療/.test(l) ? 'ln-heal' : '';
  return <div className={cls}>{l.split(/(\d+ 點)/).map((p, i) => (/^\d+ 點$/.test(p) ? <b key={i} className="dmg">{p}</b> : p))}</div>;
}

/** 勝負的印章橫幅:播放完才出現。 */
export function ResultBanner({ won, text, sub }: { won: boolean; text: string; sub?: string }) {
  return (
    <div className={won ? 'result win' : 'result lose'} role="status">
      <span className="seal">{won ? '勝' : '敗'}</span>
      <div>
        <div className="result-text">{text}</div>
        {sub && <div className="small">{sub}</div>}
      </div>
    </div>
  );
}

const SPEED_KEY ='sgz.replaySpeed';
const SPEEDS = [
  { id: '1', label: '一般', ms: 550 },
  { id: '2', label: '快', ms: 220 },
  { id: '0', label: '直接看結果', ms: 0 },
];

/**
 * 逐回合播放戰鬥紀錄;children 取得目前進度(0–1,播完為 1)與已播到第幾回合,以便同步畫面。
 * 播放速度記在瀏覽器裡;播完(或略過)時呼叫 onDone,讓外面在那之後才揭曉勝負與獎勵。
 */
export function Replay({ id, rounds, children, onDone }: { id: string; rounds: Array<{ round: number; lines: string[] }>; children?: (progress: number, shown: number) => ReactNode; onDone?: () => void }) {
  const total = rounds.length;
  const [speed, setSpeed] = useState(() => localStorage.getItem(SPEED_KEY) ?? '1');
  const ms = SPEEDS.find((s) => s.id === speed)?.ms ?? 550;
  const [shown, setShown] = useState(() => (ms === 0 ? total : 0));
  const box = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setShown(ms === 0 ? total : 0);
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (shown >= total) return;
    if (ms === 0) return setShown(total);
    const t = setTimeout(() => setShown((n) => n + 1), ms);
    return () => clearTimeout(t);
  }, [shown, total, ms]);
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight, behavior: 'smooth' });
  }, [shown]);
  const done = shown >= total;
  useEffect(() => {
    if (done) onDone?.();
  }, [done, id]); // eslint-disable-line react-hooks/exhaustive-deps
  // 空白鍵或 Enter:略過播放
  useEffect(() => {
    if (done) return;
    const f = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON' || tag === 'A') return;
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        setShown(total);
      }
    };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, [done, total]);
  const pick = (s: string) => {
    localStorage.setItem(SPEED_KEY, s);
    setSpeed(s);
  };
  return (
    <>
      {children?.(total === 0 ? 1 : shown / total, shown)}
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
      <div className="replay-bar">
        {!done && <button className="btn" onClick={() => setShown(total)}>略過(空白鍵)</button>}
        {done && total > 0 && <button className="btn" onClick={() => setShown(0)}>重播</button>}
        <span className="muted small">播放速度</span>
        {SPEEDS.map((s) => (
          <button key={s.id} className={s.id === speed ? 'chip on' : 'chip'} onClick={() => pick(s.id)}>{s.label}</button>
        ))}
      </div>
    </>
  );
}
