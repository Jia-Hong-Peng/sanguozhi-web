import { ATTRS, ATTR_HINTS, ATTR_NAMES, type Attr } from '@sgz/core';
import { api, type CharacterView } from '../api';
import { Scene } from '../components/Art';
import { useAction, useGame } from '../game';

export function Training() {
  const { char, setChar } = useGame();
  const { run, busy, error } = useAction();

  const train = async (attr: Attr) => {
    const r = await run(() => api<CharacterView>('POST', '/api/character/train', { attr }));
    if (r) setChar(r);
  };

  return (
    <div>
      <Scene kind="dojo" title="訓練道場" />
      <section className="panel">
        <p>花費金幣,永久提升屬性。越練越貴,而且每項屬性有隨等級提高的訓練上限。你目前持有 <b>{char.gold.toLocaleString()}</b> 金幣。</p>
        {error && <div className="error">{error}</div>}
        <table className="table">
          <thead>
            <tr><th>屬性</th><th>基本</th><th>訓練</th><th>裝備</th><th>目前</th><th>上限</th><th>費用</th><th /></tr>
          </thead>
          <tbody>
            {ATTRS.map((a) => {
              const d = char.attributes[a];
              const capped = d.nextCost === null;
              const poor = !capped && d.nextCost! > char.gold;
              return (
                <tr key={a}>
                  <td title={ATTR_HINTS[a]}><b>{ATTR_NAMES[a]}</b><div className="muted small">{ATTR_HINTS[a]}</div></td>
                  <td>{d.base}</td>
                  <td>+{d.trained}</td>
                  <td>{d.equipment > 0 ? `+${d.equipment}` : '–'}</td>
                  <td><b>{d.effective}</b></td>
                  <td>{d.trained} / {d.cap}</td>
                  <td className={poor ? 'bad' : ''}>{capped ? '已達上限' : `${d.nextCost} 金幣`}</td>
                  <td>
                    <button className="btn primary" disabled={busy || capped || poor} onClick={() => void train(a)}>
                      訓練
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="muted small">升級會提高訓練上限。多打幾場出征,賺到金幣再回來。</p>
      </section>
    </div>
  );
}
