import { describe, expect, it, vi } from 'vitest';
import type { Automation } from '../types';
import { createAutomationRunner } from './automationRunner';

function fixture(patch: Partial<Automation> = {}) {
  const automation: Automation = { id: 'a', name: '아침', prompt: '브리핑', project: null, enabled: true,
    createdAt: new Date(2026, 11, 23, 12).toISOString(), schedule: { kind: 'daily', time: '09:00' }, ...patch };
  const clock = { now: new Date(2026, 11, 24, 9, 0, 20), busy: false };
  const run = vi.fn(async () => ({ state: 'done' as const }));
  const tick = createAutomationRunner({ list: () => [automation], now: () => clock.now, busy: () => clock.busy, run,
    persist: async () => {}, update: (_, next) => void Object.assign(automation, next) });
  return { automation, clock, run, tick };
}
const settle = () => new Promise(resolve => setTimeout(resolve));

describe('automation runner', () => {
  it('runs once at the scheduled time and records the result', async () => {
    const { automation, run, tick } = fixture();
    tick(); tick(); await settle(); tick();
    expect(run).toHaveBeenCalledTimes(1);
    expect(automation.lastRun?.state).toBe('done');
  });
  it('waits for a busy target instead of skipping the run', async () => {
    const { clock, run, tick } = fixture();
    clock.busy = true; tick();
    clock.now = new Date(2026, 11, 24, 9, 30); tick();
    expect(run).not.toHaveBeenCalled();
    clock.busy = false; tick(); await settle();
    expect(run).toHaveBeenCalledTimes(1);
  });
  it('reports a run missed while the app was closed without starting it', () => {
    const { automation, clock, run, tick } = fixture();
    clock.now = new Date(2026, 11, 24, 14); tick();
    expect(run).not.toHaveBeenCalled();
    expect(automation.lastRun?.state).toBe('missed');
  });
  it('does nothing before the first scheduled time or while off', () => {
    for (const patch of [{ createdAt: new Date(2026, 11, 24, 9, 0, 10).toISOString() }, { enabled: false }]) {
      const { run, tick } = fixture(patch);
      tick();
      expect(run).not.toHaveBeenCalled();
    }
  });
  it('keeps the reason when a run cannot start', async () => {
    const { automation, run, tick } = fixture();
    run.mockRejectedValueOnce(new Error('먼저 사용할 모델을 골라 주세요.'));
    tick(); await settle();
    expect(automation.lastRun).toMatchObject({ state: 'error', note: '먼저 사용할 모델을 골라 주세요.' });
  });
});
