import { colorFor, type AgentProfile } from './persona';
import { deckoPortrait, PORTRAIT } from './deckoPortrait';
import packagedToruIcon from '../../src-tauri/icons/icon.png';

export { APP_NAME } from './names';
export const APP_ICON_URL = packagedToruIcon;
export const MARK_SIZE = 96;

function mixed(base: readonly number[], hex: string, amount: number) {
  return '#' + base.map((v, i) => Math.round(v * (1 - amount) + Number.parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) * amount)
    .toString(16).padStart(2, '0')).join('');
}

/** The official Deckoland portrait needs only one quiet tile and a soft base shadow. */
export function iconSvg(profile: Pick<AgentProfile, 'shape' | 'color'>) {
  const portrait = deckoPortrait(profile);
  const tile = mixed([237, 245, 241], colorFor(profile), .1);
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">' +
    '<rect x="3" y="3" width="122" height="122" rx="27" fill="' + tile + '"/>' +
    '<ellipse cx="65" cy="105" rx="29" ry="3.8" fill="#456c65" opacity=".15"/>' +
    '<g transform="translate(-4.9 8.1) scale(.937)">' +
    '<image href="' + portrait.body + '" width="' + PORTRAIT.width + '" height="' + PORTRAIT.height + '"/>' +
    '<image href="' + portrait.face + '" width="' + PORTRAIT.width + '" height="' + PORTRAIT.height + '"/>' +
    '</g></svg>';
}

export const iconUrl = (p: Pick<AgentProfile, 'shape' | 'color'>) =>
  'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(iconSvg(p));

export async function appIconCanvas(size = MARK_SIZE) {
  const icon = new Image();
  icon.src = APP_ICON_URL;
  await icon.decode();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('아이콘을 그리지 못했어요.');
  context.drawImage(icon, 0, 0, size, size);
  return { canvas, context };
}
