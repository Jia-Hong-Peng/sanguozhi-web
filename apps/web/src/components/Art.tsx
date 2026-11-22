import { Apothecary, ArenaScene, Market, Smith, Stable, Tavern } from './Scenes2';
import type { Slot } from '@sgz/core';

/** 原創 SVG 美術。全部是簡化的剪影風格,沒有使用任何外部素材。 */

const PALETTES = [
  { bg: '#5a3b2a', cloth: '#8b2a1e', helm: '#b8923a' },
  { bg: '#2f4a5a', cloth: '#2c5f7c', helm: '#a8b0b8' },
  { bg: '#3f4f2f', cloth: '#4f7a3a', helm: '#b8923a' },
  { bg: '#4f3a5a', cloth: '#6a3d8a', helm: '#c8c0a8' },
  { bg: '#5a4a2a', cloth: '#a8782a', helm: '#8a8a8a' },
  { bg: '#3a3a3a', cloth: '#5a5a5a', helm: '#c8a040' },
];

export function Avatar({ index, gender, size = 200 }: { index: number; gender: string; size?: number }) {
  const p = PALETTES[((index % 6) + 6) % 6]!;
  const female = gender === 'female';
  return (
    <svg viewBox="0 0 200 200" width={size} height={size} role="img" aria-label="武將肖像">
      <defs>
        <radialGradient id={`ag${index}`} cx="50%" cy="35%" r="75%">
          <stop offset="0%" stopColor="#d9c08a" />
          <stop offset="100%" stopColor={p.bg} />
        </radialGradient>
      </defs>
      <rect width="200" height="200" fill={`url(#ag${index})`} />
      {/* 旗幟 */}
      <rect x="150" y="10" width="4" height="120" fill="#3b2a1a" />
      <path d="M154 14 L190 24 L154 44 Z" fill={p.cloth} />
      {/* 肩甲與身體 */}
      <path d="M20 200 Q30 140 100 135 Q170 140 180 200 Z" fill={p.cloth} />
      <path d="M45 200 Q55 150 100 148 Q145 150 155 200 Z" fill="#3b2a1a" opacity="0.35" />
      <circle cx="42" cy="152" r="16" fill={p.helm} />
      <circle cx="158" cy="152" r="16" fill={p.helm} />
      {/* 頸與臉 */}
      <rect x="88" y="108" width="24" height="30" fill="#c99a6a" />
      <ellipse cx="100" cy="88" rx="28" ry="32" fill="#d8a874" />
      {/* 頭盔 */}
      <path d="M68 84 Q68 44 100 42 Q132 44 132 84 L124 74 Q100 64 76 74 Z" fill={p.helm} />
      <rect x="96" y="22" width="8" height="26" fill={p.cloth} />
      {female ? (
        <path d="M70 80 Q62 120 78 140 L82 110 Z M130 80 Q138 120 122 140 L118 110 Z" fill="#2a1a12" />
      ) : (
        <path d="M82 112 Q100 134 118 112 Q100 122 82 112 Z" fill="#2a1a12" />
      )}
      {/* 眼 */}
      <rect x="84" y="86" width="10" height="3" fill="#2a1a12" />
      <rect x="106" y="86" width="10" height="3" fill="#2a1a12" />
    </svg>
  );
}

