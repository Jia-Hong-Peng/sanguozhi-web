import { useCallback, useEffect, useState } from 'react';
import { api, type BattleView, type CharacterView, type ExpeditionView } from '../api';
import { EnemyIcon, Scene } from '../components/Art';
import { useAction, useGame } from '../game';

export function Expedition() {
  const { char, setChar } = useGame();
  const [data, setData] = useState<ExpeditionView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const { run, busy, error } = useAction();

  const load = useCallback(async () => {
    try {
      setData(await api<ExpeditionView>('GET', '/api/expedition'));
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : '讀取失敗');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, char.level, char.gold]);

  const fight = async (enemyId: string) => {
    const r = await run(() => api<{ battle: BattleView; character: CharacterView }>('POST', '/api/expedition/fight', { enemyId }));
    if (r) {
      setChar(r.character, true);
      window.location.hash = `#/battle/${r.battle.id}`;
    }
  };

  if (loadError) return <div className="panel"><div className="error">{loadError}</div><button className="btn" onClick={() => void load()}>重試</button></div>;
  if (!data) return <div className="panel muted loading">讀取中…</div>;

  const lowHp = char.hp < data.minHp;

  return (
    <div>
      <Scene kind="suburb" title={`出征 · ${data.city.name}`} />
      <div className="panel notice">
        <span>行動力:<b>{data.points}</b></span>
        <span>生命:<b className={lowHp ? 'bad' : ''}>{char.hp} / {char.maxHp}</b></span>
        <span>背包空位:<b className={data.bagFree === 0 ? 'bad' : ''}>{data.bagFree}</b></span>
        {lowHp && <span className="bad">生命過低(至少需要 {data.minHp}),請等待回復。生命每小時回復 {char.hpPerHour} 點。</span>}
        {data.bagFree === 0 && <span className="bad">背包已滿,請先到總覽整理背包。</span>}
        {data.traveling && <span className="bad">旅途中,抵達後才能出征。</span>}
      </div>
      {error && <div className="error">{error}</div>}
      {data.regions.map((reg) => (
        <section key={reg.id} className="panel region">
          <h2>{reg.name}</h2>
          <p className="muted">{reg.description}</p>
          <div className="enemies">
            {reg.enemies.map((e) => {
              const wr = Math.round(e.estimatedWinRate * 100);
              const disabled = busy || e.locked || data.points < 1 || data.bagFree < 1 || lowHp || data.traveling;
              return (
                <div key={e.id} className={e.locked ? 'enemy locked' : 'enemy'}>
                  <EnemyIcon art={e.art} size={72} />
                  <div className="enemy-body">
                    <div className="enemy-name">{e.name} <span className="tag">{e.tag}</span>{e.boss && <span className="tag boss">首領</span>}</div>
                    <div className="muted small">{e.description}</div>
                    <div className="small">等級 {e.levelMin}–{e.levelMax}</div>
                    {e.locked ? (
                      <div className="bad small">需要等級 {e.unlockLevel}</div>
                    ) : (
                      <div className={`small ${wr >= 70 ? 'good' : wr >= 40 ? 'mid' : 'bad'}`}>預估勝算 約 {wr}%</div>
                    )}
                  </div>
                  <button className="btn primary" disabled={disabled} onClick={() => void fight(e.id)}>
                    {busy ? '戰鬥中…' : '出戰'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
