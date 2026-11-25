import { useCallback, useEffect, useState } from 'react';
import { MATERIAL_NAMES, PRIORITIES, PRIORITY_NAMES, RARITY_NAMES, type MaterialKind, type Rarity, type TargetPriority } from '@sgz/core';
import { api, type CharacterView } from '../api';
import type { DungeonInfo, DungeonsView, MercsView, PartyBattleView } from '../api3';
import { EnemyIcon, Scene } from '../components/Art';
import { formatDuration, useAction, useGame, useTick } from '../game';

/** 關隘:連續的隊伍戰鬥。生命在關卡之間不會回復。 */
export function Dungeons() {
  const { char, setChar } = useGame();
  const [data, setData] = useState<DungeonsView | null>(null);
  const [mercs, setMercs] = useState<MercsView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [priority, setPriority] = useState<TargetPriority>('weakest');
  const [assist, setAssist] = useState('');
  const [trial, setTrial] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [tiers, setTiers] = useState<Record<string, number>>({});
  const { run, busy, error } = useAction();
  useTick();

  const load = useCallback(async () => {
    try {
      const [d, m] = await Promise.all([api<DungeonsView>('GET', '/api/dungeons'), api<MercsView>('GET', '/api/mercenaries')]);
      setData(d);
      setMercs(m);
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : '讀取失敗');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, char.level]);

  const enter = async (dungeonId: string) => {
    const r = await run(() => api<{ dungeons: DungeonsView; character: CharacterView }>('POST', '/api/dungeons/enter', { dungeonId, mercIds: picked, priority, tier: tiers[dungeonId] ?? 0, assistFigureId: assist || undefined, trial }));
    if (r) setAssist('');
    if (r) {
      setData(r.dungeons);
      setChar(r.character);
    }
  };
  const fight = async () => {
    const r = await run(() => api<{ battle: PartyBattleView; dungeons: DungeonsView; character: CharacterView }>('POST', '/api/dungeons/fight'));
    if (r) {
      setData(r.dungeons);
      setChar(r.character, true);
      window.location.hash = `#/battle/${r.battle.id}`;
    }
  };
  const abandon = async () => {
    const r = await run(() => api<{ dungeons: DungeonsView; character: CharacterView }>('POST', '/api/dungeons/abandon'));
    if (r) {
      setData(r.dungeons);
      setChar(r.character);
    }
  };

  if (loadError) return <div className="panel"><div className="error">{loadError}</div><button className="btn" onClick={() => void load()}>重試</button></div>;
  if (!data || !mercs) return <div className="panel muted loading">讀取中…</div>;

  const run_ = data.run;
  const dp = char.points.action;
  const cost = data.points.cost;
  const dpRemain = dp.msToNext === null ? null : dp.msToNext;
  const lowHp = char.hp < data.minHp;
  const active = run_ ? data.dungeons.find((d) => d.id === run_.dungeonId) : null;

  return (
    <div>
      <Scene kind="battle" title="關隘" />
      <section className="panel notice">
        <span>行動力:<b>{data.points.current} / {data.points.max}</b>{dpRemain !== null && <span className="muted small">(下一點約 {formatDuration(dpRemain)})</span>}</span>
        <span>生命:<b className={lowHp ? 'bad' : ''}>{char.hp} / {char.maxHp}</b></span>
        <span className="muted small">每打一關消耗 {cost} 點行動力(出征只要 1 點)。</span>
      </section>
      {error && <div className="error">{error}</div>}

      {run_ && active && (
        <section className="panel run">
          <h2>進行中:{active.name}{run_.trial ? `(試煉:${run_.trial})` : ''}</h2>
          <div className="stage-track">
            {active.stages.map((s, i) => (
              <div key={i} className={`stage-dot ${i < run_.stage ? 'done' : i === run_.stage ? 'now' : ''} ${s.boss ? 'boss' : ''}`} title={s.name}>
                {i + 1}
              </div>
            ))}
          </div>
          <div><b>第 {run_.stage + 1} 關:{run_.stageName}</b>{run_.boss && <span className="tag boss">首領</span>} <span className="muted small">敵人等級約 {run_.level}</span></div>
          <div className="row" style={{ marginTop: 6 }}>
            {run_.nextEnemies.map((e, i) => (
              <div key={i} className="foe">
                <EnemyIcon art={e.art} size={44} />
                <div className="small"><b>{e.name}</b></div>
                <div className="muted small">{e.roleName}{e.ability === 'cleave' && '・橫掃'}{e.ability === 'enrage' && '・狂暴'}</div>
              </div>
            ))}
          </div>
          <h3>我方</h3>
          <div className="party">
            <div className="party-member">
              <b>{char.name}</b> <span className="muted small">(你)</span>
              <div className="bar hp"><div style={{ width: `${(char.hp / char.maxHp) * 100}%` }} /></div>
              <span className="small">{char.hp} / {char.maxHp}</span>
            </div>
            {run_.party.map((p) => (
              <div key={p.mercId} className="party-member">
                <b>{p.name}</b> <span className="tag">{p.roleName}</span>{p.assist && <span className="tag boss">助陣</span>} <span className="muted small">Lv.{p.level}</span>
                <div className="bar hp"><div style={{ width: `${(p.hp / p.maxHp) * 100}%` }} /></div>
                <span className="small">{p.hp} / {p.maxHp}</span>
              </div>
            ))}
          </div>
          <div className="row">
            <button className="btn primary" disabled={busy || dp.current < cost || lowHp} onClick={() => void fight()}>
              {busy ? '戰鬥中…' : `挑戰第 ${run_.stage + 1} 關`}
            </button>
            <button className="btn" disabled={busy} onClick={() => void abandon()}>放棄這次挑戰</button>
            {dp.current < cost && <span className="bad small">行動力不足(需要 {cost} 點)</span>}
            {lowHp && <span className="bad small">生命過低(至少 {data.minHp})</span>}
          </div>
          <div className="muted small">倒下的部將會在下一關以少許生命被救起;打輸就整個挑戰結束。</div>
        </section>
      )}

      {!run_ && (
        <section className="panel">
          <h2>組隊</h2>
          {!mercs.unlocked ? (
            <div className="muted">部將要 {mercs.minLevel} 級才能招募。沒有部將也可以挑戰,但會非常困難。</div>
          ) : mercs.roster.length === 0 ? (
            <div className="muted">你還沒有部將。到「部將」頁招募,關隘是隊伍戰鬥,單人幾乎過不了。</div>
          ) : (
            <div className="pick">
              {mercs.roster.map((m) => {
                const on = picked.includes(m.id);
                const geared = Object.keys(m.equipped).length;
                return (
                  <label key={m.id} className={on ? 'pick-item on' : 'pick-item'}>
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={!on && picked.length + (assist ? 1 : 0) >= mercs.maxParty}
                      onChange={() => setPicked(on ? picked.filter((x) => x !== m.id) : [...picked, m.id])}
                    />
                    <b>{m.name}</b> <span className="tag">{m.roleName}</span> Lv.{m.level}
                    <span className={geared === 0 ? 'bad small' : 'muted small'}>{geared === 0 ? '沒穿裝備' : `${geared} 件裝備`}</span>
                  </label>
                );
              })}
            </div>
          )}
          <div className="row">
            <label className="inline">
              你的攻擊優先
              <select value={priority} onChange={(e) => setPriority(e.target.value as TargetPriority)}>
                {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_NAMES[p]}</option>)}
              </select>
            </label>
            <span className="muted small">已選 {picked.length + (assist ? 1 : 0)} / {mercs.maxParty} 名部將</span>
          </div>
          {data.trial && (
            <div className="row">
              <label className="inline">
                <input type="checkbox" checked={trial} onChange={(e) => setTrial(e.target.checked)} /> 接受本週試煉「{data.trial.name}」
              </label>
              <span className="muted small">
                {data.trial.description}
                (敵人{data.trial.hp !== 1 ? ` 生命 ×${data.trial.hp}` : ''}{data.trial.dmg !== 1 ? ` 傷害 ×${data.trial.dmg}` : ''})
                {data.trial.cleared
                  ? ` 這一週你已經在「${data.trial.clearedDungeon ?? ''}」通過了,再打沒有額外獎勵。`
                  : ' 這一週第一次帶著試煉通關,另外有玉石、名望與金幣;哪一座關隘都可以,越後面的關隘獎勵越多。'}
                {' '}還有 {formatDuration(Math.max(0, data.trial.endsAt - data.serverTime))} 換下一種。
              </span>
            </div>
          )}
          {data.assistRules && (
            <div className="row">
              <label className="inline">
                助陣
                <select value={assist} onChange={(e) => setAssist(e.target.value)} disabled={(data.assists ?? []).length === 0}>
                  <option value="">不請人</option>
                  {(data.assists ?? []).map((x) => {
                    const wait = x.busyUntil - data.serverTime;
                    return <option key={x.id} value={x.id} disabled={wait > 0}>{x.name}({x.gradeName} · {x.roleName}){wait > 0 ? ` 沒空,${formatDuration(wait)}後` : ''}</option>;
                  })}
                </select>
              </label>
              <span className="muted small">
                {(data.assists ?? []).length === 0
                  ? `和歷史人物結為${data.assistRules.tierName}之後,可以請他陪你闖一趟關隘。`
                  : `${data.assistRules.tierName}的名將可以陪你闖一趟:佔一個部將的位置、等級和你相同、帶著他的招牌特技;同一位要隔 ${data.assistRules.cooldownDays} 天才能再請。`}
                {(() => {
                  const x = (data.assists ?? []).find((y) => y.id === assist);
                  return x?.trait ? ` ${x.name}的特技「${x.trait.name}」:${x.trait.effect}` : '';
                })()}
              </span>
            </div>
          )}
        </section>
      )}

      {data.dungeons.map((d) => (
        <DungeonCard
          key={d.id}
          d={d}
          open={open === d.id}
          toggle={() => setOpen(open === d.id ? null : d.id)}
          canEnter={!run_ && !d.locked}
          busy={busy}
          tier={tiers[d.id] ?? 0}
          setTier={(t) => setTiers({ ...tiers, [d.id]: t })}
          onEnter={() => void enter(d.id)}
        />
      ))}
    </div>
  );
}

