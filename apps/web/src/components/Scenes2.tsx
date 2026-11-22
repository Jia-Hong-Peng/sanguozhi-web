/** 階段 2 新增的場景插畫(原創、簡化風格)。由 Art.tsx 的 Scene 使用。 */

export function Stable() {
  return (
    <g>
      <rect width="800" height="140" fill="#d8c590" />
      <rect y="100" width="800" height="40" fill="#a8824f" />
      <rect x="60" y="30" width="680" height="10" fill="#4a3a2a" />
      {[80, 280, 480, 680].map((x, i) => (
        <g key={x}>
          <rect x={x} y="30" width="8" height="74" fill="#5a3b28" />
          <path
            d={`M${x + 20} 100 Q${x + 28} 70 ${x + 60} 72 L${x + 80} 60 L${x + 86} 72 L${x + 100} 78 L${x + 90} 92 L${x + 90} 104 L${x + 80} 104 L${x + 76} 92 L${x + 40} 92 L${x + 36} 104 L${x + 26} 104 Z`}
            fill={i % 2 === 0 ? '#6a4a2a' : '#8a6a4a'}
          />
        </g>
      ))}
    </g>
  );
}

export function Tavern() {
  return (
    <g>
      <rect width="800" height="140" fill="#6a4a2a" />
      <rect y="100" width="800" height="40" fill="#4a3320" />
      <rect x="20" y="20" width="120" height="60" fill="#e8d8b0" stroke="#3b2a1a" strokeWidth="3" />
      <path d="M32 36 H128 M32 48 H128 M32 60 H100" stroke="#3b2a1a" strokeWidth="3" />
      {[240, 400, 560].map((x) => (
        <g key={x}>
          <ellipse cx={x} cy="92" rx="44" ry="10" fill="#3a2616" />
          <rect x={x - 3} y="92" width="6" height="26" fill="#3a2616" />
          <circle cx={x - 18} cy="70" r="8" fill="#c99a6a" />
          <rect x={x - 26} y="78" width="16" height="16" fill="#5a3b2a" />
          <circle cx={x + 18} cy="70" r="8" fill="#c99a6a" />
          <rect x={x + 10} y="78" width="16" height="16" fill="#2c5f7c" />
        </g>
      ))}
      {[200, 440, 700].map((x) => (
        <g key={x}>
          <rect x={x} y="8" width="2" height="22" fill="#3b2a1a" />
          <ellipse cx={x + 1} cy="38" rx="9" ry="12" fill="#c8501e" />
          <ellipse cx={x + 1} cy="38" rx="4" ry="7" fill="#f0b040" />
        </g>
      ))}
    </g>
  );
}

export function ArenaScene() {
  return (
    <g>
      <rect width="800" height="140" fill="#e4c98c" />
      <rect y="0" width="800" height="50" fill="#f0dcae" />
      <rect x="140" y="64" width="520" height="12" fill="#7a5a3a" />
      <rect x="140" y="76" width="520" height="44" fill="#a8824f" />
      <rect y="120" width="800" height="20" fill="#c9a96a" />
      {[160, 400, 640].map((x) => (
        <g key={x}>
          <rect x={x} y="20" width="3" height="46" fill="#3b2a1a" />
          <path d={`M${x + 3} 22 L${x + 38} 30 L${x + 3} 42 Z`} fill="#8b2a1e" />
        </g>
      ))}
      {[200, 250, 300, 500, 550, 600].map((x, i) => (
        <g key={x}>
          <circle cx={x} cy="58" r="6" fill="#c99a6a" />
          <rect x={x - 6} y="64" width="12" height="10" fill={['#5a3b2a', '#2c5f7c', '#4f7a3a'][i % 3]} />
        </g>
      ))}
      <path d="M330 118 L350 90 L370 118 M430 118 L450 90 L470 118" stroke="#3b2a1a" strokeWidth="4" fill="none" />
    </g>
  );
}

export function Smith() {
  return (
    <g>
      <rect width="800" height="140" fill="#4a3a30" />
      <rect y="108" width="800" height="32" fill="#2c2420" />
      <rect x="60" y="30" width="150" height="78" fill="#2a1a12" />
      <path d="M80 108 L80 70 Q135 40 190 70 L190 108 Z" fill="#c8501e" />
      <path d="M100 108 L100 84 Q135 62 170 84 L170 108 Z" fill="#f0b040" />
      <rect x="340" y="84" width="90" height="24" fill="#5a5a60" />
      <rect x="320" y="100" width="130" height="10" fill="#3a3a40" />
      <path d="M350 82 L420 70" stroke="#b0b0b8" strokeWidth="6" />
      {[540, 580, 620, 660, 700].map((x) => (
        <path key={x} d={`M${x} 40 L${x + 4} 100`} stroke="#b0b0b8" strokeWidth="5" />
      ))}
      <rect x="520" y="36" width="200" height="6" fill="#3a2a20" />
      <circle cx="260" cy="70" r="3" fill="#f0b040" />
      <circle cx="274" cy="60" r="2" fill="#f0b040" />
    </g>
  );
}

export function Market() {
  return (
    <g>
      <rect width="800" height="140" fill="#e0c890" />
      <rect y="106" width="800" height="34" fill="#b08a50" />
      {[60, 300, 540].map((x, i) => (
        <g key={x}>
          <path d={`M${x} 40 L${x + 200} 40 L${x + 220} 60 L${x - 20} 60 Z`} fill={['#8b2a1e', '#2c5f7c', '#c8a040'][i]} />
          <rect x={x} y="60" width="4" height="46" fill="#3b2a1a" />
          <rect x={x + 196} y="60" width="4" height="46" fill="#3b2a1a" />
          <rect x={x + 10} y="86" width="180" height="20" fill="#7a5a3a" />
          {[0, 1, 2, 3].map((k) => (
            <circle key={k} cx={x + 30 + k * 44} cy="80" r="8" fill={['#c8501e', '#4f7a3a', '#d8c08a', '#8a2a1e'][k]} />
          ))}
        </g>
      ))}
    </g>
  );
}

export function Apothecary() {
  return (
    <g>
      <rect width="800" height="140" fill="#d8c08a" />
      <rect y="110" width="800" height="30" fill="#8a6a3a" />
      <rect x="40" y="20" width="720" height="8" fill="#5a3b28" />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <g key={i}>
          <rect x={70 + i * 85} y="30" width="50" height="62" fill="#7a5a3a" stroke="#3b2a1a" strokeWidth="2" />
          <rect x={78 + i * 85} y="40" width="34" height="14" fill="#e8d8b0" />
          <rect x={78 + i * 85} y="62" width="34" height="22" fill={['#4f7a3a', '#8b2a1e', '#2c5f7c', '#c8a040'][i % 4]} opacity="0.8" />
        </g>
      ))}
      <path d="M380 110 Q400 80 420 110 Z" fill="#5a3b28" />
    </g>
  );
}
