import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, type CharacterView } from '../api';
import type { SkillsView, TacticRule } from '../api6';
import { Scene } from '../components/Art';
import { useAction, useGame } from '../game';

type Tab = 'class' | 'tree' | 'tactics';
const FAMILY_NAME: Record<string, string> = { wu: '武人', fang: '方士', yi: '醫官', gong: '射手' };
const ROLE_NAME: Record<string, string> = { tank: '盾兵', dps: '猛將', healer: '軍醫', support: '軍師' };

/** 兵法:職業(轉職)、技能樹、戰術(行動判斷)。 */
export function Skills() {
  const { char, setChar } = useGame();
  const [data, setData] = useState<SkillsView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('class');
  const [note, setNote] = useState<string | null>(null);
  const { run, busy, error } = useAction();

  const load = useCallback(async () => {
    try {
      setData(await api<SkillsView>('GET', '/api/skills'));
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : '讀取失敗');
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load, char.level]);

  const act = async (url: string, body: unknown, msg: string) => {
    const r = await run(() => api<{ skills: SkillsView; character?: CharacterView }>('POST', url, body));
    if (r) {
      setData(r.skills);
      if (r.character) setChar(r.character);
      setNote(msg);
    }
  };

  if (err) return <div className="panel"><div className="error">{err}</div><button className="btn" onClick={() => void load()}>重試</button></div>;
  if (!data) return <div className="panel muted loading">讀取中…</div>;

  return (
    <div>
      <Scene kind="dojo" title="兵法" />
      <section className="panel">
        <div className="row" style={{ marginTop: 0 }}>
          <span>職業:<b>{data.class?.name ?? '尚未選擇'}</b>{data.class && <span className="tag">{ROLE_NAME[data.class.role]}</span>}</span>
          <span>氣力上限 <b>{data.maxSp}</b></span>
          <span>技能點 <b>{data.points.left}</b> / {data.points.total}</span>
        </div>
        <p className="muted small">兵法影響<b>隊伍戰鬥</b>(關隘、戰場、勢力戰)。戰鬥開始時氣力是滿的,出招要花氣力,每次行動回復一點。依「戰術」決定什麼時候用哪一招;沒有合適的招式就普通攻擊。單挑(出征、擂台)不使用技能。</p>
        {error && <div className="error">{error}</div>}
        {note && <div className="notice-travel">{note}</div>}
        <div className="tabs">
          {([['class', '職業'], ['tree', '技能樹'], ['tactics', '戰術']] as Array<[Tab, string]>).map(([k, l]) => (
            <button key={k} className={tab === k ? 'tab on' : 'tab'} onClick={() => { setTab(k); setNote(null); }}>{l}</button>
          ))}
        </div>
        {tab === 'class' && <ClassTab data={data} busy={busy} onChoose={(id, name) => void act('/api/skills/class', { classId: id }, `成為「${name}」!`)} />}
        {tab === 'tree' && <TreeTab data={data} busy={busy} gold={char.gold} onLearn={(id, name) => void act('/api/skills/learn', { skillId: id }, `學會了「${name}」。`)} onRespec={() => { if (window.confirm(`花 ${data.respecCost.toLocaleString()} 金幣忘掉所有技能,重新分配技能點?`)) void act('/api/skills/respec', {}, '技能已重置,技能點已退還。'); }} />}
        {tab === 'tactics' && <TacticsTab data={data} busy={busy} onSave={(kind, ownerId, rules) => void act('/api/skills/tactics', { kind, ownerId, rules }, '戰術已儲存。')} onReset={(kind, ownerId) => void act('/api/skills/tactics/reset', { kind, ownerId }, '已還原成預設戰術。')} />}
      </section>
    </div>
  );
}

