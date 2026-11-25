import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { api, ApiError, auth, type CharacterView } from './api';

export type ToastKind = 'gold' | 'jade' | 'fame' | 'exp' | 'level' | 'title' | 'spend' | 'info';
export interface Toast { id: number; kind: ToastKind; text: string }

interface GameCtx {
  /** 畫面右上角的浮動提示(獲得金幣、升級等) */
  toasts: Toast[];
  toast: (kind: ToastKind, text: string) => void;
  char: CharacterView;
  refresh: () => Promise<void>;
  setChar: (c: CharacterView, quiet?: boolean) => void;
  logout: () => void;
  /** 伺服器現在的時間(毫秒),依載入時的時間差校正 */
  serverNow: () => number;
  /** 載入角色資料的客戶端時間,用來計算倒數 */
  fetchedAt: number;
}

const Ctx = createContext<GameCtx | null>(null);

export function useGame(): GameCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useGame must be used inside GameProvider');
  return c;
}

export function GameProvider({ initial, onLogout, children }: { initial: CharacterView; onLogout: () => void; children: ReactNode }) {
  const [char, setCharState] = useState(initial);
  const [fetchedAt, setFetchedAt] = useState(() => Date.now());
  const offset = useRef(initial.serverTime - Date.now());
  const prev = useRef(initial);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);

  const toast = useCallback((kind: ToastKind, text: string) => {
    const id = ++seq.current;
    setToasts((t) => [...t.slice(-5), { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'level' || kind === 'title' ? 4200 : 2800);
  }, []);

  const setChar = useCallback((c: CharacterView, quiet = false) => {
    offset.current = c.serverTime - Date.now();
    setFetchedAt(Date.now());
    setCharState(c);
    // 跟上一次的角色資料比,有變化就跳提示:所有頁面共用,不必各自處理
    const p = prev.current;
    prev.current = c;
    if (p.id !== c.id || quiet) return;
    const n = (v: number) => Math.abs(v).toLocaleString();
    if (c.level > p.level) toast('level', `升到 ${c.level} 級`);
    else if (c.exp > p.exp) toast('exp', `經驗 +${n(c.exp - p.exp)}`);
    if (c.gold !== p.gold) toast(c.gold > p.gold ? 'gold' : 'spend', `金幣 ${c.gold > p.gold ? '+' : '−'}${n(c.gold - p.gold)}`);
    if (c.jade !== p.jade) toast(c.jade > p.jade ? 'jade' : 'spend', `玉石 ${c.jade > p.jade ? '+' : '−'}${n(c.jade - p.jade)}`);
    if (c.fame > p.fame) toast('fame', `名望 +${n(c.fame - p.fame)}`);
    if (c.title && c.title !== p.title) toast('title', `從今以後,人稱「${c.title}」`);
    if (c.rank !== p.rank) toast('title', `名望稱號:${c.rank}`);
  }, [toast]);

  const refresh = useCallback(async () => {
    setChar(await api<CharacterView>('GET', '/api/character'));
  }, [setChar]);

  const logout = useCallback(() => {
    void api('POST', '/api/auth/logout').catch(() => {});
    auth.clear();
    onLogout();
  }, [onLogout]);

  // 點數回復到下一點時自動重新讀取
  const ms = char.points.action.msToNext;
  useEffect(() => {
    if (ms === null) return;
    const t = setTimeout(() => void refresh().catch(() => {}), ms + 500);
    return () => clearTimeout(t);
  }, [ms, fetchedAt, refresh]);

  return (
    <Ctx.Provider value={{ toasts, toast, char, refresh, setChar, logout, serverNow: () => Date.now() + offset.current, fetchedAt }}>
      {children}
    </Ctx.Provider>
  );
}

/** 每秒更新一次的時間戳,給倒數計時使用。 */
export function useTick(intervalMs = 1000): number {
  const [n, setN] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setN(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return n;
}

/** 執行會改資料的動作:防止連點、顯示錯誤。 */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    if (busy) return undefined;
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '發生未預期的錯誤');
      return undefined;
    } finally {
      setBusy(false);
    }
  }, [busy]);
  return { run, busy, error, setError };
}

export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(s / 60);
  if (m >= 60) return `${Math.floor(m / 60)} 小時 ${m % 60} 分`;
  return m > 0 ? `${m} 分 ${String(s % 60).padStart(2, '0')} 秒` : `${s} 秒`;
}