function DungeonCard({ d, open, toggle, canEnter, busy, onEnter, tier, setTier }: { d: DungeonInfo; open: boolean; toggle: () => void; canEnter: boolean; busy: boolean; onEnter: () => void; tier: number; setTier: (t: number) => void }) {
  const mats = Object.entries(d.reward.materials) as Array<[MaterialKind, number]>;
  return (
    <section className={d.locked ? 'panel dungeon locked' : 'panel dungeon'}>
      <div className="dungeon-head">
        <div>
          <h2>{d.name}</h2>
          <div className="muted">{d.description}</div>
          <div className="small">
            最低等級 {d.minLevel} · 通關 {d.completions} 次 · 失敗 {Math.max(0, d.attempts - d.completions)} 次 · 最遠打到第 {d.bestStage} 關
          </div>
        </div>
        <div className="dungeon-actions">
          {d.locked ? <span className="bad">需要等級 {d.minLevel}</span> : (
            <>
              <select value={tier} onChange={(e) => setTier(Number(e.target.value))} aria-label="難度">
                {d.tiers.map((t, i) => <option key={t.name} value={i} disabled={!t.unlocked}>{t.name}{t.unlocked ? '' : '(通關上一階解鎖)'}{i > 0 ? ` · 獎勵 ×${t.reward}` : ''}</option>)}
              </select>
              <button className="btn primary" disabled={busy || !canEnter} onClick={onEnter}>進入關隘</button>
            </>
          )}
          <button className="link" onClick={toggle}>{open ? '收起' : '關卡與獎勵'}</button>
        </div>
      </div>
      {open && (
        <div className="dungeon-detail">
          <div className="small">
            通關獎勵:玉石 {d.reward.jade}、{mats.map(([k, v]) => `${MATERIAL_NAMES[k]} ${v}`).join('、')}、保證 {RARITY_NAMES[d.reward.itemRarity as Rarity]}以上裝備
            {d.reward.uniqueChance > 0 && `,${(d.reward.uniqueChance * 100).toFixed(0)}% 機率掉神器`}
            {d.reward.firstClear && `。首次通關再加 ${d.reward.firstClear.gold} 金幣與 ${d.reward.firstClear.jade} 玉石`}
          </div>
          <ol className="stage-list">
            {d.stages.map((s, i) => (
              <li key={i}>
                <b>{s.name}</b>{s.boss && <span className="tag boss">首領</span>}
                <div className="small muted">{s.enemies.map((e) => `${e.name}(${e.roleName})`).join('、')}</div>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
