import { colorFor, type AgentProfile } from './persona';
import { GRAPHITE } from './themeSurfaces';

type RGB = [number, number, number];
const parse = (hex: string) => [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16)) as RGB;
const luma = (rgb: RGB) => rgb.map(v => v / 255).reduce((sum, v, i) =>
  sum + [0.2126, 0.7152, 0.0722][i] * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), 0);
export function contrast(a: string, b: string) {
  const lc = luma(parse(a)), rc = luma(parse(b));
  return (Math.max(lc, rc) + .05) / (Math.min(lc, rc) + .05);
}

function readableTone(base: string, background: string, towards: 0 | 255) {
  const channels = parse(base);
  let result = base;
  // Aim above 3:1 for the visible core; the thin tapered tips intentionally fade.
  for (let amount = 0; amount < 1 && contrast(result, background) < 4; amount += .04) {
    result = '#' + channels.map(c => Math.round(c + (towards - c) * amount).toString(16).padStart(2,'0')).join('');
  }
  return result;
}

export function pulseColors(profile: Pick<AgentProfile, 'shape' | 'color'>) {
  const base = colorFor(profile);
  return { light: readableTone(base, '#ffffff', 0), dark: readableTone(base, GRAPHITE.raise, 255) };
}
