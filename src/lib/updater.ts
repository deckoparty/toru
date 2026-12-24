// 앱 업데이트. 덱코와 같은 틀: GitHub 릴리스의 latest.json 을 보고 새 버전을 뒤에서 내려받은 뒤,
// 작업이 없고 사용자가 잠시 손을 놓은 때에 설치하고 다시 켠다. 개발 실행에서는 확인하지 않는다.
import { useEffect } from 'react';
import type { Update } from '@tauri-apps/plugin-updater';
import { create } from 'zustand';
import { useStore } from '../store';
import { inTauri } from './bridge';

const CHECK_EVERY_MS = 60 * 60 * 1000;
const STALE_MS = 30 * 60 * 1000;
export const AWAY_MS = 2 * 60 * 1000;
export const IDLE_MS = 5 * 60 * 1000;

export type Hold = 'work' | 'draft' | null;
/** 지금 다시 켜면 끊기거나 사라지는 것 */
export const holdsUpdate = (working: boolean, drafting: boolean): Hold => working ? 'work' : drafting ? 'draft' : null;
/** 사람이 쉬는 틈: 창을 2분 넘게 떠났거나 5분 넘게 손대지 않았다 */
export const restingEnough = (now: number, lastInput: number, leftAt: number | null) =>
  (leftAt !== null && now - leftAt >= AWAY_MS) || now - lastInput >= IDLE_MS;

export function currentHold(): Hold {
  const state = useStore.getState();
  const working = state.running.length > 0 || !!state.data.office?.some(t => t.runs.some(r => r.state === 'running'));
  // 보내지 않은 글과 첨부는 다시 켜면 사라진다.
  const drafting = [...document.querySelectorAll<HTMLTextAreaElement>('.composer textarea')].some(t => t.value.trim())
    || !!document.querySelector('.composer .pending');
  return holdsUpdate(working, drafting);
}

export type Phase = 'idle' | 'checking' | 'latest' | 'downloading' | 'ready' | 'installing' | 'error';
interface UpdateState {
  phase: Phase;
  version: string;
  auto: boolean;
  setAuto: (auto: boolean) => void;
  /** 새 버전이 있으면 내려받아 둔다. silent 면 확인 실패를 알리지 않는다 */
  check: (silent?: boolean) => Promise<void>;
  install: () => Promise<void>;
}

const autoKey = 'toru-auto-update';
const loadAuto = () => { try { return localStorage.getItem(autoKey) !== 'off'; } catch { return true; } };
let pending: Update | null = null;
let checkedAt = 0;

export const useUpdate = create<UpdateState>()((set, get) => ({
  phase: 'idle',
  version: '',
  auto: loadAuto(),
  setAuto: auto => {
    try { localStorage.setItem(autoKey, auto ? 'on' : 'off'); } catch { /* 이 창에서만 유지된다 */ }
    set({ auto });
  },
  check: async silent => {
    const before = get().phase;
    if (before === 'checking' || before === 'downloading' || before === 'ready' || before === 'installing') return;
    set({ phase: 'checking' });
    checkedAt = Date.now();
    try {
      const { check } = await import('@tauri-apps/plugin-updater');
      const found = await check();
      if (!found) { set({ phase: 'latest' }); return; }
      set({ phase: 'downloading', version: found.version });
      await found.download();
      pending = found;
      set({ phase: 'ready' });
    } catch {
      set({ phase: silent ? before : 'error' });
    }
  },
  install: async () => {
    if (!pending || get().phase !== 'ready' || currentHold()) return;
    set({ phase: 'installing' });
    try {
      await useStore.getState().retrySave();
      if (useStore.getState().saveError) { set({ phase: 'ready' }); return; }
      await pending.install();
      const { relaunch } = await import('@tauri-apps/plugin-process');
      await relaunch();
    } catch {
      set({ phase: 'error' });
    }
  },
}));

export function useAutoUpdate(ready: boolean) {
  const auto = useUpdate(s => s.auto);
  useEffect(() => {
    if (!inTauri || import.meta.env.DEV || !ready || !auto) return;
    let lastInput = Date.now();
    let leftAt: number | null = document.hasFocus() ? null : Date.now();
    const check = () => void useUpdate.getState().check(true);
    const input = () => { lastInput = Date.now(); };
    const blur = () => setTimeout(() => { if (!document.hasFocus()) leftAt = Date.now(); }, 0);
    const focus = () => { leftAt = null; input(); if (Date.now() - checkedAt > STALE_MS) check(); };
    const events = ['pointerdown', 'keydown', 'wheel'] as const;
    events.forEach(name => window.addEventListener(name, input, true));
    window.addEventListener('blur', blur);
    window.addEventListener('focus', focus);
    check();
    const hourly = setInterval(check, CHECK_EVERY_MS);
    const rest = setInterval(() => {
      if (useUpdate.getState().phase === 'ready' && restingEnough(Date.now(), lastInput, leftAt)) void useUpdate.getState().install();
    }, 30_000);
    return () => {
      events.forEach(name => window.removeEventListener(name, input, true));
      window.removeEventListener('blur', blur);
      window.removeEventListener('focus', focus);
      clearInterval(hourly);
      clearInterval(rest);
    };
  }, [ready, auto]);
}
