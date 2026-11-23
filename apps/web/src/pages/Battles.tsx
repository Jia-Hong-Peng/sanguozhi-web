import { useEffect, useRef, useState } from 'react';
import { ATTRS, ATTR_NAMES, MATERIAL_NAMES } from '@sgz/core';
import { api, type BattleSummary, type BattleView } from '../api';
import type { PartyBattleView } from '../api3';
import { PartyReport } from './PartyReport';
import { EnemyIcon, Scene } from '../components/Art';
import { ItemCard } from '../components/ItemCard';

export function BattleList() {
  const [list, setList] = useState<BattleSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ battles: BattleSummary[] }>('GET', '/api/battles')
      .then((r) => setList(r.battles))
      .catch((e: Error) => setError(e.message));
  }, []);

  return (
    <div>
      <Scene kind="battle" title="戰報" />
      <section className="panel">
        {error && <div className="error">{error}</div>}
        {!list && !error && <div className="muted">讀取中…</div>}
        {list && list.length === 0 && <div className="muted">還沒有戰鬥紀錄。去「出征」打一場吧。</div>}
        {list && list.length > 0 && (
          <table className="table">
            <thead><tr><th>時間</th><th>對手</th><th>結果</th><th>獲得</th><th /></tr></thead>
            <tbody>
              {list.map((b) => (
                <tr key={b.id}>
                  <td>{new Date(b.createdAt).toLocaleString('zh-TW', { hour12: false })}</td>
                  <td>{b.enemyName}(Lv.{b.enemyLevel})</td>
                  <td className={b.won ? 'good' : 'bad'}>{b.won ? '勝利' : '落敗'}</td>
                  <td className="small">
                    {b.won ? `經驗 ${b.rewards.exp} · 金幣 ${b.rewards.gold}${b.rewards.item ? ` · ${b.rewards.item.name}` : ''}` : '–'}
                  </td>
                  <td><a className="btn" href={`#/battle/${b.id}`}>查看</a></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

export function BattleReport({ id }: { id: string }) {
  const [b, setB] = useState<BattleView | PartyBattleView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setB(null);
    api<BattleView | PartyBattleView>('GET', `/api/battles/${id}`)
      .then(setB)
      .catch((e: Error) => setError(e.message));
  }, [id]);

  if (error) return <div className="panel"><div className="error">{error}</div><a className="btn" href="#/battles">回戰報列表</a></div>;
  if (!b) return <div className="panel muted">讀取戰報中…</div>;
  if (b.party) return <PartyReport b={b} />;

  const r = b.rewards;
  return (
    <div>
      <Scene kind="battle" title="戰報" />
      <section className="panel report">
        <div className="vs">
          <Fighter name={b.player.name} level={b.player.level} hp={`${b.finalHp.a} / ${b.player.maxHp}`} info={b.player} />
          <div className="vs-mid">對</div>
          <Fighter name={b.enemy.name} level={b.enemy.level} hp={`${b.finalHp.d} / ${b.enemy.maxHp}`} info={b.enemy} art={b.enemy.art} />
        </div>

        <h2 className={b.won ? 'good' : 'bad'}>{b.won ? '勝利!' : '落敗…'}</h2>
        {b.timedOut && <div className="muted small">回合上限已到,依剩餘生命比例判定。</div>}

        <BattleLog b={b} />

        <div className="rewards">
          {b.won ? (
            <>
              <div>獲得經驗:<b>{r.exp}</b></div>
              <div>獲得金幣:<b>{r.gold}</b></div>
              {r.fame > 0 && <div>名聲:<b>+{r.fame}</b></div>}
              {r.levelsGained > 0 && <div className="good">升級了!現在是 {r.newLevel} 級。</div>}
              {r.materials && Object.keys(r.materials).length > 0 && (
                <div>材料:{Object.entries(r.materials).map(([k, v]) => `${MATERIAL_NAMES[k as keyof typeof MATERIAL_NAMES]} ${v}`).join('、')}</div>
              )}
              {r.item ? (
                <div>
                  <div>獲得物品:</div>
                  <ItemCard item={r.item} />
                </div>
              ) : (
                <div className="muted">沒有掉落物品。</div>
              )}
            </>
          ) : (
            <div className="muted">戰敗沒有獎勵。生命會隨時間回復,去訓練道場強化自己再來吧。</div>
          )}
        </div>
        <div className="row">
          <a className="btn primary" href="#/expedition">繼續出征</a>
          <a className="btn" href="#/overview">回到總覽</a>
          <a className="btn" href="#/battles">戰報列表</a>
        </div>
      </section>
    </div>
  );
}

function Fighter({ name, level, hp, info, art }: { name: string; level: number; hp: string; info: BattleView['player'] | BattleView['enemy']; art?: string }) {
  return (
    <div className="fighter">
      {art && <EnemyIcon art={art} size={64} />}
      <div className="fighter-name">{name} <span className="muted small">Lv.{level}</span></div>
      <div className="small">生命 {hp}</div>
      <div className="small">傷害 {info.minDamage}–{info.maxDamage} · 護甲 {info.armor}</div>
      <div className="small muted">
        {ATTRS.map((a) => `${ATTR_NAMES[a]}${info.attrs[a]}`).join(' ')}
      </div>
    </div>
  );
}

const lineView = (l: string) => {
  const cls = /迴避|閃|未命中|落空/.test(l) ? 'ln-miss' : /暴擊|會心|重擊/.test(l) ? 'ln-crit' : /回復|治療/.test(l) ? 'ln-heal' : '';
  return <div className={cls}>{l.split(/(\d+ 點)/).map((p, i) => (/^\d+ 點$/.test(p) ? <b key={i} className="dmg">{p}</b> : p))}</div>;
};

/** 逐回合播放戰鬥,雙方生命條隨傷害下降;可略過。 */
function BattleLog({ b }: { b: BattleView }) {
  const total = b.rounds.length;
  const [shown, setShown] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => setShown(0), [b.id]);
  useEffect(() => {
    if (shown >= total) return;
    const t = setTimeout(() => setShown((n) => n + 1), 550);
    return () => clearTimeout(t);
  }, [shown, total]);
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight, behavior: 'smooth' });
  }, [shown]);

  const done = shown >= total;
  let hpA = b.player.maxHp;
  let hpD = b.enemy.maxHp;
  for (const rd of b.rounds.slice(0, shown)) {
    for (const l of rd.lines) {
      const m = /^(.+?)攻擊(.+?),造成 (\d+) 點傷害/.exec(l);
      if (!m) continue;
      if (m[2] === b.player.name) hpA -= Number(m[3]);
      else if (m[2] === b.enemy.name) hpD -= Number(m[3]);
    }
  }
  if (done) {
    hpA = b.finalHp.a;
    hpD = b.finalHp.d;
  }
  const pct = (v: number, max: number) => `${Math.max(0, Math.min(100, Math.round((v / max) * 100)))}%`;
  return (
    <>
      <div className="duel-bars">
        <div><span className="small">{b.player.name}</span><div className="bar hp"><div style={{ width: pct(hpA, b.player.maxHp) }} /></div></div>
        <div><span className="small">{b.enemy.name}</span><div className="bar hp"><div style={{ width: pct(hpD, b.enemy.maxHp) }} /></div></div>
      </div>
      <div className="log" ref={box} aria-label="戰鬥過程">
        <div className="log-start">戰鬥開始!</div>
        {b.rounds.slice(0, shown).map((rd) => (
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
