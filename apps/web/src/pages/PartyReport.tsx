import { MATERIAL_NAMES } from '@sgz/core';
import type { PartyBattleView } from '../api3';
import { Scene } from '../components/Art';
import { ItemCard } from '../components/ItemCard';
import { useState } from 'react';
import { Replay, ResultBanner } from '../components/Replay';

function Unit({ u, p }: { u: PartyBattleView['allies'][number]; p: number }) {
  const hp = p >= 1 ? u.hpAfter : Math.round(u.hpBefore + (u.hpAfter - u.hpBefore) * p);
  return (
    <div className="party-member">
      <b>{u.name}</b> <span className="tag">{u.roleName}</span> <span className="muted small">Lv.{u.level}</span>
      <div className="bar hp"><div style={{ width: `${(hp / u.maxHp) * 100}%` }} /></div>
      <span className="small">{hp} / {u.maxHp}</span>
      {u.traits && u.traits.length > 0 && <div className="small muted">特技:{u.traits.join('、')}</div>}
    </div>
  );
}

/** 關隘(隊伍)戰報。 */
export function PartyReport({ b, guildWar }: { b: PartyBattleView; guildWar?: { winnerText: string; sides: [string, string]; paid: number } }) {
  const r = b.rewards;
  const [done, setDone] = useState(false);
  const mats = r.materials ? Object.entries(r.materials).filter(([, v]) => (v ?? 0) > 0) : [];
  return (
    <div>
      <Scene kind="battle" title="戰報" />
      <section className="panel report">
        <h2>{b.title}</h2>
        <Replay id={b.id} rounds={b.rounds} onDone={() => setDone(true)}>
          {(p) => (
            <>
          <div className="vs">
            <div className="fighter">
              <div className="fighter-name">{guildWar?.sides[0] ?? '我方'}</div>
              {b.allies.map((u, i) => <Unit key={i} u={u} p={p} />)}
            </div>
            <div className="vs-mid">對</div>
            <div className="fighter">
              <div className="fighter-name">{guildWar?.sides[1] ?? '敵方'}</div>
              {b.enemies.map((u, i) => <Unit key={i} u={u} p={p} />)}
            </div>
          </div>
            </>
          )}
        </Replay>
        {done && (
        <div className="reveal">
        <ResultBanner won={b.won} text={guildWar ? guildWar.winnerText : b.won ? (r.completed ? '通關!' : '過關!') : '落敗…'} sub={b.timedOut ? '回合上限已到,依剩餘生命比例判定。' : undefined} />
        <div className="rewards">
          {guildWar ? (
            <div className="muted">{guildWar.paid > 0 ? `勝方的 ${guildWar.paid} 名出戰者領到了獎勵。` : '這場沒有獎勵(同一組對手短時間內只有第一場有獎勵,或勝方是 NPC)。'}</div>
          ) : b.won ? (
            <>
              <div>獲得經驗:<b>{r.exp}</b></div>
              <div>獲得金幣:<b>{r.gold}</b></div>
              {r.fame > 0 && <div>名望:<b>+{r.fame}</b></div>}
              {r.jade > 0 && <div>玉石:<b>+{r.jade}</b></div>}
              {r.firstClear && <div className="good">首次通關獎勵:{r.firstClear.gold} 金幣、{r.firstClear.jade} 玉石</div>}
              {r.trial && <div className="good">通過本週試煉「{r.trial.name}」:另外得到 {r.trial.gold} 金幣、{r.trial.jade} 玉石、{r.trial.fame} 名望</div>}
              {mats.length > 0 && <div>材料:{mats.map(([k, v]) => `${MATERIAL_NAMES[k as keyof typeof MATERIAL_NAMES]} ${v}`).join('、')}</div>}
              {r.levelsGained > 0 && <div className="good">升級了!現在是 {r.newLevel} 級。</div>}
              {r.item && (
                <div>
                  <div>{r.unique ? '神器掉落!' : '獲得裝備:'}</div>
                  <ItemCard item={r.item} />
                </div>
              )}
            </>
          ) : (
            <div className="muted">這次挑戰結束了。生命會隨時間回復,回去強化部將的裝備再來吧。</div>
          )}
        </div>
        <div className="row">
          {guildWar ? (
            <a className="btn primary" href="#/guildwar">回到勢力戰</a>
          ) : (
            <>
              <a className="btn primary" href="#/dungeons">回到關隘</a>
              <a className="btn" href="#/mercenaries">部將</a>
              <a className="btn" href="#/battles">戰報列表</a>
            </>
          )}
        </div>
        </div>
        )}
      </section>
    </div>
  );
}
