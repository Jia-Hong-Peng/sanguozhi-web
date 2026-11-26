import { useCallback, useEffect, useState } from 'react';
import { api, type CharacterView } from '../api';
import { formatDuration, useAction, useGame, useTick } from '../game';

interface CareView {
  serverTime: number;
  city: string | null;
  hp: number;
  maxHp: number;
  gold: number;
  discount: number;
  clinic: Array<{ pct: number; heal: number; cost: number }>;
  party: { members: Array<{ mercId: string; name: string; hp: number; maxHp: number }>; steps: Array<{ pct: number; heal: number; cost: number }> } | null;
  inn: { cost: number; free: boolean; heal: number; ap: number; msLeft: number };
}

/** 醫館與客棧:在城裡花金幣補血。 */
export function Care() {
  const { setChar } = useGame();
  const [data, setData] = useState<CareView | null>(null);
  const [at, setAt] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const { run, busy, error } = useAction();
  useTick();

  const load = useCallback(async () => {
    try {
      setData(await api<CareView>('GET', '/api/city/care'));
      setAt(Date.now());
    } catch {
      /* 忽略:城內頁本身會顯示錯誤 */
    }
  }, []);
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 15_000);
    return () => clearInterval(t);
  }, [load]);

  if (!data) return null;
  const left = Math.max(0, data.inn.msLeft - (Date.now() - at));

  const go = async (path: string, body: unknown, text: string) => {
    const r = await run(() => api<CareView & { character: CharacterView }>('POST', path, body));
    if (r) {
      setData(r);
      setAt(Date.now());
      setChar(r.character);
      setMsg(text);
    }
  };

  return (
    <section className="panel">
      <h2 style={{ marginTop: 0 }}>醫館與客棧</h2>
      <div className="small muted">生命 {data.hp} / {data.maxHp} · 金幣 {data.gold.toLocaleString()}。生命本來就會隨時間慢慢回復,急的時候可以花錢。{data.discount > 0 && `(官階折扣 ${Math.round(data.discount * 100)}%)`}</div>
      {error && <div className="error">{error}</div>}
      {msg && <div className="notice-travel small">{msg}</div>}
      <h3>醫館(立刻見效)</h3>
      <div className="row">
        {data.clinic.map((c) => (
          <button key={c.pct} className="btn" disabled={busy || c.heal <= 0 || data.gold < c.cost} onClick={() => void go('/api/city/care/clinic', { pct: c.pct }, `醫師替你治療,生命回復 ${c.heal}。`)}>
            {c.pct >= 1 ? '全面診治' : c.pct >= 0.6 ? '細心調理' : '包紮止血'}(到 {Math.round(c.pct * 100)}%)
            <span className="small"> {c.heal > 0 ? `+${c.heal} · ${c.cost} 金` : '不需要'}</span>
          </button>
        ))}
      </div>
      {data.party && (
        <>
          <h3>醫館:替部將治療(關隘中)</h3>
          <div className="small muted">{data.party.members.map((m) => `${m.name} ${m.hp}/${m.maxHp}`).join(' · ')}</div>
          <div className="row">
            {data.party.steps.map((c) => (
              <button key={c.pct} className="btn" disabled={busy || c.heal <= 0 || data.gold < c.cost} onClick={() => void go('/api/city/care/party', { pct: c.pct }, `醫師替部將們治療,共回復 ${c.heal} 生命。`)}>
                部將到 {Math.round(c.pct * 100)}%
                <span className="small"> {c.heal > 0 ? `+${c.heal} · ${c.cost} 金` : '不需要'}</span>
              </button>
            ))}
          </div>
        </>
      )}
      <h3>客棧(住一晚)</h3>
      <div className="small muted">回復 {data.inn.heal >= 1 ? Math.round(data.inn.heal) : '少許'} 生命,並補回 {data.inn.ap} 點行動力。{data.inn.free ? '這裡是你的出生地,住宿免費。' : `房錢 ${data.inn.cost} 金。`}</div>
      <div className="row">
        <button className="btn primary" disabled={busy || left > 0 || (!data.inn.free && data.gold < data.inn.cost)} onClick={() => void go('/api/city/care/inn', {}, '你睡了一個好覺,精神恢復不少。')}>
          住一晚{left > 0 ? `(還要等 ${formatDuration(left)})` : ''}
        </button>
      </div>
    </section>
  );
}
