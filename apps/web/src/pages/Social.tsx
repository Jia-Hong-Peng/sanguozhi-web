import { useCallback, useEffect, useState } from 'react';
import { api, type CharacterView } from '../api';
import type {
  AchievementsView,
  BoardView,
  DailyView,
  FeedView,
  GuildSummary,
  JadeView,
  MailView,
  MyGuild,
} from '../api4';
import { Avatar, Scene } from '../components/Art';
import { ItemCard } from '../components/ItemCard';
import { formatDuration, useAction, useGame, useTick } from '../game';

function useLoad<T>(url: string) {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const load = useCallback(async () => {
    try {
      setData(await api<T>('GET', url));
      setAt(Date.now());
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : '讀取失敗');
    }
  }, [url]);
  useEffect(() => {
    void load();
  }, [load]);
  return { data, setData, err, load, at };
}

const when = (t: number) => new Date(t).toLocaleString('zh-TW', { hour12: false });

/* ───────── 郵箱 ───────── */
export function Mailbox() {
  const { setChar } = useGame();
  const { data, setData, err, load } = useLoad<MailView>('/api/mail');
  const { run, busy, error } = useAction();

  const act = async (url: string, body?: unknown) => {
    const r = await run(() => api<{ mail: MailView; character: CharacterView }>('POST', url, body));
    if (r) {
      setData(r.mail);
      setChar(r.character);
    }
  };

  if (err) return <div className="panel"><div className="error">{err}</div><button className="btn" onClick={() => void load()}>重試</button></div>;
  if (!data) return <div className="panel muted loading">讀取中…</div>;
  return (
    <div>
      <Scene kind="gate" title="郵箱" />
      <section className="panel">
        <p className="muted small">拍賣成交的金幣與物品、流標退回的物品都會寄到這裡。物品需要背包有空位才能領取。</p>
        {error && <div className="error">{error}</div>}
        <div className="row">
          <button className="btn primary" disabled={busy || data.mails.length === 0} onClick={() => void act('/api/mail/claim-all')}>全部領取</button>
          <span className="muted small">{data.mails.length} 封未領取</span>
        </div>
        {data.mails.length === 0 && <div className="muted">沒有未領取的信件。</div>}
        <div className="stock">
          {data.mails.map((m) => (
            <div key={m.id} className="stock-row">
              <div style={{ flex: 1 }}>
                <div>{m.note}</div>
                <div className="small muted">{when(m.createdAt)}</div>
                {m.kind === 'gold' ? <b>{m.gold.toLocaleString()} 金幣</b> : m.item && <ItemCard item={m.item} />}
              </div>
              <button className="btn primary" disabled={busy} onClick={() => void act('/api/mail/claim', { mailId: m.id })}>領取</button>
            </div>
          ))}
        </div>
        {data.recent.length > 0 && (
          <>
            <h3>最近領取</h3>
            <ul className="small muted">
              {data.recent.map((m) => <li key={m.id}>{m.note}:{m.kind === 'gold' ? `${m.gold.toLocaleString()} 金幣` : m.item?.name}</li>)}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}

/* ───────── 小隊 ───────── */
export function Guild() {
  const { char, setChar } = useGame();
  const mine = useLoad<MyGuild>('/api/guild');
  const [q, setQ] = useState('');
  const [list, setList] = useState<GuildSummary[] | null>(null);
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('1000');
  const [notice, setNotice] = useState('');
  const [post, setPost] = useState('');
  const { run, busy, error } = useAction();

  const search = useCallback(async () => {
    try {
      setList((await api<{ guilds: GuildSummary[] }>('GET', `/api/guilds?q=${encodeURIComponent(q)}`)).guilds);
    } catch {
      setList([]);
    }
  }, [q]);
  useEffect(() => {
    if (mine.data && !mine.data.guild) void search();
  }, [mine.data, search]);

  const act = async (url: string, body?: unknown) => {
    const r = await run(() => api<MyGuild & { character?: CharacterView }>('POST', url, body));
    if (r) {
      mine.setData({ guild: r.guild, config: r.config });
      if (r.character) setChar(r.character);
      else setChar(await api<CharacterView>('GET', '/api/character'));
    }
  };

  if (mine.err) return <div className="panel"><div className="error">{mine.err}</div><button className="btn" onClick={() => void mine.load()}>重試</button></div>;
  if (!mine.data) return <div className="panel muted loading">讀取中…</div>;
  const { guild, config } = mine.data;

  if (!guild) {
    return (
      <div>
        <Scene kind="tavern" title="小隊" />
        <section className="panel">
          <p>小隊成員捐獻金幣可以提升小隊等級,每級讓出征、擂台、關隘的金幣與經驗多 1%(最高 4%)。</p>
          {error && <div className="error">{error}</div>}
          <h3>創立小隊</h3>
          <div className="row">
            <input value={name} maxLength={config.nameMax} placeholder={`${config.nameMin}–${config.nameMax} 個字`} onChange={(e) => setName(e.target.value)} aria-label="小隊名稱" />
            <button className="btn primary" disabled={busy || char.level < config.minLevel || char.gold < config.createCost || name.trim().length < config.nameMin} onClick={() => void act('/api/guild/create', { name })}>
              創立({config.createCost.toLocaleString()} 金幣)
            </button>
            {char.level < config.minLevel && <span className="bad small">需要等級 {config.minLevel}</span>}
          </div>
          <h3>加入小隊</h3>
          <div className="row">
            <input value={q} placeholder="搜尋小隊名稱" onChange={(e) => setQ(e.target.value)} aria-label="搜尋小隊" />
            <button className="btn" onClick={() => void search()}>搜尋</button>
          </div>
          <table className="table">
            <thead><tr><th>小隊</th><th>隊長</th><th>等級</th><th>人數</th><th /></tr></thead>
            <tbody>
              {list?.map((g) => (
                <tr key={g.id}>
                  <td><b>{g.name}</b>{g.faction && <span className="tag">{g.faction.name}</span>}</td>
                  <td>{g.leaderName}</td>
                  <td>{g.level}</td>
                  <td>{g.members} / {g.capacity}</td>
                  <td><button className="btn" disabled={busy || g.members >= g.capacity} onClick={() => void act('/api/guild/join', { guildId: g.id })}>加入</button></td>
                </tr>
              ))}
              {list && list.length === 0 && <tr><td colSpan={5} className="muted">沒有找到小隊。</td></tr>}
            </tbody>
          </table>
        </section>
      </div>
    );
  }

  const isLeader = guild.myRole === 'leader';
  const canManage = guild.myRole !== 'member';
  return (
    <div>
      <Scene kind="tavern" title={`小隊:${guild.name}${guild.faction ? `(${guild.faction.name})` : ''}`} />
      <section className="panel">
        {error && <div className="error">{error}</div>}
        <div>
          等級 <b>{guild.level}</b> · 成員 {guild.members} / {guild.capacity} · 隊長 {guild.leaderName} · 我的職位:{guild.myRoleName}
        </div>
        <div>
          加成:金幣 +{Math.round(guild.bonus.gold * 100)}% · 經驗 +{Math.round(guild.bonus.exp * 100)}% · 累計捐獻 {guild.donatedTotal.toLocaleString()}
          {guild.nextLevelAt !== null ? `(升級需要 ${guild.nextLevelAt.toLocaleString()})` : '(已達最高等級)'}
        </div>
        <div className="small muted">{guild.faction ? `這個小隊效力於${guild.faction.name}(隊長仕官的勢力),會代表這個勢力參加勢力戰。已仕官於別的勢力的人不能加入。` : '這個小隊還沒有效力任何勢力(隊長沒有仕官);隊長到官府仕官後,小隊就會效力於那個勢力。'}</div>
        <div className="notice-travel">公告:{guild.notice || '(沒有公告)'}</div>
        <div className="row">
          <input className="num" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="捐獻金額" />
          <button className="btn primary" disabled={busy || !(Number(amount) >= config.minDonation) || Number(amount) > char.gold} onClick={() => void act('/api/guild/donate', { amount: Number(amount) })}>捐獻金幣</button>
          <span className="muted small">我已捐 {guild.myDonated.toLocaleString()}(最低 {config.minDonation})</span>
        </div>
        {canManage && (
          <div className="row">
            <input value={notice} maxLength={config.messageMax} placeholder="新的公告" onChange={(e) => setNotice(e.target.value)} aria-label="公告" />
            <button className="btn" disabled={busy} onClick={() => void act('/api/guild/notice', { text: notice })}>更新公告</button>
          </div>
        )}
        <h3>成員</h3>
        <table className="table">
          <thead><tr><th /><th>名稱</th><th>等級</th><th>官職</th><th>職位</th><th>捐獻</th><th /></tr></thead>
          <tbody>
            {guild.memberList.map((m) => (
              <tr key={m.id}>
                <td><Avatar index={m.avatar} gender={m.gender as 'male' | 'female'} size={32} /></td>
                <td><b>{m.name}</b>{m.isMe && ' (我)'}{m.npc && <span className="tag">NPC</span>}</td>
                <td>{m.level}</td>
                <td>{m.rank}</td>
                <td>{m.roleName}</td>
                <td>{m.donated.toLocaleString()}</td>
                <td>
                  {isLeader && !m.isMe && (
                    <>
                      <button className="btn" disabled={busy} onClick={() => void act('/api/guild/role', { targetId: m.id, role: m.role === 'officer' ? 'member' : 'officer' })}>{m.role === 'officer' ? '降為成員' : '任命幹部'}</button>{' '}
                      <button className="btn" disabled={busy} onClick={() => { if (window.confirm(`把隊長讓給 ${m.name}?`)) void act('/api/guild/transfer', { targetId: m.id }); }}>轉讓</button>{' '}
                    </>
                  )}
                  {canManage && !m.isMe && m.role === 'member' && (
                    <button className="btn" disabled={busy} onClick={() => { if (window.confirm(`逐出 ${m.name}?`)) void act('/api/guild/kick', { targetId: m.id }); }}>逐出</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <h3>留言板</h3>
        <div className="row">
          <input value={post} maxLength={config.messageMax} placeholder="說點什麼" onChange={(e) => setPost(e.target.value)} aria-label="留言" />
          <button className="btn" disabled={busy || !post.trim()} onClick={() => { void act('/api/guild/post', { text: post }); setPost(''); }}>送出</button>
        </div>
        <ul className="small">
          {guild.messages.map((m) => <li key={m.id}><b>{m.name}</b>:{m.text} <span className="muted">{when(m.createdAt)}</span></li>)}
          {guild.messages.length === 0 && <li className="muted">還沒有留言。</li>}
        </ul>
        <div className="row">
          {isLeader ? (
            <button className="btn" disabled={busy} onClick={() => { if (window.confirm('解散小隊?所有成員都會離開,無法復原。')) void act('/api/guild/disband'); }}>解散小隊</button>
          ) : (
            <button className="btn" disabled={busy} onClick={() => { if (window.confirm('離開小隊?')) void act('/api/guild/leave'); }}>離開小隊</button>
          )}
        </div>
      </section>
    </div>
  );
}

/* ───────── 排行榜 ───────── */
export function Leaderboard() {
  const [board, setBoard] = useState('level');
  const { data, err, load } = useLoad<BoardView>(`/api/leaderboard/${board}`);
  const keys = data?.boards ?? [{ key: 'level', name: '等級' }];
  return (
    <div>
      <Scene kind="arena" title="排行榜" />
      <section className="panel">
        <div className="tabs">
          {keys.map((b) => <button key={b.key} className={board === b.key ? 'tab on' : 'tab'} onClick={() => setBoard(b.key)}>{b.name}</button>)}
        </div>
        {err && <div className="error">{err} <button className="btn" onClick={() => void load()}>重試</button></div>}
        {!data && !err && <div className="muted loading">讀取中…</div>}
        {data && (
          <table className="table">
            <thead><tr><th>名次</th><th /><th>名稱</th><th>{board === 'guild' ? '說明' : '等級 / 官職'}</th><th>小隊</th><th>{data.name}</th></tr></thead>
            <tbody>
              {data.entries.map((e) => (
                <tr key={e.id} className={e.isMe ? 'me' : ''} style={e.isMe ? { background: '#e0c890' } : undefined}>
                  <td>{e.rank}</td>
                  <td>{board !== 'guild' && <Avatar index={e.avatar} gender={e.gender as 'male' | 'female'} size={28} />}</td>
                  <td><b>{e.name}</b>{e.npc && <span className="tag">NPC</span>}</td>
                  <td>{board === 'guild' ? e.title : `Lv.${e.level} ${e.title}`}</td>
                  <td>{e.guild ?? ''}</td>
                  <td>{e.value.toLocaleString()} {data.unit}</td>
                </tr>
              ))}
              {data.entries.length === 0 && <tr><td colSpan={6} className="muted">還沒有資料。</td></tr>}
            </tbody>
          </table>
        )}
        {data?.me && data.me.rank > 50 && <div className="small">你的名次:第 {data.me.rank} 名({data.me.value.toLocaleString()} {data.unit})</div>}
      </section>
    </div>
  );
}

/* ───────── 成就 ───────── */
export function Achievements() {
  const { setChar } = useGame();
  const { data, setData, err, load } = useLoad<AchievementsView>('/api/achievements');
  const { run, busy, error } = useAction();
  const claim = async (id: string) => {
    const r = await run(() => api<AchievementsView & { character: CharacterView }>('POST', '/api/achievements/claim', { id }));
    if (r) {
      setData(r);
      setChar(r.character);
    }
  };
  if (err) return <div className="panel"><div className="error">{err}</div><button className="btn" onClick={() => void load()}>重試</button></div>;
  if (!data) return <div className="panel muted loading">讀取中…</div>;
  const cats = [...new Set(data.achievements.map((a) => a.category))];
  return (
    <div>
      <Scene kind="peak" title="成就" />
      <section className="panel">
        <div>已完成 <b>{data.done}</b> / {data.total} · 可領取 {data.unclaimed}</div>
        {error && <div className="error">{error}</div>}
        {cats.map((c) => (
          <div key={c}>
            <h3>{c}</h3>
            <table className="table">
              <tbody>
                {data.achievements.filter((a) => a.category === c).map((a) => (
                  <tr key={a.id} style={{ opacity: a.claimed ? 0.6 : 1 }}>
                    <td><b>{a.name}</b><div className="small muted">{a.description}</div></td>
                    <td className="small">{a.progress.toLocaleString()} / {a.target.toLocaleString()}</td>
                    <td className="small">{a.reward.jade > 0 && `${a.reward.jade} 玉石 `}{a.reward.gold > 0 && `${a.reward.gold.toLocaleString()} 金幣`}</td>
                    <td>
                      {a.claimed ? <span className="muted">已領取</span> : <button className="btn primary" disabled={busy || !a.done} onClick={() => void claim(a.id)}>領取</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </section>
    </div>
  );
}

/* ───────── 玉石商人 ───────── */
export function JadeMerchant() {
  const { char, setChar } = useGame();
  const { data, setData, err, load } = useLoad<JadeView>('/api/jade');
  const [name, setName] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const { run, busy, error } = useAction();
  const buy = async (skuId: string, label: string) => {
    const r = await run(() => api<{ shop: JadeView; character: CharacterView }>('POST', '/api/jade/buy', { skuId, name }));
    if (r) {
      setData(r.shop);
      setChar(r.character);
      setNote(`已購買:${label}`);
    }
  };
  if (err) return <div className="panel"><div className="error">{err}</div><button className="btn" onClick={() => void load()}>重試</button></div>;
  if (!data) return <div className="panel muted loading">讀取中…</div>;
  return (
    <div>
      <Scene kind="market" title="玉石商人" />
      <section className="panel">
        <p>玉石無法用金幣購買,只能從任務、關隘、成就與簽到取得。持有玉石:<b>{char.jade}</b></p>
        {error && <div className="error">{error}</div>}
        {note && <div className="notice-travel">{note}</div>}
        <table className="table">
          <tbody>
            {data.skus.map((s) => (
              <tr key={s.id}>
                <td><b>{s.name}</b><div className="small muted">{s.description}</div></td>
                <td>{s.cost} 玉石</td>
                <td>
                  {s.kind === 'rename' && <input value={name} maxLength={8} placeholder="新名稱" onChange={(e) => setName(e.target.value)} aria-label="新名稱" />}{' '}
                  <button className="btn primary" disabled={busy || s.soldOut || char.jade < s.cost || (s.kind === 'rename' && name.trim().length < 2)} onClick={() => void buy(s.id, s.name)}>
                    {s.soldOut ? (s.kind === 'cooldown' ? '現在不需要' : '已達上限') : '購買'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

/* ───────── 簽到與活動(總覽頂端) ───────── */
export function DailyBanner() {
  const { char, setChar, fetchedAt } = useGame();
  const { data, setData } = useLoad<DailyView>('/api/daily');
  const { run, busy, error } = useAction();
  const [msg, setMsg] = useState<string | null>(null);
  useTick();
  if (!data) return null;
  const claim = async () => {
    const r = await run(() => api<{ reward: { gold: number; jade: number; streak: number }; daily: DailyView; character: CharacterView }>('POST', '/api/daily/claim'));
    if (r) {
      setData(r.daily);
      setChar(r.character);
      setMsg(`簽到成功:${r.reward.gold.toLocaleString()} 金幣${r.reward.jade ? `、${r.reward.jade} 玉石` : ''}(連續 ${r.reward.streak} 天)`);
    }
  };
  const remain = data.readyAt - (char.serverTime + (Date.now() - fetchedAt));
  return (
    <section className="panel">
      {char.guild && <div className="small">小隊:<b>{char.guild.name}</b>(Lv.{char.guild.level})</div>}
      {char.events.map((e) => <div key={e.id} className="notice-travel"><b>{e.name}</b>:{e.description}</div>)}
      <div className="row" style={{ marginTop: 0 }}>
        <b>每日簽到</b>
        <span className="small muted">連續 {data.currentStreak} 天(最長 {data.bestStreak}),今天可得 {data.preview.gold.toLocaleString()} 金幣{data.preview.jade ? `、${data.preview.jade} 玉石` : ''}</span>
        <button className="btn primary" disabled={busy || !data.available} onClick={() => void claim()}>
          {data.available ? '簽到' : `${formatDuration(Math.max(0, remain))} 後可再簽`}
        </button>
      </div>
      {data.firsts && (
        <div className="small muted">
          今日首勝(任何一場勝利)+{data.firsts.win.jade} 玉石:{data.firsts.win.done ? '已領' : '還沒'}
          {char.faction && <> · 今日第一道內政指令 +{data.firsts.gov.jade} 玉石:{data.firsts.gov.done ? '已領' : '還沒'}</>}
        </div>
      )}
      {msg && <div className="good small">{msg}</div>}
      {error && <div className="error">{error}</div>}
    </section>
  );
}

/* ───────── 江湖傳聞(總覽) ───────── */
/** 下一步建議:各系統現在可以做、但容易漏掉的事。沒有建議時不顯示。 */
export function HintPanel() {
  const { data, load } = useLoad<{ hints: Array<{ id: string; text: string; link: string }> }>('/api/hints');
  useEffect(() => {
    const t = setInterval(() => void load(), 60_000);
    return () => clearInterval(t);
  }, [load]);
  if (!data || data.hints.length === 0) return null;
  return (
    <section className="panel">
      <h3 style={{ marginTop: 0 }}>接下來可以做的事</h3>
      <ul className="small feed">
        {data.hints.map((h) => (
          <li key={h.id}>{h.text} <a href={h.link}>前往</a></li>
        ))}
      </ul>
    </section>
  );
}

export function FeedPanel() {
  const { data, load } = useLoad<FeedView>('/api/feed?limit=8');
  useTick(30_000);
  useEffect(() => {
    const t = setInterval(() => void load(), 30_000);
    return () => clearInterval(t);
  }, [load]);
  if (!data || data.feed.length === 0) return null;
  return (
    <section className="panel">
      <h3 style={{ marginTop: 0 }}>江湖傳聞</h3>
      <ul className="small feed">
        {data.feed.map((f, i) => (
          <li key={`${f.at}-${i}`}>{f.text} <span className="muted">{when(f.at)}</span></li>
        ))}
      </ul>
      <div className="muted small">這些是 NPC(江湖客)的動靜。他們會在拍賣行與市集買賣、在小隊聊天,但都不是真人玩家。</div>
    </section>
  );
}
