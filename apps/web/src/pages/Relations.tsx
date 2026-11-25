import { useState } from 'react';
import { api, type BattleView, type CharacterView } from '../api';
import type { BondEntry, BondsView, RelationsView, VisitResult } from '../api10';
import { Icon } from '../components/Icons';
import { formatDuration, useGame } from '../game';

/** 人物事件做完之後要顯示的一幕。 */
export type RelationScene =
  | { kind: 'visit'; v: VisitResult }
  | { kind: 'sworn'; name: string; title: string; text: string; gold: number; growth: { attrName: string; points: number } | null }
  | { kind: 'rival'; name: string; text: string }
  | { kind: 'abandon'; name: string; fame: number }
  | { kind: 'error'; text: string };

/** 拜訪、結義、立宿敵之後的那一幕:幾句經過,加上得到了什麼。 */
export function SceneBox({ scene, onClose }: { scene: RelationScene; onClose: () => void }) {
  if (scene.kind === 'error') return <div className="error" style={{ marginBottom: 12 }}>{scene.text} <button className="link" onClick={onClose}>知道了</button></div>;
  return (
    <section className="panel story-scene">
      {scene.kind === 'visit' && (
        <>
          <h2>拜訪{scene.v.figureName} · {scene.v.kindName}</h2>
          {scene.v.lines.map((l, i) => <p key={i} className="story-line">{l}</p>)}
          <div className="loot">
            {scene.v.bond > 0 ? <span className="chip-reward">交情 +{scene.v.bond}</span> : <span className="chip-reward">交情已滿</span>}
            {scene.v.exp > 0 && <span className="chip-reward"><Icon kind="exp" />經驗 +{scene.v.exp}</span>}
            {scene.v.gold > 0 && <span className="chip-reward"><Icon kind="spend" />金幣 −{scene.v.gold.toLocaleString()}</span>}
            {scene.v.insight && <span className="chip-reward up">領悟:{scene.v.insight}歷練 +1</span>}
            {scene.v.tierUp && <span className="chip-reward up">你們成了{scene.v.tierUp}</span>}
          </div>
        </>
      )}
      {scene.kind === 'sworn' && (
        <div className="result win">
          <span className="seal">義</span>
          <div>
            <div className="result-text">與{scene.name}結義</div>
            <p className="story-line">{scene.text}</p>
            <div className="small">祭禮花了 {scene.gold.toLocaleString()} 金幣{scene.growth && `;互贈信物,${scene.growth.attrName}歷練 +${scene.growth.points}`}。</div>
          </div>
        </div>
      )}
      {scene.kind === 'rival' && (
        <div className="result lose">
          <span className="seal">敵</span>
          <div>
            <div className="result-text">視{scene.name}為宿敵</div>
            <p className="story-line">{scene.text}</p>
          </div>
        </div>
      )}
      {scene.kind === 'abandon' && <p className="story-line">你向{scene.name}認了輸。這件事很快傳開,名望 −{scene.fame}。</p>}
      <button className="btn" onClick={onClose}>收起</button>
    </section>
  );
}

