import { useCallback, useEffect, useState } from 'react';
import { api, type ArenaView, type BattleView, type CharacterView } from '../api';
import { EnemyIcon, Scene } from '../components/Art';
import { formatDuration, useAction, useGame, useTick } from '../game';

/** 比武擂台:挑戰 NPC 武將。這些對手不是其他玩家。 */
export function Arena() {
  const { char, setChar } = useGame();
  const [data, setData] = useState<ArenaView | null>(null);
  const [loadedAt, setLoadedAt] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const { run, busy, error } = useAction();
  useTick();

  const load = useCallback(async () => {
    try {
      setData(await api<ArenaView>('GET', '/api/arena'));
      setLoadedAt(Date.now());
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : '讀取失敗');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, char.level]);

  const fight = async (rivalId: string) => {
    const r = await run(() => api<{ battle: BattleView; character: CharacterView; arena: ArenaView }>('POST', '/api/arena/challenge', { rivalId }));
    if (r) {
      setChar(r.character, true);
      window.location.hash = `#/battle/${r.battle.id}`;
    }
  };

  if (loadError) return <div className="panel"><div className="error">{loadError}</div><button className="btn" onClick={() => void load()}>重試</button></div>;
  if (!data) return <div className="panel muted loading">讀取中…</div>;

  const now = data.serverTime + (Date.now() - loadedAt);
  const cd = data.readyAt - now;
  const onCd = cd > 0;
  const lowHp = char.hp < data.minHp;

  return (
    <div>
      <Scene kind="arena" title="比武擂台" />
      <section className="panel">
        {!data.unlocked ? (
          <div className="bad">需要等級 {data.unlockLevel} 才能上擂台。</div>
        ) : (
          <>
            <div className="notice">
              <span>你的名次:<b>第 {data.playerRank} 名</b>(共 {data.totalRanks} 人)</span>
              <span>官職:<b>{char.rank}</b></span>
              <span>生命:<b className={lowHp ? 'bad' : ''}>{char.hp} / {char.maxHp}</b></span>
              {onCd ? <span className="bad">冷卻中:{formatDuration(cd)}</span> : <span className="good">可以挑戰</span>}
            </div>
            <p className="muted small">
              對手都是 NPC 武將,不是其他玩家。贏了可以取代他的名次、拿到金幣經驗與名望;一次最多只能挑戰名次高你 5 名的對手。勝利後冷卻較短,落敗則要等更久。
            </p>
            {lowHp && <div className="bad">生命過低(至少需要 {data.minHp}),先回復一下。</div>}
            {error && <div className="error">{error}</div>}
            <table className="table">
              <thead><tr><th>名次</th><th /><th>對手</th><th>等級</th><th>預估勝算</th><th /></tr></thead>
              <tbody>
                {data.rivals.map((r, i) => {
                  const firstBelow = data.rivals.findIndex((x) => x.rank > data.playerRank);
                  const meBefore = i === firstBelow;
                  const meAfter = firstBelow === -1 && i === data.rivals.length - 1;
                  const wr = Math.round(r.estimatedWinRate * 100);
                  return (
                    <RivalRow
                      key={r.id}
                      showMeBefore={meBefore}
                      showMeAfter={meAfter}
                      meRank={data.playerRank}
                      meName={char.name}
                    >
                      <td>{r.rank}</td>
                      <td><EnemyIcon art={r.art} size={40} /></td>
                      <td><b>{r.name}</b> <span className="tag">NPC</span><div className="muted small">{r.title}</div></td>
                      <td>{r.level}</td>
                      <td className={wr >= 70 ? 'good' : wr >= 40 ? 'mid' : 'bad'}>約 {wr}%</td>
                      <td>
                        <button className="btn primary" disabled={busy || onCd || lowHp || !r.challengeable} onClick={() => void fight(r.id)}>
                          {r.challengeable ? '挑戰' : '名次太高'}
                        </button>
                      </td>
                    </RivalRow>
                  );
                })}
              </tbody>
            </table>
          </>
        )}
      </section>
    </div>
  );
}

function RivalRow({ children, showMeBefore, showMeAfter, meRank, meName }: { children: React.ReactNode; showMeBefore: boolean; showMeAfter: boolean; meRank: number; meName: string }) {
  const me = (
    <tr className="me-row">
      <td>{meRank}</td>
      <td />
      <td colSpan={4}><b>{meName}(你)</b></td>
    </tr>
  );
  return (
    <>
      {showMeBefore && me}
      <tr>{children}</tr>
      {showMeAfter && me}
    </>
  );
}
