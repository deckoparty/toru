import type { CSSProperties } from 'react';
import { colorFor, type AgentProfile } from './persona';
import { contrast } from './pulseColor';
import { GRAPHITE } from './themeSurfaces';

export type ToruMode = 'light' | 'dark';

// These are the canvas, raised and recessed surfaces in styles.css. Every accent
// must remain readable on all three and on its own tinted selected surface.
export const TORU_SURFACES = {
  light: ['#ffffff', '#ffffff', '#f5f5f5'],
  dark: [GRAPHITE.bg, GRAPHITE.raise, GRAPHITE.sunk, GRAPHITE.side],
} as const;

const channels = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
function tint(a: string, b: string, amount: number) {
  const to = channels(b);
  return '#' + channels(a).map((v, i) => Math.round(v + (to[i] - v) * amount).toString(16).padStart(2, '0')).join('');
}

export function toruAccent(profile: Pick<AgentProfile, 'shape' | 'color'>, mode: ToruMode) {
  const light = mode === 'light';
  // Character paint stays as-is; interface colors are softened in the same hue family.
  const pigment = colorFor(profile);
  const source = light ? tint(pigment, '#465e5a', .16) : pigment;
  const surfaces = TORU_SURFACES[mode];
  const [canvas, surface] = surfaces;
  const onSolid = light ? '#ffffff' : GRAPHITE.ink;
  const anchor = light ? '#123434' : GRAPHITE.anchor;
  const wash = tint(surface, source, light ? .15 : .11);
  const muted = tint(canvas, source, light ? .094 : .115);
  let solid = source;
  for (let step = light ? 0 : 13; step <= 100; step++) {
    solid = tint(source, anchor, step / 100);
    if ([...surfaces, wash, muted, onSolid].every(against => contrast(solid, against) >= 4.8)) break;
  }
  return { solid, onSolid, wash, muted, focus: light ? solid : tint(solid, anchor, .23), hover: tint(solid, anchor, light ? .085 : .14) };
}

export function toruThemeStyle(profile: Pick<AgentProfile, 'shape' | 'color'>, mode: ToruMode): CSSProperties {
  const tone = toruAccent(profile, mode);
  const colors: CSSProperties & Record<string, string> = {
    '--accent': tone.solid,
    '--accent-ink': tone.onSolid,
    '--accent-soft': tone.focus,
    '--accent-hover': tone.hover,
    '--accent-wash': tone.wash,
    '--accent-mute': tone.muted,
  };
  return colors;
}
