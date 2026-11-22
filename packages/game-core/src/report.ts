import type { CombatResult, RoundEvent } from './types';

export interface ReportNames {
  a: string;
  d: string;
}

function describe(e: RoundEvent, names: ReportNames): string {
  const att = e.actor === 'a' ? names.a : names.d;
  const def = e.actor === 'a' ? names.d : names.a;
  const prefix = e.double ? '趁勢再攻,' : '';
  if (e.kind === 'miss') return `${prefix}${att}攻擊落空。`;
  if (e.kind === 'dodge') return `${prefix}${att}攻擊${def},被${def}迴避。`;
  let line = e.crit
    ? `${prefix}${att}打出致命一擊,對${def}造成 ${e.damage} 點傷害。`
    : `${prefix}${att}攻擊${def},造成 ${e.damage} 點傷害。`;
  if (e.blocked) line += `${def}成功格擋。`;
  return line;
}

export interface ReportRound {
  round: number;
  lines: string[];
}

/** 把事件轉成可讀的回合文字。 */
export function describeRounds(result: CombatResult, names: ReportNames): ReportRound[] {
  const out: ReportRound[] = [];
  for (const e of result.events) {
    let r = out[out.length - 1];
    if (!r || r.round !== e.round) {
      r = { round: e.round, lines: [] };
      out.push(r);
    }
    r.lines.push(describe(e, names));
  }
  return out;
}
