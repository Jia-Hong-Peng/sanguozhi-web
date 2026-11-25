/** 介面小圖示(原創,簡單幾何形狀)。 */
export type IconKind = 'gold' | 'jade' | 'fame' | 'level' | 'hp' | 'ap' | 'exp' | 'title' | 'spend' | 'info';

export function Icon({ kind, size = 16 }: { kind: IconKind; size?: number }) {
  const p = { width: size, height: size, viewBox: '0 0 16 16', 'aria-hidden': true as const, className: 'ico' };
  switch (kind) {
    case 'gold':
    case 'spend':
      return (
        <svg {...p}>
          <circle cx="8" cy="8" r="7" fill={kind === 'gold' ? '#e2b33c' : '#a89a78'} stroke="#6a4a10" strokeWidth="1" />
          <rect x="5.5" y="5.5" width="5" height="5" fill="#6a4a10" />
          <rect x="6.5" y="6.5" width="3" height="3" fill={kind === 'gold' ? '#f6dd8a' : '#d8ceb0'} />
        </svg>
      );
    case 'jade':
      return (
        <svg {...p}>
          <path d="M8 1 L14 6 L8 15 L2 6 Z" fill="#3fae84" stroke="#14553c" strokeWidth="1" />
          <path d="M8 1 L10 6 L8 15 L6 6 Z" fill="#8fe0bd" opacity=".8" />
        </svg>
      );
    case 'fame':
      return (
        <svg {...p}>
          <path d="M8 1 L10 6 L15 6.4 L11.2 9.8 L12.4 15 L8 12.2 L3.6 15 L4.8 9.8 L1 6.4 L6 6 Z" fill="#f0c84a" stroke="#7a5a10" strokeWidth=".8" />
        </svg>
      );
    case 'level':
    case 'exp':
      return (
        <svg {...p}>
          <path d="M8 2 L14 9 L10.5 9 L10.5 14 L5.5 14 L5.5 9 L2 9 Z" fill="#f0d040" stroke="#7a5a10" strokeWidth=".8" />
        </svg>
      );
    case 'hp':
      return (
        <svg {...p}>
          <path d="M8 14 C2 9.5 1 6.5 3 4 C5 2 7.2 3 8 5 C8.8 3 11 2 13 4 C15 6.5 14 9.5 8 14 Z" fill="#d83a28" stroke="#5a100a" strokeWidth=".8" />
        </svg>
      );
    case 'ap':
      return (
        <svg {...p}>
          <path d="M9.5 1 L3 9 L7.5 9 L6.5 15 L13 7 L8.5 7 Z" fill="#6cc0e8" stroke="#1d4a66" strokeWidth=".8" />
        </svg>
      );
    case 'title':
      return (
        <svg {...p}>
          <rect x="2" y="2" width="12" height="12" rx="1.5" fill="#a8261a" stroke="#4a0e08" strokeWidth="1" />
          <path d="M5 5 H11 M8 5 V11 M5 11 H11" stroke="#fbe9b8" strokeWidth="1.4" fill="none" />
        </svg>
      );
    default:
      return (
        <svg {...p}>
          <circle cx="8" cy="8" r="6.5" fill="#5a6a72" stroke="#1f272c" />
          <rect x="7.2" y="7" width="1.6" height="5" fill="#fff" />
          <circle cx="8" cy="4.8" r="1" fill="#fff" />
        </svg>
      );
  }
}
