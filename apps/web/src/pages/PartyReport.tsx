import { MATERIAL_NAMES } from '@sgz/core';
import type { PartyBattleView } from '../api3';
import { Scene } from '../components/Art';
import { ItemCard } from '../components/ItemCard';

function Unit({ u }: { u: PartyBattleView['allies'][number] }) {
  return (
    <div className="party-member">
      <b>{u.name}</b> <span className="tag">{u.roleName}</span> <span className="muted small">Lv.{u.level}</span>
      <div className="bar hp"><div style={{ width: `${(u.hpAfter / u.maxHp) * 100}%` }} /></div>
      <span className="small">{u.hpBefore} → {u.hpAfter} / {u.maxHp}</span>
    </div>
  );
}

/** 關隘(隊伍)戰報。 */
export function PartyReport({ b, guildWar }: { b: PartyBattleView; guildWar?: { winnerText: string; sides: [string, string]; paid: number } }) {
  const r = b.rewards;
  const mats = r.materials ? Object.entries(r.materials).filter(([, v]) => (v ?? 0) > 0) : [];
  return (
    <div>
      <Scene kind="battle" title="戰報" />
      <section className="panel report">
        <h2>{b.title}</h2>
        <div className="vs">
          <div className="fighter">
            <div className="fighter-name">{guildWar?.sides[0] ?? '我方'}</div>
            {b.allies.map((u, i) => <Unit key={i} u={u} />)}
          </div>
          <div className="vs-mid">對</div>
          <div className="fighter">
            <div className="fighter-name">{guildWar?.sides[1] ?? '敵方'}</div>
            {b.enemies.map((u, i) => <Unit key={i} u={u} />)}
          </div>
        </div>
        <h2 className={b.won ? 'good' : 'bad'}>{guildWar ? guildWar.winnerText : b.won ? (r.completed ? '通關!' : '過關!') : '落敗…'}</h2>
        {b.timedOut && <div className="muted small">回合上限已到,依剩餘生命比例判定。</div>}
        <div className="log" aria-label="戰鬥過程">
          <div className="log-start">戰鬥開始!</div>
          {b.rounds.map((rd) => (
            <div key={rd.round} className="log-round">
              <div className="log-title">第 {rd.round} 回合</div>
              {rd.lines.map((l, i) => <div key={i}>{l}</div>)}
            </div>
          ))}
          <div className="log-start">戰鬥結束!</div>
        </div>
        <div className="rewards">
          {guildWar ? (
            <div className="muted">{guildWar.paid > 0 ? `勝方的 ${guildWar.paid} 名出戰者領到了獎勵。` : '這場沒有獎勵(同一組對手短時間內只有第一場有獎勵,或勝方是 NPC)。'}</div>
          ) : b.won ? (
            <>
              <div>獲得經驗:<b>{r.exp}</b></div>
              <div>獲得金幣:<b>{r.gold}</b></div>
              {r.fame > 0 && <div>名聲:<b>+{r.fame}</b></div>}
              {r.jade > 0 && <div>玉石:<b>+{r.jade}</b></div>}
              {r.firstClear && <div className="good">首次通關獎勵:{r.firstClear.gold} 金幣、{r.firstClear.jade} 玉石</div>}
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
            <a className="btn primary" href="#/guildwar">回到公會戰</a>
          ) : (
            <>
              <a className="btn primary" href="#/dungeons">回到關隘</a>
              <a className="btn" href="#/mercenaries">部將</a>
              <a className="btn" href="#/battles">戰報列表</a>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
