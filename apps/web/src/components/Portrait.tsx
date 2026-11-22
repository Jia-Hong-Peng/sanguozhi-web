import type { ReactNode } from 'react';

/**
 * 武將肖像(原創)。
 * 風格參考三國志系列頭像的「意境」:四分之三側身的半身像、深色暈邊背景、
 * 一眼能認出職業的頭飾與鬚髯。所有形狀都是自己畫的簡化向量圖,沒有使用任何原圖。
 */

type Head = 'plume' | 'helm' | 'scholar' | 'band' | 'topknot' | 'hood' | 'daoist' | 'feather' | 'bandana' | 'official' | 'bun';
type Beard = 'none' | 'short' | 'long' | 'mustache' | 'goatee';

interface Look {
  name: string;
  bg: [string, string];
  skin: string;
  cloth: string;
  trim: string;
  head: Head;
  headColor: string;
  accent: string;
  beard: Beard;
  hair: string;
  extra?: 'scar' | 'fan' | 'earring' | 'fur' | 'flag';
}

/** 12 種原創外型。名稱是職業氣質,不是歷史人物。 */
export const LOOKS: Look[] = [
  { name: '赤纓將軍', bg: ['#6a2a1e', '#2a1410'], skin: '#d9a877', cloth: '#8b2a1e', trim: '#c9a24a', head: 'plume', headColor: '#b8923a', accent: '#c0392b', beard: 'short', hair: '#2a1a12', extra: 'flag' },
  { name: '羽扇謀士', bg: ['#2f4a5a', '#121d24'], skin: '#e0b88c', cloth: '#5d7a8c', trim: '#e8e8e0', head: 'scholar', headColor: '#4a6a8a', accent: '#e8e8e0', beard: 'goatee', hair: '#2a1a12', extra: 'fan' },
  { name: '長髯老將', bg: ['#4a3a2a', '#1a140e'], skin: '#d4a374', cloth: '#6a4a2a', trim: '#b0b0b8', head: 'helm', headColor: '#a8a8b0', accent: '#8a8a92', beard: 'long', hair: '#e8e8e8' },
  { name: '遊俠', bg: ['#3f4f2f', '#151b10'], skin: '#d6a070', cloth: '#4f7a3a', trim: '#2a3a1f', head: 'band', headColor: '#2a1a12', accent: '#c8a040', beard: 'none', hair: '#1a120c', extra: 'scar' },
  { name: '虎冠猛將', bg: ['#5a3a1a', '#1e1208'], skin: '#c99366', cloth: '#7a1e12', trim: '#d9a030', head: 'helm', headColor: '#d9a030', accent: '#a8641a', beard: 'mustache', hair: '#1a120c' },
  { name: '玄甲少將', bg: ['#2a3a5a', '#0e1420'], skin: '#e6bf94', cloth: '#2a2f3a', trim: '#8aa0c0', head: 'plume', headColor: '#aab4c4', accent: '#3a6ac0', beard: 'none', hair: '#1a120c' },
  { name: '羽冠道士', bg: ['#4f3a5a', '#1a1220'], skin: '#e8c8a0', cloth: '#e8e4d8', trim: '#6a3d8a', head: 'daoist', headColor: '#c9a24a', accent: '#6a3d8a', beard: 'long', hair: '#3a2a2a' },
  { name: '山野豪傑', bg: ['#5a4a2a', '#1e1810'], skin: '#c88c5c', cloth: '#6a4a2a', trim: '#3a2a1a', head: 'bandana', headColor: '#a8302a', accent: '#a8302a', beard: 'short', hair: '#1a120c', extra: 'fur' },
  { name: '文官', bg: ['#2a2f4a', '#10121e'], skin: '#e2bd92', cloth: '#26304f', trim: '#c9a24a', head: 'official', headColor: '#16161c', accent: '#c9a24a', beard: 'goatee', hair: '#1a120c' },
  { name: '斗笠弓手', bg: ['#3a4a3a', '#121812'], skin: '#d0996a', cloth: '#5a6a3a', trim: '#2a3a1f', head: 'hood', headColor: '#4a5a32', accent: '#8a9a5a', beard: 'none', hair: '#1a120c' },
  { name: '塞外首領', bg: ['#6a3a1a', '#24120a'], skin: '#bf8654', cloth: '#a8641a', trim: '#e8d8b0', head: 'feather', headColor: '#e8d8b0', accent: '#c0392b', beard: 'mustache', hair: '#1a120c', extra: 'earring' },
  { name: '束髮女將', bg: ['#6a2a3a', '#220e14'], skin: '#f0d0b0', cloth: '#a82a3a', trim: '#f0e0b0', head: 'bun', headColor: '#d9a030', accent: '#f0e0b0', beard: 'none', hair: '#1a120c' },
];