/** 義兄弟與宿敵的現況。 */
export function RelationPanel({ rel, now, busy, onDuel, onAbandon }: { rel: RelationsView; now: number; busy: boolean; onDuel: () => void; onAbandon: () => void }) {
  const [sure, setSure] = useState(false);
  const S = rel.rules.sworn;
  const R = rel.rules.rival;
  const r = rel.rival;
  return (
    <section className="panel">
      <h2>義兄弟與宿敵</h2>
      <div className="rel-grid">
        <div className="rel-card">
          <h3>結義({rel.sworn.length} / {S.max})</h3>
          {rel.sworn.length === 0 && <div className="small muted">還沒有結義的兄弟。交情到 {S.minPoints}、同在一城時,可以在下面「城裡的人物」向他提。</div>}
          {rel.sworn.map((s) => (
            <div key={s.figureId} className="rel-row">
              <span className="seal small-seal">義</span>
              <div>
                <b>{s.title}{s.name}</b>{!s.alive && <span className="tag">已故</span>}
                <div className="small muted">結義於{s.cityName}</div>
              </div>
            </div>
          ))}
          <details className="rules">
            <summary>結義有什麼用?</summary>
            <div className="small muted">
              祭禮要 {S.cost.toLocaleString()} 金幣。結義時互贈信物,得到他那一路的屬性歷練 +{S.growth};之後拜訪他不花行動力;
              請他助陣之後 {S.assistCooldownDays} 天就能再請(一般是 {S.normalAssistDays} 天)。他離世時會留一份遺贈給你。最多結義 {S.max} 位,結了就不能反悔。
            </div>
          </details>
        </div>

        <div className="rel-card">
          <h3>宿敵</h3>
          {!r && (
            <div className="small muted">
              現在沒有宿敵。在切磋裡敗給過的人物,可以在下面的人物表把他立為宿敵。
              {rel.rivalReadyAt && ` 剛結束一段恩怨,${formatDuration(rel.rivalReadyAt - now)}後才能再立。`}
            </div>
          )}
          {r && (
            <>
              <div className="rel-row">
                <span className="seal small-seal dark">敵</span>
                <div>
                  <b>{r.name}</b> <span className="muted small">Lv.{r.level} · 在{r.cityName}</span>
                  <div className="small">你 {r.wins} 勝 {r.losses} 敗;再贏 {Math.max(0, r.need - r.wins)} 場就了結</div>
                </div>
              </div>
              <div className="stage-track" aria-label="對決進度">
                {Array.from({ length: r.need }, (_, i) => (
                  <span key={i} className={i < r.wins ? 'stage-dot done' : i === r.wins ? 'stage-dot now' : 'stage-dot'}>{i < r.wins ? '勝' : i + 1}</span>
                ))}
              </div>
              {r.resolvePct > 0 && <div className="small good">鬥志:和他對決時你的生命與傷害 +{r.resolvePct}%</div>}
              <div className="quest-actions">
                <button className={r.canDuel ? 'btn primary glow' : 'btn'} disabled={busy || !r.canDuel} onClick={onDuel}>{r.canDuel ? `對決(行動力 ${R.ap})` : r.block}</button>
                {!sure
                  ? <button className="btn" disabled={busy} onClick={() => setSure(true)}>認輸</button>
                  : <button className="btn" disabled={busy} onClick={() => { setSure(false); onAbandon(); }}>確定認輸(名望 −{r.abandonFame})</button>}
              </div>
            </>
          )}
          {rel.settled.length > 0 && <div className="small">好敵手(已了結):{rel.settled.join('、')}</div>}
          <details className="rules">
            <summary>宿敵怎麼算?</summary>
            <div className="small muted">
              同時只能有一位宿敵。到他所在的城可以對決,一個遊戲日一次,花行動力 {R.ap} 點;對手的強度和切磋一樣,經驗是切磋的 {R.expMult} 倍。
              對手通常比你強不少,一開始會輸:每輸一場,之後對決你的生命與傷害 +{R.resolvePct}%(最多 +{R.resolveMaxPct}%),一直留到這段恩怨結束。
              贏滿 {R.need} 場就了結:名望 +{R.settle.fame}、玉石 +{R.settle.jade}、他那一路的屬性歷練 +{R.settle.growth}、交情 +{R.settle.bond},從此是好敵手。
              也可以認輸,但要賠名望。了結或認輸之後隔 {R.cooldownDays} 個遊戲日才能再立宿敵。
            </div>
          </details>
        </div>
      </div>
    </section>
  );
}

