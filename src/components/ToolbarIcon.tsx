import { useId } from 'react';
import { GearIcon, ScreenIcon } from './Icons';

function DropIcon() {
  const film = useId();
  return <svg viewBox="0 0 24 24" fill="none">
    <defs>
      <radialGradient id={film}>
        <stop stopColor="#65b9aa" stopOpacity=".04" />
        <stop offset=".72" stopColor="#65b9aa" stopOpacity=".14" />
        <stop offset="1" stopColor="#65b9aa" stopOpacity=".55" />
      </radialGradient>
    </defs>
    <circle cx="12" cy="12" r="9.5" fill={`url(#${film})`} stroke="var(--accent)" strokeOpacity=".78" />
    <path d="M6 10a6.5 6.5 0 0 1 4-4" stroke="white" strokeWidth="1.65" strokeLinecap="round" />
    <path d="M14 19a7.3 7.3 0 0 0 5-5" stroke="#ab9bd9" strokeLinecap="round" />
  </svg>;
}

export function ToolbarIcon({ name }: { name: 'drop' | 'screen' | 'settings' | 'tools' }) {
  return <span aria-hidden="true" className="toolbar-icon">
    {name === 'drop' && <DropIcon />}
    {name === 'screen' && <ScreenIcon />}
    {name === 'settings' && <GearIcon />}
    {name === 'tools' && <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
      <path d="M8 7V5a1.5 1.5 0 0 1 1.5-1.5h5A1.5 1.5 0 0 1 16 5v2" />
      <rect x="2" y="7" width="20" height="13" rx="2.4" />
      <path d="M2 12h8m4 0h8" />
      <rect x="10" y="11" width="4" height="3.5" rx=".7" />
    </svg>}
  </span>;
}