export const AVATAR_COUNT = LOOKS.length;

function Headgear({ look }: { look: Look }): ReactNode {
  const c = look.headColor;
  const a = look.accent;
  switch (look.head) {
    case 'plume':
      return (
        <g>
          <path d="M66 88 Q64 44 100 40 Q136 44 134 88 L126 74 Q100 62 74 74 Z" fill={c} />
          <path d="M96 22 Q100 8 104 22 L106 46 L94 46 Z" fill={a} />
          <path d="M100 8 Q116 14 112 34 Q106 22 100 22 Z" fill={a} opacity="0.7" />
          <rect x="66" y="82" width="68" height="5" fill="#00000040" />
        </g>
      );
    case 'helm':
      return (
        <g>
          <path d="M66 88 Q64 42 100 40 Q136 42 134 88 L128 76 Q100 60 72 76 Z" fill={c} />
          <path d="M100 40 L100 62" stroke={a} strokeWidth="4" />
          <path d="M70 80 L60 104 L74 98 Z M130 80 L140 104 L126 98 Z" fill={c} />
          <circle cx="100" cy="46" r="5" fill={a} />
        </g>
      );
    case 'scholar':
      return (
        <g>
          <rect x="80" y="30" width="40" height="30" rx="3" fill={c} />
          <rect x="74" y="56" width="52" height="10" rx="3" fill={a} />
          <path d="M126 36 Q150 20 154 6 Q142 30 124 50 Z" fill="#f4f0e4" />
        </g>
      );
    case 'band':
      return (
        <g>
          <path d="M70 70 Q100 40 130 70 L132 78 Q100 58 68 78 Z" fill={look.hair} />
          <path d="M68 76 Q100 62 132 76 L132 84 Q100 70 68 84 Z" fill={c} />
          <circle cx="100" cy="72" r="4" fill={a} />
          <path d="M132 80 Q150 90 148 110 Q140 96 130 90 Z" fill={c} />
        </g>
      );
    case 'topknot':
      return (
        <g>
          <path d="M70 76 Q100 44 130 76 L130 66 Q100 36 70 66 Z" fill={look.hair} />
          <ellipse cx="100" cy="36" rx="10" ry="12" fill={look.hair} />
        </g>
      );
    case 'hood':
      return (
        <g>
          <path d="M58 118 Q56 40 100 34 Q144 40 142 118 L128 96 Q100 70 72 96 Z" fill={c} />
          <path d="M72 96 Q100 74 128 96" stroke="#00000050" strokeWidth="3" fill="none" />
        </g>
      );
    case 'daoist':
      return (
        <g>
          <path d="M80 70 Q100 44 120 70 L120 62 Q100 34 80 62 Z" fill={look.hair} />
          <path d="M88 52 L92 22 L108 22 L112 52 Z" fill={c} />
          <path d="M88 40 L112 40" stroke={a} strokeWidth="3" />
          <circle cx="100" cy="20" r="5" fill={a} />
        </g>
      );
    case 'feather':
      return (
        <g>
          <path d="M70 76 Q100 50 130 76 L130 68 Q100 40 70 68 Z" fill={look.hair} />
          <rect x="68" y="66" width="64" height="8" fill={a} />
          {[-34, -17, 0, 17, 34].map((dx, i) => (
            <path key={i} d={`M${100 + dx} 66 Q${100 + dx * 1.3} ${34 - Math.abs(dx) * 0.2} ${100 + dx * 1.6} ${22 + Math.abs(dx) * 0.5} Q${104 + dx} 46 ${100 + dx} 66 Z`} fill={i % 2 ? c : '#c0392b'} />
          ))}
        </g>
      );
    case 'bandana':
      return (
        <g>
          <path d="M68 78 Q100 48 132 78 L132 90 Q100 66 68 90 Z" fill={c} />
          <path d="M132 84 L152 78 L148 98 L134 92 Z" fill={c} />
          <path d="M132 84 L150 100" stroke="#00000040" strokeWidth="2" />
        </g>
      );
    case 'official':
      return (
        <g>
          <rect x="78" y="34" width="44" height="30" rx="4" fill={c} />
          <rect x="56" y="48" width="88" height="6" rx="3" fill={c} />
          <rect x="76" y="62" width="48" height="6" fill={a} />
        </g>
      );
    case 'bun':
      return (
        <g>
          <path d="M66 86 Q64 44 100 40 Q136 44 134 86 L128 72 Q100 56 72 72 Z" fill={look.hair} />
          <circle cx="100" cy="34" r="14" fill={look.hair} />
          <rect x="84" y="30" width="32" height="5" rx="2" fill={c} transform="rotate(-18 100 32)" />
          <circle cx="82" cy="52" r="4" fill={a} />
          <circle cx="118" cy="52" r="4" fill={a} />
        </g>
      );
  }
}