/** 此刻同城的人物:可以直接拜訪、結義。 */
export function HerePanel({ data, busy, onVisit, onSwear }: { data: BondsView; busy: boolean; onVisit: (f: BondEntry, kind: string) => void; onSwear: (f: BondEntry) => void }) {
  const here = data.figures.filter((f) => f.here && f.status === 'active');
  const [sure, setSure] = useState<string | null>(null);
  const V = data.relations.visit;
  return (
    <section className="panel">
      <div className="quest-head">
        <h2 style={{ margin: 0 }}>城裡的人物</h2>
        <span className="tag">今天還能拜訪 {V.left} / {V.perDay} 位</span>
        <span className="small muted">拜訪一次行動力 {V.ap} 點(義兄弟免費),同一位一天一次</span>
      </div>
      {here.length === 0 && <p className="muted small">這座城現在沒有歷史人物。看「史書」可以知道誰在哪裡。</p>}
      <div className="here-grid">
        {here.map((f) => {
          const rel = f.rel;
          const can = !!rel?.visit.can;
          return (
            <div key={f.id} className="quest">
              <div className="quest-head">
                <b>{f.name}</b>{f.courtesy && <span className="muted small">字{f.courtesy}</span>}
                <span className="tag">{f.tierName}</span>
                {rel?.relationText && <span className="tag boss">{rel.relationText}</span>}
              </div>
              <div className="small muted">{f.gradeName} · {f.roleName} · Lv.{f.level} · <span style={{ color: f.campColor }}>{f.campName}</span></div>
              <div className="quest-progress small">
                <span>交情 {f.points}{f.nextAt !== null && ` / ${f.nextAt}`}</span>
                <div className="bar favor"><div style={{ width: `${Math.min(100, f.points)}%` }} /></div>
              </div>
              <div className="quest-actions">
                {V.kinds.map((k) => (
                  <button key={k.id} className="btn" disabled={busy || !can} title={`${k.text}\n交情 +${k.bond}`} onClick={() => onVisit(f, k.id)}>
                    {k.name}{k.id === 'gift' && `(${V.giftCost.toLocaleString()} 金)`}
                  </button>
                ))}
              </div>
              {!can && rel?.visit.block && <div className="small muted">{rel.visit.block}</div>}
              {rel?.relation !== 'sworn' && f.tier >= 3 && (
                <div className="quest-actions">
                  {sure === f.id
                    ? <button className="btn primary" disabled={busy} onClick={() => { setSure(null); onSwear(f); }}>確定結義(祭禮 {data.relations.rules.sworn.cost.toLocaleString()} 金,不能反悔)</button>
                    : <button className={rel?.swear.can ? 'btn primary glow' : 'btn'} disabled={busy || !rel?.swear.can} onClick={() => setSure(f.id)}>結義</button>}
                  {!rel?.swear.can && rel?.swear.block && <span className="small muted">{rel.swear.block}</span>}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="small muted">
        {V.kinds.map((k) => `${k.name}(交情 +${k.bond}):${k.text}`).join(' ')}
        {' '}請益的領悟機率:相熟 {data.relations.rules.insightPct[2]}%、知交 {data.relations.rules.insightPct[3]}%。
      </div>
    </section>
  );
}

/** 人物事件的動作:呼叫 API、更新名將錄與角色、回傳要顯示的那一幕。 */
export function useRelationActions(setData: (v: BondsView) => void) {
  const { setChar } = useGame();
  const [busy, setBusy] = useState(false);
  const [scene, setScene] = useState<RelationScene | null>(null);

  const call = async <T extends { bonds?: BondsView; character?: CharacterView }>(url: string, body: unknown, done: (r: T) => RelationScene | null, quiet = false) => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await api<T>('POST', url, body);
      if (r.bonds) setData(r.bonds);
      if (r.character) setChar(r.character, quiet);
      setScene(done(r));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      setScene({ kind: 'error', text: e instanceof Error ? e.message : '操作失敗' });
    } finally {
      setBusy(false);
    }
  };

  return {
    busy,
    scene,
    setScene,
    visit: (f: BondEntry, kind: string) => call<{ visit: VisitResult; bonds: BondsView; character: CharacterView }>('/api/relations/visit', { figureId: f.id, kind }, (r) => ({ kind: 'visit', v: r.visit })),
    swear: (f: BondEntry) =>
      call<{ sworn: { figureName: string; title: string; text: string; gold: number; growth: { attrName: string; points: number } | null }; bonds: BondsView; character: CharacterView }>(
        '/api/relations/swear', { figureId: f.id }, (r) => ({ kind: 'sworn', name: r.sworn.figureName, title: r.sworn.title, text: r.sworn.text, gold: r.sworn.gold, growth: r.sworn.growth })),
    declare: (f: BondEntry) => call<{ declared: { figureName: string; text: string }; bonds: BondsView }>('/api/relations/rival', { figureId: f.id }, (r) => ({ kind: 'rival', name: r.declared.figureName, text: r.declared.text })),
    abandon: () => call<{ abandoned: { figureName: string; fame: number }; bonds: BondsView; character: CharacterView }>('/api/relations/abandon', {}, (r) => ({ kind: 'abandon', name: r.abandoned.figureName, fame: r.abandoned.fame })),
    // 對決打完直接進戰報(不先跳提示,免得洩漏勝負);戰後的對話在戰報最後
    duel: () =>
      call<{ duel: { battleId: string }; battle: BattleView; character: CharacterView }>('/api/relations/duel', {}, (r) => {
        window.location.hash = `#/battle/${r.duel.battleId}`;
        return null;
      }, true),
  };
}