export function EnemyIcon({ art, size = 64 }: { art: string; size?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 64 64', role: 'img' as const };
  switch (art) {
    case 'rat':
      return (
        <svg {...common} aria-label="野鼠">
          <ellipse cx="30" cy="40" rx="20" ry="12" fill="#6b5a4a" />
          <circle cx="48" cy="36" r="9" fill="#6b5a4a" />
          <circle cx="50" cy="28" r="4" fill="#8a6a5a" />
          <path d="M10 40 Q-2 30 6 22" stroke="#6b5a4a" strokeWidth="3" fill="none" />
          <circle cx="52" cy="35" r="1.6" fill="#fff" />
          <circle cx="57" cy="38" r="1.6" fill="#2a1a12" />
        </svg>
      );
    case 'boar':
      return (
        <svg {...common} aria-label="野豬">
          <ellipse cx="30" cy="38" rx="22" ry="14" fill="#4a3a2a" />
          <path d="M44 28 L58 32 L56 44 L44 46 Z" fill="#5a4636" />
          <path d="M54 42 Q62 38 60 32" stroke="#e8e0c8" strokeWidth="3" fill="none" />
          <path d="M14 26 L18 18 L22 26 M24 24 L28 16 L32 24" stroke="#2a1a12" strokeWidth="2" fill="none" />
          <rect x="14" y="48" width="4" height="10" fill="#2a1a12" />
          <rect x="38" y="48" width="4" height="10" fill="#2a1a12" />
          <circle cx="50" cy="34" r="1.6" fill="#fff" />
        </svg>
      );
    case 'wolf':
      return (
        <svg {...common} aria-label="山狼">
          <path d="M6 44 Q20 22 40 28 L52 18 L54 30 L60 34 L52 40 Q36 52 6 44 Z" fill="#6a6a70" />
          <path d="M40 28 L44 14 L50 24 Z" fill="#5a5a60" />
          <rect x="14" y="44" width="4" height="12" fill="#4a4a50" />
          <rect x="34" y="44" width="4" height="12" fill="#4a4a50" />
          <circle cx="50" cy="29" r="1.8" fill="#f0d040" />
        </svg>
      );
    case 'bandit':
      return (
        <svg {...common} aria-label="山賊">
          <path d="M14 62 Q16 38 32 36 Q48 38 50 62 Z" fill="#6a2a1e" />
          <circle cx="32" cy="24" r="10" fill="#c99a6a" />
          <path d="M20 22 Q32 6 44 22 L40 22 Q32 14 24 22 Z" fill="#3b2a1a" />
          <rect x="20" y="26" width="24" height="4" fill="#8b2a1e" />
          <path d="M52 20 L56 56" stroke="#b0b0b8" strokeWidth="3" />
          <rect x="51" y="52" width="6" height="8" fill="#5a3b2a" />
        </svg>
      );
    case 'tiger':
      return (
        <svg {...common} aria-label="猛虎">
          <path d="M6 44 Q18 20 40 26 L52 16 L56 30 L60 34 L52 42 Q34 54 6 44 Z" fill="#c8802a" />
          <path d="M16 34 L22 44 M26 30 L32 42 M36 30 L40 40" stroke="#2a1a12" strokeWidth="3" />
          <rect x="14" y="44" width="4" height="12" fill="#a8641a" />
          <rect x="36" y="44" width="4" height="12" fill="#a8641a" />
          <circle cx="50" cy="28" r="2" fill="#2a1a12" />
        </svg>
      );
    case 'soldier':
    case 'turban':
    case 'brute':
    case 'ranger':
    case 'chief':
    case 'officer': {
      const colors = {
        soldier: ['#5a6a3a', '#8a7a4a'],
        turban: ['#a8a02a', '#e0c030'],
        brute: ['#6a3a2a', '#3b2a1a'],
        ranger: ['#2f4a5a', '#3b2a1a'],
        chief: ['#7a1e12', '#c9a24a'],
        officer: ['#4f3a5a', '#c8c0a8'],
      } as const;
      const [body, head] = colors[art];
      const big = art === 'brute' || art === 'chief';
      return (
        <svg {...common} aria-label="敵人">
          <path d={big ? 'M8 62 Q10 34 32 32 Q54 34 56 62 Z' : 'M14 62 Q16 38 32 36 Q48 38 50 62 Z'} fill={body} />
          <circle cx="32" cy="22" r={big ? 12 : 10} fill="#c99a6a" />
          <path d={art === 'turban' ? 'M20 20 Q32 4 44 20 Z' : 'M20 20 Q32 6 44 20 L40 20 Q32 12 24 20 Z'} fill={head} />
          {art === 'officer' && <rect x="30" y="2" width="4" height="12" fill="#8b2a1e" />}
          {art === 'chief' && <path d="M20 12 L26 4 L32 10 L38 4 L44 12 Z" fill="#e0c030" />}
          <path d={art === 'ranger' ? 'M54 22 L58 58' : 'M52 18 L56 56'} stroke="#b0b0b8" strokeWidth="3" />
          {(art === 'soldier' || art === 'officer') && <circle cx="14" cy="46" r="8" fill="#6b5a3a" stroke="#3b2a1a" strokeWidth="2" />}
        </svg>
      );
    }
    case 'cavalry':
      return (
        <svg {...common} aria-label="騎兵">
          <path d="M8 46 Q12 30 28 32 L40 22 L44 30 L56 34 L52 44 L50 58 L44 58 L42 48 L22 48 L20 58 L14 58 Z" fill="#6a4a2a" />
          <rect x="28" y="10" width="10" height="20" rx="4" fill="#3d4a52" />
          <circle cx="33" cy="8" r="5" fill="#c99a6a" />
          <path d="M40 4 L44 36" stroke="#b0b0b8" strokeWidth="2.5" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <circle cx="32" cy="32" r="20" fill="#777" />
        </svg>
      );
  }
}

const SLOT_GLYPH: Record<Slot, string> = {
  weapon: 'M12 52 L44 12 L50 18 L18 58 Z M10 50 L18 58 L8 62 Z',
  shield: 'M32 8 L54 16 L52 38 Q48 54 32 60 Q16 54 12 38 L10 16 Z',
  helmet: 'M12 40 Q12 12 32 10 Q52 12 52 40 L52 48 L12 48 Z M30 4 L34 4 L34 12 L30 12 Z',
  chest: 'M16 12 L26 8 Q32 14 38 8 L48 12 L56 26 L46 30 L46 56 L18 56 L18 30 L8 26 Z',
  gloves: 'M18 54 L18 28 L14 14 L20 12 L24 24 L26 8 L32 8 L32 24 L36 10 L42 12 L40 26 L46 18 L50 22 L46 40 L44 54 Z',
  boots: 'M20 8 L36 8 L36 40 L56 46 L56 56 L16 56 L16 40 Z',
  ring: 'M32 18 m-16 14 a16 16 0 1 0 32 0 a16 16 0 1 0 -32 0 M32 26 m-8 6 a8 8 0 1 1 16 0 a8 8 0 1 1 -16 0 M28 6 L36 6 L38 14 L26 14 Z',
  amulet: 'M12 6 L20 6 L32 30 L44 6 L52 6 L36 38 M32 38 m-10 10 a10 10 0 1 0 20 0 a10 10 0 1 0 -20 0',
};

export function SlotIcon({ slot, color = '#3b2a1a', size = 36 }: { slot: Slot; color?: string; size?: number }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden>
      <path d={SLOT_GLYPH[slot]} fill={color} fillRule="evenodd" />
    </svg>
  );
}