function Beard({ look, female }: { look: Look; female: boolean }): ReactNode {
  if (female || look.beard === 'none') return null;
  const hair = look.beard === 'long' && (look.hair === '#e8e8e8') ? '#e8e8e8' : look.hair;
  switch (look.beard) {
    case 'short':
      return <path d="M76 98 Q78 128 100 132 Q122 128 124 98 Q112 112 100 112 Q88 112 76 98 Z" fill={hair} />;
    case 'long':
      return <path d="M74 96 Q70 150 100 176 Q130 150 126 96 Q114 114 100 114 Q86 114 74 96 Z" fill={hair} />;
    case 'mustache':
      return (
        <g fill={hair}>
          <path d="M84 108 Q100 100 116 108 Q108 114 100 110 Q92 114 84 108 Z" />
          <path d="M80 100 Q78 126 100 130 Q122 126 120 100 Q112 118 100 118 Q88 118 80 100 Z" opacity="0.8" />
        </g>
      );
    case 'goatee':
      return (
        <g fill={hair}>
          <path d="M88 108 Q100 103 112 108 Q106 112 100 110 Q94 112 88 108 Z" />
          <path d="M92 118 Q100 148 108 118 Q100 124 92 118 Z" />
        </g>
      );
  }
}

/** 原創肖像:12 種外型 × 男女。index 超出範圍會取餘數。 */
export function Avatar({ index, gender, size = 200 }: { index: number; gender: string; size?: number }) {
  const look = LOOKS[((index % LOOKS.length) + LOOKS.length) % LOOKS.length]!;
  const female = gender === 'female' || look.head === 'bun';
  const id = `pg${((index % 99) + 99) % 99}`;
  return (
    <svg viewBox="0 0 200 200" width={size} height={size} role="img" aria-label={`武將肖像:${look.name}`}>
      <defs>
        <radialGradient id={`${id}-bg`} cx="50%" cy="38%" r="80%">
          <stop offset="0%" stopColor={look.bg[0]} />
          <stop offset="100%" stopColor={look.bg[1]} />
        </radialGradient>
        <radialGradient id={`${id}-vg`} cx="50%" cy="50%" r="70%">
          <stop offset="55%" stopColor="#000" stopOpacity="0" />
          <stop offset="100%" stopColor="#000" stopOpacity="0.55" />
        </radialGradient>
        <linearGradient id={`${id}-face`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#00000030" />
          <stop offset="45%" stopColor="#00000000" />
          <stop offset="100%" stopColor="#00000018" />
        </linearGradient>
      </defs>
      <rect width="200" height="200" fill={`url(#${id}-bg)`} />
      {look.extra === 'flag' && (
        <g>
          <rect x="158" y="14" width="4" height="120" fill="#2a1a12" />
          <path d="M162 18 L194 28 L162 46 Z" fill={look.accent} />
        </g>
      )}
      {look.extra === 'fan' && (
        <g transform="translate(142 128) rotate(-18)">
          <path d="M0 0 Q-26 -28 -6 -52 Q4 -30 6 -52 Q26 -28 0 0 Z" fill="#f4f0e4" stroke="#8a7a5a" strokeWidth="1.5" />
        </g>
      )}
      {/* 長髮(女)或後髮 */}
      {female && <path d="M66 70 Q54 130 74 170 L84 120 Z M134 70 Q146 130 126 170 L116 120 Z" fill={look.hair} />}
      {/* 肩與衣 */}
      <path d="M12 200 Q22 142 100 136 Q178 142 188 200 Z" fill={look.cloth} />
      <path d="M64 142 L100 178 L136 142 L136 152 L100 192 L64 152 Z" fill={look.trim} opacity="0.85" />
      {look.extra === 'fur' && <path d="M30 168 Q60 140 100 150 Q140 140 170 168 L170 180 Q140 160 100 170 Q60 160 30 180 Z" fill="#8a6a4a" />}
      <circle cx="40" cy="156" r="16" fill={look.trim} opacity="0.9" />
      <circle cx="160" cy="156" r="16" fill={look.trim} opacity="0.9" />
      {/* 頸 */}
      <path d="M86 112 L86 142 Q100 150 114 142 L114 112 Z" fill={look.skin} />
      <path d="M86 128 Q100 138 114 128 L114 142 Q100 150 86 142 Z" fill="#00000030" />
      {/* 臉 */}
      <ellipse cx="100" cy="92" rx={female ? 27 : 30} ry={female ? 33 : 34} fill={look.skin} />
      <ellipse cx="100" cy="92" rx={female ? 27 : 30} ry={female ? 33 : 34} fill={`url(#${id}-face)`} />
      {look.extra === 'earring' && <circle cx="69" cy="104" r="4" fill="#d9a030" />}
      {/* 頭飾在眉眼之前畫,頭髮蓋住額頭 */}
      <Headgear look={look} />
      <Beard look={look} female={female} />
      {/* 五官 */}
      <path d="M78 84 Q86 80 94 84" stroke={look.hair === '#e8e8e8' ? '#cfcfcf' : look.hair} strokeWidth="3.2" fill="none" strokeLinecap="round" />
      <path d="M106 84 Q114 80 122 84" stroke={look.hair === '#e8e8e8' ? '#cfcfcf' : look.hair} strokeWidth="3.2" fill="none" strokeLinecap="round" />
      <ellipse cx="86" cy="91" rx="5" ry="2.8" fill="#1a1210" />
      <ellipse cx="114" cy="91" rx="5" ry="2.8" fill="#1a1210" />
      <path d="M100 94 L97 104 L103 104" stroke="#00000040" strokeWidth="1.8" fill="none" />
      <path d={female ? 'M92 111 Q100 115 108 111' : 'M91 112 Q100 114 109 112'} stroke={female ? '#a8302a' : '#5a2a22'} strokeWidth="2.4" fill="none" strokeLinecap="round" />
      {look.extra === 'scar' && <path d="M112 76 L122 104" stroke="#a8504a" strokeWidth="2.5" />}
      <rect width="200" height="200" fill={`url(#${id}-vg)`} />
    </svg>
  );
}

const ROLE_LOOKS: Record<string, number[]> = {
  tank: [2, 4, 7],
  dps: [0, 3, 5, 10],
  healer: [6, 11, 9],
  support: [1, 8, 6],
};

/** 部將的肖像:依職位挑適合的外型,同一個人永遠是同一張臉。 */
export function mercLook(role: string, id: string): number {
  const list = ROLE_LOOKS[role] ?? [0];
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return list[h % list.length]!;
}
