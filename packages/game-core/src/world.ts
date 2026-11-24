import type { BalanceConfig } from './config';

/** 兩座城之間的跳數(廣度優先搜尋)。不連通回傳 null。 */
export function hops(from: string, to: string, graph: ReadonlyMap<string, readonly string[]>): number | null {
  if (from === to) return 0;
  const seen = new Set([from]);
  let frontier = [from];
  let d = 0;
  while (frontier.length) {
    d += 1;
    const next: string[] = [];
    for (const c of frontier) {
      for (const n of graph.get(c) ?? []) {
        if (seen.has(n)) continue;
        if (n === to) return d;
        seen.add(n);
        next.push(n);
      }
    }
    frontier = next;
  }
  return null;
}

export function travelCost(hopCount: number, playerLevel: number, cfg: BalanceConfig): number {
  return hopCount * (cfg.travel.goldPerHop + cfg.travel.goldPerLevel * playerLevel);
}

export function travelMs(hopCount: number, cfg: BalanceConfig): number {
  return Math.round((hopCount * cfg.travel.minutesPerHop * 60_000) / Math.max(0.0001, cfg.gameSpeed));
}

/** 擂台冷卻(毫秒)。 */
export function arenaCooldownMs(won: boolean, cfg: BalanceConfig): number {
  const m = won ? cfg.arena.cooldownWinMinutes : cfg.arena.cooldownLossMinutes;
  return Math.round((m * 60_000) / Math.max(0.0001, cfg.gameSpeed));
}

export function shopRefreshMs(cfg: BalanceConfig): number {
  return Math.round((cfg.shop.refreshMinutes * 60_000) / Math.max(0.0001, cfg.gameSpeed));
}

/** 名望的稱號(在野也能累積;和勢力裡的官階是兩回事)。 */
export const RANKS: ReadonlyArray<{ name: string; fame: number }> = [
  { name: '布衣', fame: 0 },
  { name: '鄉里知名', fame: 100 },
  { name: '郡中名士', fame: 500 },
  { name: '州郡名士', fame: 1500 },
  { name: '海內名士', fame: 4000 },
  { name: '天下名士', fame: 10000 },
];

export function rankOf(fame: number): { name: string; next: { name: string; fame: number } | null } {
  let idx = 0;
  for (let i = 0; i < RANKS.length; i++) if (fame >= RANKS[i]!.fame) idx = i;
  return { name: RANKS[idx]!.name, next: RANKS[idx + 1] ?? null };
}