export type SceneKind = 'gate' | 'suburb' | 'dojo' | 'battle' | 'stable' | 'tavern' | 'arena' | 'smith' | 'market' | 'apothecary';

/** 頁面頂部的場景橫幅。簡化的原創插畫。 */
export function Scene({ kind, title }: { kind: SceneKind; title: string }) {
  return (
    <div className="scene">
      <svg viewBox="0 0 800 140" preserveAspectRatio="xMidYMid slice" aria-hidden>
        {kind === 'gate' && <Gate />}
        {kind === 'suburb' && <Suburb />}
        {kind === 'dojo' && <Dojo />}
        {kind === 'battle' && <Suburb dusk />}
        {kind === 'stable' && <Stable />}
        {kind === 'tavern' && <Tavern />}
        {kind === 'arena' && <ArenaScene />}
        {kind === 'smith' && <Smith />}
        {kind === 'market' && <Market />}
        {kind === 'apothecary' && <Apothecary />}
      </svg>
      <div className="scene-title">{title}</div>
    </div>
  );
}

function Gate() {
  return (
    <g>
      <rect width="800" height="140" fill="#e4c98c" />
      <rect y="0" width="800" height="70" fill="#f0dcae" />
      <circle cx="660" cy="34" r="22" fill="#f6e7b8" />
      <path d="M0 110 L0 140 L800 140 L800 105 Q400 90 0 110 Z" fill="#a8824f" />
      <rect x="250" y="38" width="300" height="80" fill="#7a5a3a" />
      <rect x="240" y="30" width="320" height="14" fill="#4a3a2a" />
      <path d="M228 32 L400 6 L572 32 Z" fill="#3a2a1e" />
      <path d="M350 118 L350 70 Q400 40 450 70 L450 118 Z" fill="#2a1a12" />
      {[260, 300, 500, 520].map((x) => (
        <rect key={x} x={x} y="44" width="12" height="20" fill="#5a3f28" />
      ))}
      <rect x="180" y="40" width="3" height="80" fill="#3b2a1a" />
      <path d="M183 42 L214 50 L183 62 Z" fill="#8b2a1e" />
      <rect x="617" y="40" width="3" height="80" fill="#3b2a1a" />
      <path d="M620 42 L650 50 L620 62 Z" fill="#8b2a1e" />
      {[90, 120, 700].map((x) => (
        <g key={x}>
          <circle cx={x} cy="104" r="5" fill="#3b2a1a" />
          <rect x={x - 4} y="108" width="8" height="16" fill="#6a2a1e" />
        </g>
      ))}
    </g>
  );
}

