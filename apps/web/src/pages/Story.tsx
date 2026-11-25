import { useCallback, useEffect, useState } from 'react';
import type { Item } from '@sgz/core';
import { api, type CharacterView } from '../api';
import type { StoryClaim, StoryView } from '../api9';
import { Scene } from '../components/Art';
import { ItemCard } from '../components/ItemCard';
import { formatDuration, useAction, useGame, useTick } from '../game';

const STATE: Record<string, string> = { available: '可接', active: '進行中', ready: '可領獎', claimed: '已完成', failed: '逾期未完成', missed: '錯過了' };

/** 劇情任務:歷史人物在大事發生後發布,期限內完成。 */
export function Story() {
  const { setChar } = useGame();
  const [data, setData] = useState<StoryView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const [done, setDone] = useState<(StoryClaim & { item: Item | null }) | null>(null);
  const { run, busy, error } = useAction();
  useTick();

  const load = useCallback(async () => {
    try {
      setData(await api<StoryView>('GET', '/api/story'));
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
  if (!data) return <div className="panel muted loading">讀取中…</div>;
  const elapsed = Date.now() - at;

  const accept = async (id: string) => {
    const r = await run(() => api<StoryView>('POST', `/api/story/${id}/accept`, {}));
    if (r) {
      setData(r);
      setAt(Date.now());
      setDone(null);
    }
  };
  const claim = async (id: string, choice?: string) => {
    const r = await run(() => api<StoryClaim & { story: StoryView; character: CharacterView; item: Item | null }>('POST', `/api/story/${id}/claim`, { choice }));
    if (r) {
      setData(r.story);
      setAt(Date.now());
      setChar(r.character);
      setDone(r);
    }
  };

  const groups: Array<[string, string[]]> = [
    ['進行中', ['ready', 'active']],
    ['可接的任務', ['available']],
    ['已完成', ['claimed']],
    ['沒趕上的', ['failed', 'missed']],
  ];

  return (
    <div>
      <Scene kind="gate" title="劇情任務" />
      <section className="panel">
        <div className="small muted">
          歷史大事發生後,相關的歷史人物會在他們所在的城發布任務(在「城內」名冊找他們,或看下面的提示)。要在發布者所在的城才能接;接了之後要在期限內完成,完成後隨時可以回報領獎;部分任務回報時要選擇立場,不同選擇只影響你拿到的獎勵和結語。歷史本身由 NPC 依劇本推進,你不參與也照樣發生。同時最多 {data.maxActive} 個(目前 {data.activeCount})。
        </div>
        {error && <div className="error">{error}</div>}
        {done && (
          <div className="notice-travel small">
            <b>「{done.reward ? '任務完成' : ''}」</b> {done.epilogue}
            <div>獲得:經驗 {done.reward.exp} · 金幣 {done.reward.gold}{done.reward.fame > 0 && ` · 名望 ${done.reward.fame}`}{done.reward.jade > 0 && ` · 玉石 ${done.reward.jade}`}{done.contribution > 0 && ` · 戰功 ${done.contribution}`}</div>
            {done.item && <ItemCard item={done.item} />}
          </div>
        )}
        {data.quests.length === 0 && <p className="muted">天下還很平靜。等第一件大事發生(到「史書」看下一件大事的倒數),就會有人來請託。</p>}
      </section>

      {groups.map(([title, states]) => {
        const list = data.quests.filter((q) => states.includes(q.state));
        if (list.length === 0) return null;
        return (
          <section key={title} className="panel">
            <h2 style={{ marginTop: 0 }}>{title}</h2>
            <div className="quests">
              {list.map((q) => (
                <div key={q.id} className={`quest${q.state === 'ready' ? ' quest-ready' : ''}${q.state === 'claimed' || q.state === 'missed' || q.state === 'failed' ? ' quest-claimed' : ''}`}>
                  <div className="quest-head">
                    <b>{q.title}</b>
                    <span className="tag">{STATE[q.state]}</span>
                    <span className="muted small">{q.event} · {q.giver.name}{q.giver.city ? `(現在在${q.giver.city})` : '(已退場)'}</span>
                  </div>
                  {q.after && <div className="small muted">承接「{q.after}」</div>}
                  {q.brief && <div className="small say">「{q.brief}」</div>}
                  {q.epilogue && <div className="small muted">{q.epilogue}</div>}
                  {q.choice && <div className="small muted">你的選擇:{q.choices.find((c) => c.id === q.choice)?.label}</div>}
                  {q.aftermath && <div className="small muted">{q.state === 'claimed' ? '歷史的走向' : '你沒有趕上,但歷史照常推進'}:{q.aftermath}</div>}
                  <div className="small">目標:{q.goal}{(q.state === 'active' || q.state === 'ready') && q.type !== 'reach' && q.type !== 'boss' ? `(${q.progress} / ${q.amount})` : ''}</div>
                  {(q.state === 'active' || q.state === 'ready') && q.type !== 'reach' && (
                    <div className="quest-progress"><div className="bar exp"><div style={{ width: `${Math.round((q.progress / q.amount) * 100)}%` }} /></div></div>
                  )}
                  <div className="small muted">
                    需要等級 {q.levelReq} · 獎勵:經驗 {q.rewards.exp} · 金幣 {q.rewards.gold} · 名望 {q.rewards.fame}{q.rewards.jade > 0 && ` · 玉石 ${q.rewards.jade}`}{q.rewards.item && ` · ${q.rewards.item === 'epic' ? '史詩' : '稀有'}裝備`}
                    {q.msLeft > 0 && <> · 期限還有 {formatDuration(Math.max(0, q.msLeft - elapsed))}</>}
                  </div>
                  {q.block && <div className="small bad">{q.block}</div>}
                  <div className="row" style={{ marginTop: 4 }}>
                    {q.state === 'available' && <button className="btn primary" disabled={busy || !!q.block} onClick={() => void accept(q.id)}>接受</button>}
                    {q.state === 'ready' && q.choices.length === 0 && <button className="btn primary" disabled={busy} onClick={() => void claim(q.id)}>回報領獎</button>}
                    {q.state === 'ready' && q.choices.map((c) => (
                      <button key={c.id} className="btn primary" disabled={busy} title={c.desc} onClick={() => void claim(q.id, c.id)}>{c.label}<span className="small">({c.desc})</span></button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
