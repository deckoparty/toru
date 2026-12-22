import { useId, type PointerEvent } from 'react';
import { spaceIdentityFor, type SpaceIdentitySource } from '../lib/spaceIdentity';
import { dropGlyphs } from './DropGlyphs';
import './ProjectMark.css';

function moveReflection(event: PointerEvent<SVGSVGElement>) {
  if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
  if (!window.matchMedia('(prefers-reduced-motion: no-preference)').matches) return;
  const mark = event.currentTarget;
  const box = mark.getBoundingClientRect();
  if (!box.width || !box.height) return;
  const axis = (value: number) => Math.max(-1, Math.min(1, value * 2 - 1));
  const x = axis((event.clientX - box.left) / box.width);
  const y = axis((event.clientY - box.top) / box.height);
  mark.style.setProperty('--drop-light-x', (x * 2.15).toFixed(2) + 'px');
  mark.style.setProperty('--drop-light-y', (y * 1.65).toFixed(2) + 'px');
  mark.style.setProperty('--drop-light-tilt', (x * 6).toFixed(2) + 'deg');
}
function restReflection({ currentTarget }: PointerEvent<SVGSVGElement>) {
  for (const key of ['--drop-light-x', '--drop-light-y', '--drop-light-tilt']) currentTarget.style.removeProperty(key);
}

export function ProjectMark({ space, size = 23 }: { space: SpaceIdentitySource; size?: number }) {
  const { motif, tone } = spaceIdentityFor(space);
  const volume = useId() + '-drop';
  const film = volume + '-film';
  const inner = volume + '-inner';
  return <svg className="office-project-mark" width={size} height={size} viewBox="0 0 24 24"
    aria-hidden="true" focusable="false" data-tone={tone} data-motif={motif} data-small={size < 20 || undefined}
    onPointerMove={moveReflection} onPointerLeave={restReflection} onPointerCancel={restReflection}>
    <defs>
      <radialGradient id={volume} cx="50%" cy="50%" r="50%">
        <stop offset="0" stopColor="var(--stamp-face)" stopOpacity=".04" />
        <stop offset=".68" stopColor="var(--stamp-paper)" stopOpacity=".12" />
        <stop offset=".91" stopColor="var(--stamp-basin)" stopOpacity=".42" />
        <stop offset="1" stopColor="var(--stamp-edge)" stopOpacity=".72" />
      </radialGradient>
      <linearGradient id={film} x1="7%" y1="0%" x2="73%" y2="100%">
        <stop offset="0" stopColor="var(--stamp-glint)" stopOpacity=".88" />
        <stop offset=".33" stopColor="var(--stamp-rim)" stopOpacity=".82" />
        <stop offset=".66" stopColor="var(--stamp-celadon)" stopOpacity=".94" />
        <stop offset="1" stopColor="var(--stamp-prism)" />
      </linearGradient>
      <clipPath id={inner}><circle cx="12" cy="12" r="9.5" /></clipPath>
    </defs>
    <circle data-drop-frame="" cx="12" cy="12" r="10.05" fill={`url(#${volume}) var(--stamp-paper)`}
      stroke={`url(#${film}) var(--stamp-rim)`} strokeWidth=".89" />
    <g data-drop-film="" clipPath={`url(#${inner})`}>
      <path data-drop-refraction="" d="M4.62 16.2a8.58 8.58 0 0 0 14.82-1.74"
        stroke={`url(#${film}) var(--stamp-prism)`} strokeWidth="1.13" strokeLinecap="round" fill="none" />
      <path data-drop-caustic="" d="M13.6 18.6c1.98-.42 3.34-1.41 4.15-2.77"
        stroke="var(--stamp-glint)" strokeLinecap="round" strokeWidth=".56" fill="none" />
      <g data-drop-light="">
        <path d="M5.3 9.28a7.67 7.67 0 0 1 5.49-4.51"
          stroke="var(--stamp-glint)" strokeLinecap="round" strokeWidth="1.75" opacity=".27" fill="none" />
        <path data-drop-shine="" d="M5.75 8.64c.81-1.58 2.5-2.91 3.94-3.28"
          stroke="var(--stamp-glint)" strokeLinecap="round" strokeWidth=".95" fill="none" />
        <ellipse data-drop-fleck="" cx="11.12" cy="4.96" rx=".59" ry=".33" fill="var(--stamp-glint)" />
      </g>
    </g>
    <g transform="translate(3.12 3.12) scale(.74)" fill="currentColor" data-drop-motif="">
      {dropGlyphs[motif]}
    </g>
  </svg>;
}