function Suburb({ dusk = false }: { dusk?: boolean }) {
  return (
    <g>
      <rect width="800" height="140" fill={dusk ? '#c9805a' : '#d8c590'} />
      <rect y="0" width="800" height="60" fill={dusk ? '#8a4a3a' : '#e9dcae'} />
      <circle cx="120" cy="44" r="24" fill={dusk ? '#f0b070' : '#f6e7b8'} />
      <path d="M0 90 L120 50 L240 88 L380 40 L520 86 L680 46 L800 80 L800 140 L0 140 Z" fill={dusk ? '#5a3a3a' : '#9a8a60'} opacity="0.7" />
      <path d="M0 112 Q200 96 400 112 T800 108 L800 140 L0 140 Z" fill={dusk ? '#4a3228' : '#7a6a3a'} />
      <path d="M300 140 Q380 118 400 100 Q430 112 520 140 Z" fill={dusk ? '#6a4a38' : '#b09860'} />
      {[60, 150, 640, 730].map((x, i) => (
        <g key={x}>
          <rect x={x} y={86 - (i % 2) * 8} width="5" height="34" fill="#3b2a1a" />
          <path d={`M${x - 16} ${92 - (i % 2) * 8} L${x + 2} ${64 - (i % 2) * 8} L${x + 20} ${92 - (i % 2) * 8} Z`} fill={dusk ? '#3a2a22' : '#5a6a38'} />
        </g>
      ))}
      <path d="M560 112 L572 96 L584 112 Z" fill="#c8501e" />
      <path d="M566 112 L572 102 L578 112 Z" fill="#f0b040" />
    </g>
  );
}

function Dojo() {
  return (
    <g>
      <rect width="800" height="140" fill="#d8c08a" />
      <rect y="96" width="800" height="44" fill="#b08a50" />
      <rect x="40" y="30" width="720" height="10" fill="#3a2a1e" />
      <rect x="60" y="30" width="10" height="70" fill="#7a2a1e" />
      <rect x="730" y="30" width="10" height="70" fill="#7a2a1e" />
      {[200, 330, 460].map((x) => (
        <g key={x}>
          <rect x={x} y="60" width="8" height="48" fill="#5a3b28" />
          <rect x={x - 12} y="68" width="32" height="6" fill="#5a3b28" />
          <circle cx={x + 4} cy="54" r="7" fill="#c99a6a" />
        </g>
      ))}
      <rect x="560" y="60" width="120" height="8" fill="#3a2a1e" />
      {[570, 595, 620, 645, 665].map((x) => (
        <path key={x} d={`M${x} 68 L${x + 4} 108`} stroke="#b0b0b8" strokeWidth="4" />
      ))}
      <path d="M90 116 L130 116" stroke="#8b6a3a" strokeWidth="3" />
    </g>
  );
}
