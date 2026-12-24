import { create } from 'zustand';

/** CSS viewport sizes, portrait for handheld devices. Only the size is
 * reproduced: user agent, touch input and pixel density stay the desktop's. */
export const DEVICE_GROUPS = [
  { label: '데스크톱', devices: [
    { id: 'fhd', name: '모니터', width: 1920, height: 1080 },
    { id: 'desktop', name: '데스크톱', width: 1440, height: 900 },
    { id: 'laptop', name: '노트북', width: 1280, height: 800 },
  ] },
  { label: '태블릿', devices: [
    { id: 'ipad-mini', name: 'iPad mini', width: 744, height: 1133 },
    { id: 'ipad-air', name: 'iPad Air', width: 820, height: 1180 },
    { id: 'ipad-pro', name: 'iPad Pro 12.9', width: 1024, height: 1366 },
    { id: 'galaxy-tab', name: 'Galaxy Tab S9', width: 800, height: 1280 },
  ] },
  { label: '모바일', devices: [
    { id: 'iphone-se', name: 'iPhone SE', width: 375, height: 667 },
    { id: 'iphone', name: 'iPhone 15·16', width: 393, height: 852 },
    { id: 'iphone-max', name: 'iPhone 16 Pro Max', width: 440, height: 956 },
    { id: 'galaxy', name: 'Galaxy S24', width: 360, height: 780 },
    { id: 'pixel', name: 'Pixel 8', width: 412, height: 915 },
    { id: 'fold-cover', name: 'Galaxy Z Fold 접힘', width: 344, height: 882 },
    { id: 'fold', name: 'Galaxy Z Fold 펼침', width: 690, height: 829 },
  ] },
];
const devices = DEVICE_GROUPS.flatMap(group => group.devices);

export interface Viewport { device: string; rotated: boolean; width: number; height: number }
const initial: Viewport = { device: 'fill', rotated: false, width: 1024, height: 768 };
const KEY = 'toru/viewport';
const side = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(3840, Math.max(240, Math.round(value))) : fallback;

export function parseViewport(raw: string | null): Viewport {
  try {
    const saved = JSON.parse(raw ?? '') as Partial<Viewport>;
    const known = saved.device === 'custom' || devices.some(d => d.id === saved.device);
    return { device: known ? saved.device! : 'fill', rotated: saved.rotated === true,
      width: side(saved.width, initial.width), height: side(saved.height, initial.height) };
  } catch { return initial; }
}

/** The size to reproduce, or nothing when the page should fill the panel. */
export function viewportSize(view: Viewport): { width: number; height: number } | undefined {
  const size = view.device === 'custom' ? view : devices.find(d => d.id === view.device);
  if (!size) return;
  return view.rotated ? { width: size.height, height: size.width } : { width: size.width, height: size.height };
}

/** Centre a device screen in the panel, shrinking but never enlarging it. */
export function fitViewport(panel: { width: number; height: number }, size: { width: number; height: number }, min = 0) {
  const scale = Math.max(min, Math.min(1, panel.width / size.width, panel.height / size.height));
  const width = Math.min(panel.width, size.width * scale), height = Math.min(panel.height, size.height * scale);
  return { scale, width, height, x: (panel.width - width) / 2, y: (panel.height - height) / 2 };
}

function stored() {
  try { return localStorage.getItem(KEY); } catch { return null; }
}
export const useViewport = create<Viewport & { set: (next: Partial<Viewport>) => void }>((set, get) => ({
  ...parseViewport(stored()),
  set: next => {
    const { set: _, ...current } = get();
    const view = parseViewport(JSON.stringify({ ...current, ...next }));
    try { localStorage.setItem(KEY, JSON.stringify(view)); } catch { /* 저장이 막혀도 이번 화면에는 적용 */ }
    set(view);
  },
}));
