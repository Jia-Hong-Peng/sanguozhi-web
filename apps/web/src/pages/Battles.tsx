import { useEffect, useState, type ReactNode } from 'react';
import { ATTRS, ATTR_NAMES, MATERIAL_NAMES } from '@sgz/core';
import { api, type BattleSummary, type BattleView, type CharacterView, type FighterInfo } from '../api';
import type { PartyBattleView } from '../api3';
import { PartyReport } from './PartyReport';
import { Avatar, EnemyIcon, Scene } from '../components/Art';
import { Icon } from '../components/Icons';
import { ItemCard } from '../components/ItemCard';
import { Replay, ResultBanner } from '../components/Replay';
import { useAction, useGame } from '../game';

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
        {!list && !error && <div className="muted loading">讀取中…</div>}
        {list && list.length === 0 && <div className="muted">還沒有戰鬥紀錄。去「出征」打一場吧。</div>}
        {list && list.length > 0 && (
          <table className="table">
            <thead><tr><th>時間</th><th>對手</th><th>結果</th><th>獲得</th><th /></tr></thead>
            <tbody>
              {list.map((b) => (
                <tr key={b.id}>
                  <td>{new Date(b.createdAt).toLocaleString('zh-TW', { hour12: false })}</td>
                  <td>{b.party ? b.enemyName : `${b.enemyName}(Lv.${b.enemyLevel})`}</td>
                  <td><span className={b.won ? 'pill win' : 'pill lose'}>{b.won ? '勝' : '敗'}</span></td>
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
  const { char, setChar, toast } = useGame();
  const [b, setB] = useState<BattleView | PartyBattleView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const { run, busy, error: actError } = useAction();

  useEffect(() => {
    setB(null);
    setDone(false);
    api<BattleView | PartyBattleView>('GET', `/api/battles/${id}`)
      .then(setB)
      .catch((e: Error) => setError(e.message));
  }, [id]);

  if (error) return <div className="panel"><div className="error">{error}</div><a className="btn" href="#/battles">回戰報列表</a></div>;
  if (!b) return <div className="panel muted loading">讀取戰報中…</div>;
  if (b.party) return <PartyReport b={b} />;

  const r = b.rewards;
  // 出征的對手可以直接再打一場(擂台對手不行:名次會變)
  const canRematch = r.rankFrom === undefined && b.enemy.tag !== 'NPC 武將' && !b.enemy.id.includes(':');
  const duel = b.enemy.id.startsWith('rival:');
  const sparring = b.enemy.id.includes(':');
  const rematch = async () => {
    const res = await run(() => api<{ battle: BattleView; character: CharacterView }>('POST', '/api/expedition/fight', { enemyId: b.enemy.id }));
    if (res) {
      setChar(res.character, true);
      window.location.hash = `#/battle/${res.battle.id}`;
    }
  };
  // 播完才揭曉;升級的提示也留到這時候(進戰報時不跳提示,免得先看到結果)
  const reveal = () => {
    if (done) return;
    setDone(true);
    if (b.won && r.levelsGained > 0 && Date.now() - b.createdAt < 60_000) toast('level', `升到 ${r.newLevel} 級`);
  };
  const lowHp = char.hp / char.maxHp < 0.25;
  const noAp = char.points.action.current < 1;
  const mats = r.materials ? Object.entries(r.materials).filter(([, v]) => (v ?? 0) > 0) : [];

  return (
    <div>
      <Scene kind="battle" title="戰報" />
      <section className="panel report">
        <Replay id={b.id} rounds={b.rounds} onDone={reveal}>
          {(p, shown) => <Duel b={b} p={p} shown={shown} avatar={char.avatar} gender={char.gender} />}
        </Replay>

        {done && (
          <div className="reveal" ref={(el) => el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })}>
            <ResultBanner
              won={b.won}
              text={b.won ? `擊敗了${b.enemy.name}` : `敗給了${b.enemy.name}`}
              sub={b.timedOut ? '回合上限已到,依剩餘生命比例判定。' : b.won || sparring ? undefined : lossAdvice(b)}
            />
            {b.won && (
              <div className="loot">
                <span className="chip-reward"><Icon kind="exp" />經驗 +{r.exp}</span>
                {r.gold > 0 && <span className="chip-reward"><Icon kind="gold" />金幣 +{r.gold}</span>}
                {r.fame > 0 && <span className="chip-reward"><Icon kind="fame" />名望 +{r.fame}</span>}
                {mats.map(([k, v]) => (
                  <span key={k} className="chip-reward">{MATERIAL_NAMES[k as keyof typeof MATERIAL_NAMES]} +{v}</span>
                ))}
                {r.levelsGained > 0 && <span className="chip-reward up"><Icon kind="level" />升到 {r.newLevel} 級</span>}
              </div>
            )}
            {b.won && r.item && (
              <div className="rewards">
                <div className="small muted">戰利品</div>
                <ItemCard item={r.item} />
              </div>
            )}
            {b.won && !r.item && !sparring && <div className="small muted">這次沒有掉落裝備。</div>}
            {b.epilogue && b.epilogue.length > 0 && (
              <div className="story-scene inline">
                {b.epilogue.map((l, i) => <p key={i} className="story-line">{l}</p>)}
              </div>
            )}
            {actError && <div className="error">{actError}</div>}
            <div className="row">
              {canRematch && (
                <button className="btn primary" disabled={busy || lowHp || noAp} onClick={() => void rematch()} title={`再打一場${b.enemy.name}(行動力 1 點)`}>
                  {busy ? '戰鬥中…' : lowHp ? '生命太低,先休息' : noAp ? '行動力用完了' : `再戰${b.enemy.name}`}
                </button>
              )}
              {sparring && <a className="btn primary" href={duel ? '#/bonds' : '#/city'}>{duel ? '回名將錄' : '回城內'}</a>}
              {!sparring && <a className={canRematch ? 'btn' : 'btn primary'} href="#/expedition">{canRematch ? '換個對手' : '去出征'}</a>}
              {!b.won && !sparring && <a className="btn" href="#/training">去訓練</a>}
              {lowHp && <a className="btn" href="#/city">回城休息</a>}
              <a className="btn" href="#/overview">總覽</a>
              <a className="btn" href="#/battles">戰報列表</a>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

/** 輸了的時候,從雙方數值看出最明顯的差距,給一句具體的建議。 */
function lossAdvice(b: BattleView): string {
  const p = b.player;
  const e = b.enemy;
  const myAvg = (p.minDamage + p.maxDamage) / 2;
  const foeAvg = (e.minDamage + e.maxDamage) / 2;
  if (e.level >= p.level + 3) return `對手比你高 ${e.level - p.level} 級,先找等級相近的對手。`;
  if (p.hpBefore < p.maxHp * 0.6) return `開打時你只有 ${p.hpBefore} / ${p.maxHp} 生命,先回城休息或吃藥再來。`;
  if (foeAvg > myAvg * 1.3) return '對手的傷害比你高不少:換一把好一點的武器,或到道場練力量。';
  if (e.armor > p.armor * 1.5 + 5) return '對手的護甲厚,你打不太動:練力量、換武器會有幫助。';
  if (e.maxHp > p.maxHp * 1.3) return '對手的生命比你多很多:練體質、補齊防具可以撐久一點。';
  return '雙方差距不大,補一兩件裝備或練一下屬性就有機會。';
}

/** 單挑的對陣畫面:雙方頭像與生命條依已播出的回合變化,最新一回合受傷的一方會晃動並跳出傷害數字。 */
function Duel({ b, p, shown, avatar, gender }: { b: BattleView; p: number; shown: number; avatar: number; gender: string }) {
  let hpA = b.player.hpBefore ?? b.player.maxHp;
  let hpD = b.enemy.maxHp;
  let hitA = 0;
  let hitD = 0;
  b.rounds.slice(0, shown).forEach((rd, idx) => {
    const last = idx === shown - 1;
    for (const l of rd.lines) {
      const m = /(?:攻擊|一擊[,，]對)(.+?)[,，]?造成 (\d+) 點傷害/.exec(l);
      if (!m) continue;
      const n = Number(m[2]);
      if (m[1] === b.player.name) {
        hpA -= n;
        if (last) hitA += n;
      } else if (m[1] === b.enemy.name) {
        hpD -= n;
        if (last) hitD += n;
      }
    }
  });
  const over = p >= 1;
  if (over) {
    hpA = b.finalHp.a;
    hpD = b.finalHp.d;
  }
  return (
    <div className="duel">
      <Side
        name={b.player.name} level={b.player.level} hp={Math.max(0, hpA)} maxHp={b.player.maxHp} info={b.player} hit={over ? 0 : hitA} tick={shown}
        state={over ? (b.won ? 'won' : 'lost') : ''}
        art={<Avatar index={avatar} gender={gender} size={96} />}
      />
      <div className="duel-mid">
        <span className="vs-mark">對</span>
        <span className="small muted">{over ? `共 ${b.rounds.length} 回合` : `第 ${Math.max(1, shown)} 回合`}</span>
      </div>
      <Side
        name={b.enemy.name} level={b.enemy.level} hp={Math.max(0, hpD)} maxHp={b.enemy.maxHp} info={b.enemy} hit={over ? 0 : hitD} tick={shown}
        state={over ? (b.won ? 'lost' : 'won') : ''}
        art={<EnemyIcon art={b.enemy.art} size={96} />}
      />
    </div>
  );
}

function Side({ name, level, hp, maxHp, info, hit, tick, state, art }: { name: string; level: number; hp: number; maxHp: number; info: FighterInfo; hit: number; tick: number; state: string; art: ReactNode }) {
  const pct = Math.max(0, Math.min(100, Math.round((hp / maxHp) * 100)));
  return (
    <div className={`side ${state}`}>
      <div key={hit > 0 ? tick : 'idle'} className={hit > 0 ? 'side-art hit' : 'side-art'}>
        {art}
        {hit > 0 && <span className="float-dmg">−{hit}</span>}
      </div>
      <div className="fighter-name">{name} <span className="muted small">Lv.{level}</span></div>
      <div className="bar hp big"><div style={{ width: `${pct}%` }} /></div>
      <div className="small"><b>{hp}</b> / {maxHp}</div>
      <div className="small muted">傷害 {info.minDamage}–{info.maxDamage} · 護甲 {info.armor}</div>
      <div className="small muted attrs-line">{ATTRS.map((a) => `${ATTR_NAMES[a]}${info.attrs[a]}`).join(' ')}</div>
    </div>
  );
}
