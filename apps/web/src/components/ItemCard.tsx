import { ATTRS, ATTR_NAMES, RARITY_NAMES, SLOT_NAMES, type Item } from '@sgz/core';

const pct = (v: number) => `${(v * 100).toFixed(1).replace(/\.0$/, '')}%`;

function lines(item: Item): string[] {
  const out: string[] = [];
  if (item.slot === 'weapon') out.push(`傷害:${item.minDamage}–${item.maxDamage}`);
  if (item.armor > 0) out.push(`護甲:${item.armor}`);
  if (item.block > 0) out.push(`格擋:${pct(item.block)}`);
  for (const a of ATTRS) if (item.attrs[a]) out.push(`${ATTR_NAMES[a]}:+${item.attrs[a]}`);
  if (item.crit > 0) out.push(`暴擊率:+${pct(item.crit)}`);
  return out;
}

function avgDamage(i?: Item) {
  return i ? (i.minDamage + i.maxDamage) / 2 : 0;
}

/** 與已裝備物品的差異。正數代表這件比較好。 */
export function compare(item: Item, worn?: Item): Array<{ label: string; diff: string; sign: number }> {
  const rows: Array<{ label: string; diff: number; fmt: (n: number) => string }> = [];
  if (item.slot === 'weapon') rows.push({ label: '平均傷害', diff: avgDamage(item) - avgDamage(worn), fmt: (n) => n.toFixed(1) });
  rows.push({ label: '護甲', diff: item.armor - (worn?.armor ?? 0), fmt: (n) => `${n}` });
  rows.push({ label: '格擋', diff: item.block - (worn?.block ?? 0), fmt: pct });
  rows.push({ label: '暴擊率', diff: item.crit - (worn?.crit ?? 0), fmt: pct });
  for (const a of ATTRS) rows.push({ label: ATTR_NAMES[a], diff: (item.attrs[a] ?? 0) - (worn?.attrs[a] ?? 0), fmt: (n) => `${n}` });
  return rows
    .filter((r) => Math.abs(r.diff) > 1e-9)
    .map((r) => ({ label: r.label, sign: Math.sign(r.diff), diff: `${r.diff > 0 ? '+' : '-'}${r.fmt(Math.abs(r.diff))}` }));
}

export function ItemCard({ item, worn, level }: { item: Item; worn?: Item; level?: number }) {
  const diffs = worn && worn.id !== item.id ? compare(item, worn) : [];
  const tooLow = level !== undefined && level < item.levelReq;
  return (
    <div className="item-card">
      <div className={`item-name rarity-${item.rarity}`}>{item.refine ? `+${item.refine} ` : ''}{item.name}</div>
      <div className="item-sub">
        {RARITY_NAMES[item.rarity]} · {SLOT_NAMES[item.slot]}
      </div>
      {lines(item).map((l) => (
        <div key={l}>{l}</div>
      ))}
      <div className={tooLow ? 'item-req bad' : 'item-req'}>需求等級:{item.levelReq}</div>
      <div className="item-sub">出售價:{item.sellValue} 金幣</div>
      {diffs.length > 0 && (
        <div className="item-compare">
          <div className="item-sub">與已裝備的「{worn!.name}」比較:</div>
          {diffs.map((d) => (
            <div key={d.label} className={d.sign > 0 ? 'good' : 'bad'}>
              {d.label} {d.diff}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
