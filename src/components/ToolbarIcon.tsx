import { useId } from 'react';

/** Small satin controls, with the same light source across the title bar. */
export function ToolbarIcon({ name }: { name: 'drops' | 'screen' | 'usage' | 'settings' }) {
  const id = useId();
  const metal = `url(#${id}-metal)`;
  const glass = `url(#${id}-glass)`;
  return <svg aria-hidden="true" className="toolbar-icon" viewBox="0 0 24 24" width="22" height="22" fill="none">
    <defs>
      <linearGradient id={`${id}-metal`} x2="0" y2="1">
        <stop stopColor="#e2e8e8" /><stop offset=".52" stopColor="#a3adae" /><stop offset="1" stopColor="#778284" />
      </linearGradient>
      <linearGradient id={`${id}-glass`} x2=".4" y2="1">
        <stop stopColor="#596767" /><stop offset="1" stopColor="#263031" />
      </linearGradient>
      <radialGradient id={`${id}-drop`} cx=".32" cy=".22" r=".8">
        <stop stopColor="#b8eee3" /><stop offset=".6" stopColor="#65b9aa" /><stop offset="1" stopColor="#39887d" />
      </radialGradient>
    </defs>
    {name === 'drops' && <>
      <circle cx="15.5" cy="9" r="6.4" fill={metal} />
      <circle cx="9.2" cy="13.7" r="7.3" fill={`url(#${id}-drop)`} stroke="#255b5644" />
      <path d="M4.8 12.3a4.8 4.8 0 0 1 3.1-3.1" stroke="#fff" opacity=".8" strokeWidth="1.45" strokeLinecap="round" />
    </>}
    {name === 'screen' && <>
      <path fill={metal} d="M10 16h4v3l3 1v1H7v-1l3-1z" />
      <rect x="1.5" y="3.5" width="21" height="14.5" rx="2.6" fill={metal} />
      <rect x="3" y="5" width="18" height="11" rx="1.3" fill={glass} />
      <path d="M4 6h12L4 12z" fill="#ffffff17" />
    </>}
    {name === 'usage' && <>
      <circle cx="12" cy="12" r="10" fill={metal} />
      <circle cx="12" cy="12" r="8.5" fill={glass} />
      <path d="M6 13a6 6 0 0 1 12 0" stroke="#d3dddd" strokeWidth="1.6" strokeLinecap="round" strokeDasharray="1 3.45" />
      <path d="m10.9 13.1 6-5.6-3.8 7.1z" fill="#8ee4d2" />
      <circle cx="12" cy="14" r="1.55" fill="#e0e9e8" />
    </>}
    {name === 'settings' && <>
      <path fill={metal} fillRule="evenodd" d="M10 1.5h4l.65 2.55 1.15.47L18.1 3.2l2.8 2.8-1.4 2.25.5 1.15 2.5.6v4l-2.5.65-.5 1.15 1.4 2.25-2.8 2.8-2.3-1.35-1.15.48L14 22.5h-4l-.65-2.52-1.15-.48-2.3 1.35-2.8-2.8 1.4-2.25-.5-1.15L1.5 14v-4L4 9.4l.5-1.15L3.1 6l2.8-2.8 2.3 1.32 1.15-.47zM12 7a5 5 0 1 0 0 10 5 5 0 1 0 0-10" />
      <circle cx="12" cy="12" r="4.8" stroke={glass} strokeWidth="1.5" />
    </>}
  </svg>;
}