function ClassTab({ data, busy, onChoose }: { data: SkillsView; busy: boolean; onChoose: (id: string, name: string) => void }) {
  const bases = data.classes.filter((c) => c.tier === 0);
  return (
    <div>
      <p className="small">8 級可以選一個<b>本職</b>(只能選一次);到了 20–25 級可以<b>轉職</b>成進階職業。氣力係數越高,氣力越多。</p>
      <div className="cities">
        {bases.map((b) => (
          <div key={b.id} className="city">
            <div className="city-name">{FAMILY_NAME[b.family]}路線</div>
            {[b, ...data.classes.filter((c) => c.parent === b.id)].map((c) => (
              <div key={c.id} className={data.class?.id === c.id ? 'class-card here' : 'class-card'}>
                <div><b>{c.name}</b> <span className="tag">{c.tier === 0 ? '本職' : '進階'}</span> <span className="tag">{ROLE_NAME[c.role]}</span> {data.class?.id === c.id && <span className="tag">目前</span>}</div>
                <div className="small muted">{c.desc}</div>
                <div className="small">等級 {c.minLevel}+ · 氣力係數 ×{c.coe}{c.passive.dmg ? ` · 傷害 +${Math.round(c.passive.dmg * 100)}%` : ''}{c.passive.armor ? ` · 護甲 +${Math.round(c.passive.armor * 100)}%` : ''}{c.passive.taken ? ` · 受到的傷害 −${Math.round(c.passive.taken * 100)}%` : ''}</div>
                {data.class?.id !== c.id && (
                  <div className="row" style={{ margin: '2px 0' }}>
                    <button className="btn primary" disabled={busy || !c.canChoose} onClick={() => onChoose(c.id, c.name)}>{c.tier === 0 ? '選擇' : '轉職'}</button>
                    {c.block && <span className="bad small">{c.block}</span>}
                  </div>
                )}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function TreeTab({ data, busy, gold, onLearn, onRespec }: { data: SkillsView; busy: boolean; gold: number; onLearn: (id: string, name: string) => void; onRespec: () => void }) {
  const names = useMemo(() => new Map(data.catalog.map((s) => [s.id, s.name])), [data.catalog]);
  if (!data.class) return <div className="muted">要先選擇職業,才有技能樹。</div>;
  const groups = [...new Set(data.skills.map((s) => s.from))];
  const className = (id: string) => data.classes.find((c) => c.id === id)?.name ?? id;
  return (
    <div>
      <div className="row">
        <span>剩餘技能點 <b>{data.points.left}</b>(每級 1 點,從 5 級開始)</span>
        <button className="btn" disabled={busy || data.points.spent === 0 || gold < data.respecCost} onClick={onRespec}>洗點({data.respecCost.toLocaleString()} 金幣)</button>
      </div>
      {groups.map((g) => (
        <div key={g}>
          <h3>{className(g)}</h3>
          <table className="table">
            <tbody>
              {data.skills.filter((s) => s.from === g).map((s) => (
                <tr key={s.id} style={{ opacity: s.learned && !s.active ? 0.5 : 1 }}>
                  <td>
                    <b>{s.name}</b> <span className="tag">{s.school === 'magic' ? '法術' : '武技'}</span>
                    <div className="small muted">{s.desc}</div>
                    {s.need.length > 0 && <div className="small muted">前置:{s.need.map((n) => names.get(n)).join('、')}</div>}
                  </td>
                  <td className="small">氣力 {s.sp}{s.cd ? ` · 冷卻 ${s.cd}` : ''}</td>
                  <td className="small">{s.cost} 點</td>
                  <td>
                    {s.learned ? <span className={s.active ? 'good' : 'muted'}>{s.active ? '已學會' : '已學會(目前職業用不了)'}</span> : <button className="btn primary" disabled={busy || !s.canLearn} onClick={() => onLearn(s.id, s.name)}>學習</button>}
                    {!s.learned && s.block && <div className="bad small">{s.block}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}

function RuleEditor({
  title, available, rules, custom, conds, max, busy, onSave, onReset,
}: {
  title: string;
  available: Array<{ id: string; name: string; sp: number }>;
  rules: TacticRule[];
  custom: boolean;
  conds: SkillsView['conds'];
  max: number;
  busy: boolean;
  onSave: (rules: TacticRule[]) => void;
  onReset: () => void;
}) {
  const [draft, setDraft] = useState<TacticRule[]>(rules);
  useEffect(() => setDraft(rules), [rules]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(rules);
  const info = (c: string) => conds.find((x) => x.id === c);
  const set = (i: number, patch: Partial<TacticRule>) => setDraft(draft.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= draft.length) return;
    const next = [...draft];
    [next[i], next[j]] = [next[j]!, next[i]!];
    setDraft(next);
  };
  return (
    <div className="tactic-box">
      <h3 style={{ marginTop: 0 }}>{title} <span className="tag">{custom ? '自訂' : '預設'}</span></h3>
      {available.length === 0 && <div className="muted small">還沒有可以用的技能,會一律普通攻擊。</div>}
      <ol className="tactic-list">
        {draft.map((r, i) => {
          const ci = info(r.cond);
          return (
            <li key={i} className="row" style={{ margin: '3px 0' }}>
              <span className="muted small">{i + 1}.</span>
              <select value={r.cond} onChange={(e) => set(i, { cond: e.target.value, value: info(e.target.value)?.needsValue ? Math.max(info(e.target.value)!.min, r.value) : 0 })} aria-label="條件">
                {conds.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
              {ci?.needsValue && <input className="num" type="number" min={ci.min} max={ci.max} value={r.value} onChange={(e) => set(i, { value: Number(e.target.value) })} aria-label="數值" />}
              {ci?.needsValue && <span className="small">{ci.unit}</span>}
              <span className="small">時,使用</span>
              <select value={r.skill} onChange={(e) => set(i, { skill: e.target.value })} aria-label="技能">
                {available.map((s) => <option key={s.id} value={s.id}>{s.name}({s.sp})</option>)}
                {!available.some((s) => s.id === r.skill) && <option value={r.skill}>(不能用)</option>}
              </select>
              <button className="btn" disabled={i === 0} onClick={() => move(i, -1)} aria-label="上移">↑</button>
              <button className="btn" disabled={i === draft.length - 1} onClick={() => move(i, 1)} aria-label="下移">↓</button>
              <button className="btn" onClick={() => setDraft(draft.filter((_, k) => k !== i))} aria-label="刪除">✕</button>
            </li>
          );
        })}
      </ol>
      <div className="small muted">由上往下檢查,第一條「條件成立且氣力、冷卻允許」的就用;都不成立就普通攻擊。</div>
      <div className="row">
        <button className="btn" disabled={draft.length >= max || available.length === 0} onClick={() => setDraft([...draft, { cond: 'always', value: 0, skill: available[0]!.id }])}>新增一條</button>
        <button className="btn primary" disabled={busy || !dirty} onClick={() => onSave(draft)}>儲存</button>
        <button className="btn" disabled={busy || (!custom && !dirty)} onClick={() => { onReset(); }}>還原預設</button>
      </div>
    </div>
  );
}

function TacticsTab({ data, busy, onSave, onReset }: { data: SkillsView; busy: boolean; onSave: (kind: 'char' | 'merc', ownerId: string, rules: TacticRule[]) => void; onReset: (kind: 'char' | 'merc', ownerId: string) => void }) {
  const cat = new Map(data.catalog.map((s) => [s.id, s]));
  const mine = data.skills.filter((s) => s.active).map((s) => ({ id: s.id, name: s.name, sp: s.sp }));
  const of = (ids: string[]) => ids.map((id) => ({ id, name: cat.get(id)?.name ?? id, sp: cat.get(id)?.sp ?? 0 }));
  return (
    <div>
      <p className="small">戰術就是「行動判斷」:告訴自己和部將,什麼情況用哪一招。最多 {data.maxTactics} 條。</p>
      {data.class ? (
        <RuleEditor title="我的戰術" available={mine} rules={data.tactics.rules} custom={data.tactics.custom} conds={data.conds} max={data.maxTactics} busy={busy} onSave={(r) => onSave('char', '', r)} onReset={() => onReset('char', '')} />
      ) : (
        <div className="muted">選了職業才能設定自己的戰術。</div>
      )}
      <h3>部將</h3>
      {data.mercs.length === 0 && <div className="muted">你還沒有部將。</div>}
      {data.mercs.map((m) => (
        <div key={m.id}>
          <RuleEditor title={`${m.name}(${ROLE_NAME[m.role]} Lv.${m.level})`} available={of(m.skills)} rules={m.tactics} custom={m.custom} conds={data.conds} max={data.maxTactics} busy={busy} onSave={(r) => onSave('merc', m.id, r)} onReset={() => onReset('merc', m.id)} />
          <div className="muted small">部將每 5 級自動學會一招{m.nextUnlock ? `;${m.nextLevel} 級會學「${cat.get(m.nextUnlock)?.name}」` : '(已全部學會)'}。</div>
        </div>
      ))}
    </div>
  );
}
