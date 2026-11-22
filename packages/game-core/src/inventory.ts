import type { BalanceConfig } from './config';

export interface Cell {
  page: number;
  cell: number;
}

export function bagCapacity(cfg: BalanceConfig): number {
  return cfg.inventory.pages * cfg.inventory.cols * cfg.inventory.rows;
}

export function cellsPerPage(cfg: BalanceConfig): number {
  return cfg.inventory.cols * cfg.inventory.rows;
}

export function isValidCell(c: Cell, cfg: BalanceConfig): boolean {
  return (
    Number.isInteger(c.page) &&
    Number.isInteger(c.cell) &&
    c.page >= 0 &&
    c.page < cfg.inventory.pages &&
    c.cell >= 0 &&
    c.cell < cellsPerPage(cfg)
  );
}

/** 找第一個空格;背包滿了回傳 null。 */
export function firstFreeCell(occupied: readonly Cell[], cfg: BalanceConfig): Cell | null {
  const used = new Set(occupied.map((c) => `${c.page}:${c.cell}`));
  for (let page = 0; page < cfg.inventory.pages; page++) {
    for (let cell = 0; cell < cellsPerPage(cfg); cell++) {
      if (!used.has(`${page}:${cell}`)) return { page, cell };
    }
  }
  return null;
}
