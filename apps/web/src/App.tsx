import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, ApiError, auth, type CharacterView } from './api';
import { Avatar } from './components/Art';
import { AVATAR_COUNT, LOOKS } from './components/Portrait';
import { GameProvider, useAction } from './game';
import { Layout } from './Layout';

type Stage =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'login' }
  | { kind: 'create' }
  | { kind: 'play'; char: CharacterView };

export function App() {
  const [stage, setStage] = useState<Stage>({ kind: 'loading' });

  const boot = useCallback(async () => {
    if (!auth.get()) return setStage({ kind: 'login' });
    try {
      const s = await api<{ hasCharacter: boolean }>('GET', '/api/session');
      if (!s.hasCharacter) return setStage({ kind: 'create' });
      setStage({ kind: 'play', char: await api<CharacterView>('GET', '/api/character') });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        auth.clear();
        return setStage({ kind: 'login' });
      }
      setStage({ kind: 'error', message: e instanceof Error ? e.message : '讀取失敗' });
    }
  }, []);

  useEffect(() => {
    void boot();
  }, [boot]);

  switch (stage.kind) {
    case 'loading':
      return <Splash text="讀取中…" />;
    case 'error':
      return (
        <Splash text={stage.message}>
          <button className="btn" onClick={() => { setStage({ kind: 'loading' }); void boot(); }}>重試</button>
        </Splash>
      );
    case 'login':
      return <AuthScreen onDone={boot} />;
    case 'create':
      return <CreateScreen onDone={boot} />;
    case 'play':
      return (
        <GameProvider initial={stage.char} onLogout={() => setStage({ kind: 'login' })}>
          <Layout />
        </GameProvider>
      );
  }
}

function Splash({ text, children }: { text: string; children?: React.ReactNode }) {
  return (
    <div className="splash">
      <div className="logo">三國志</div>
      <p>{text}</p>
      {children}
    </div>
  );
}

function AuthScreen({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const { run, busy, error } = useAction();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const r = await run(() => api<{ token: string }>('POST', mode === 'login' ? '/api/auth/login' : '/api/auth/register', { username, password }));
    if (r) {
      auth.set(r.token);
      onDone();
    }
  };

  return (
    <div className="splash">
      <div className="logo">三國志</div>
      <form className="panel auth" onSubmit={submit}>
        <h2>{mode === 'login' ? '登入' : '註冊新帳號'}</h2>
        <label>
          帳號
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" placeholder="3–20 個英數字或底線" />
        </label>
        <label>
          密碼
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} placeholder="至少 6 個字元" />
        </label>
        {error && <div className="error">{error}</div>}
        <button className="btn primary" disabled={busy}>{busy ? '處理中…' : mode === 'login' ? '登入' : '註冊'}</button>
        <button type="button" className="link" onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>
          {mode === 'login' ? '還沒有帳號?註冊' : '已經有帳號?登入'}
        </button>
      </form>
    </div>
  );
}

function CreateScreen({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState('');
  const [gender, setGender] = useState<'male' | 'female'>('male');
  const [avatar, setAvatar] = useState(0);
  const { run, busy, error } = useAction();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const r = await run(() => api<CharacterView>('POST', '/api/character', { name, gender, avatar }));
    if (r) onDone();
  };

  return (
    <div className="splash">
      <div className="logo">三國志</div>
      <form className="panel create" onSubmit={submit}>
        <h2>建立你的武將</h2>
        <p className="muted">西元 170 年,荊州新野。你是一名無名武將,身無長物,只有一把舊環首刀。</p>
        <label>
          武將名稱
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={8} placeholder="2–8 個字" />
        </label>
        <div className="row">
          <label className="radio"><input type="radio" checked={gender === 'male'} onChange={() => setGender('male')} /> 男</label>
          <label className="radio"><input type="radio" checked={gender === 'female'} onChange={() => setGender('female')} /> 女</label>
        </div>
        <div className="avatar-pick">
          {Array.from({ length: AVATAR_COUNT }, (_, i) => i).map((i) => (
            <button type="button" key={i} className={i === avatar ? 'avatar-opt on' : 'avatar-opt'} onClick={() => setAvatar(i)} aria-label={`肖像 ${i + 1}:${LOOKS[i]!.name}`} title={LOOKS[i]!.name}>
              <Avatar index={i} gender={gender} size={72} />
            </button>
          ))}
        </div>
        {error && <div className="error">{error}</div>}
        <button className="btn primary" disabled={busy || name.trim().length < 2}>{busy ? '建立中…' : '出發'}</button>
      </form>
    </div>
  );
}
