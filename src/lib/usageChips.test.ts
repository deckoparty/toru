import { describe, expect, it } from 'vitest';
import { mergeLimit, readSavedLimits, tokenLabel } from './usage';
import { usageChips, type LimitDisplay } from './usageChips';

const plan = (name: string, remaining: number): LimitDisplay => ({ name, remaining, reset: 1_800_000_000 });
const nothing = () => [];
const latest = (inputTokens: number) => ({ runId: 'office_run', requestAt: '2026-12-01T00:00:00Z', usage: { inputTokens, outputTokens: 0 } });

describe('saved plan windows', () => {
  it('keeps only well-formed recent windows, one per kind', () => {
    const now = Math.floor(Date.now() / 1000);
    expect(readSavedLimits(undefined)).toEqual([]);
    const fresh = { kind: 'five_hour', status: 'allowed', utilization: .62, resetsAt: now + 3600, observedAt: now - 60 };
    expect(readSavedLimits([fresh, fresh, { ...fresh, kind: 'seven_day', utilization: 4 },
      { ...fresh, kind: '', status: 'allowed' }, { ...fresh, observedAt: now - 8 * 86400 }, { ...fresh, observedAt: now + 4000 },
      { ...fresh, kind: 'old', resetsAt: now - 2 * 86400 }, 'text'])).toEqual([fresh]);
  });
  it('replaces the earlier observation of the same window', () => {
    const first = mergeLimit(undefined, { kind: 'five_hour', status: 'allowed', utilization: .2 }, 1_000);
    const both = mergeLimit(first, { kind: 'seven_day', status: 'allowed', utilization: .5 }, 1_100);
    expect(both.map(limit => limit.kind)).toEqual(['seven_day', 'five_hour']);
    expect(mergeLimit(both, { kind: 'five_hour', status: 'rejected', utilization: 1 }, 1_200))
      .toEqual([{ kind: 'five_hour', status: 'rejected', utilization: 1, observedAt: 1_200 }, both[0]]);
    expect(mergeLimit(Array.from({ length: 8 }, (_, i) => ({ kind: 'k' + i, status: 'allowed', observedAt: 1 })), { kind: 'new', status: 'allowed' }, 2)).toHaveLength(6);
  });
  it('shortens token counts for the status bar without inventing precision', () => {
    expect(tokenLabel(950)).toBe('950');
    expect(tokenLabel(12_400)).toBe('1.2만');
    expect(tokenLabel(1_240_000)).toBe('124만');
  });
});

describe('usage chips', () => {
  it('shows the used share of the shortest window and flags a nearly empty one', () => {
    const chips = usageChips({ installed: ['claude', 'codex'], engine: 'claude',
      limits: id => id === 'claude' ? [plan('5시간', 38), plan('7일', 90)] : [plan('5시간', 8)], sample: () => undefined });
    expect(chips.map(chip => chip.text)).toEqual(['62%', '92%']);
    expect(chips[0].detail).toMatch(/^Claude · 5시간 62% 사용 · .+ 초기화$/);
    expect(chips.map(chip => chip.low)).toEqual([false, true]);
    expect(chips.map(chip => chip.current)).toEqual([true, false]);
  });
  it('falls back to the last measured request, then to a dash', () => {
    const chips = usageChips({ installed: ['claude', 'gemini'], engine: null, limits: nothing,
      sample: id => id === 'gemini' ? latest(12_400) : undefined });
    expect(chips[0]).toMatchObject({ text: '—', detail: 'Claude', low: false });
    expect(chips[1]).toMatchObject({ text: '1.2만', detail: 'Gemini · 최근 요청 12,400 토큰' });
  });
  it('marks an installed engine that cannot run yet', () => {
    expect(usageChips({ installed: ['pi'], engine: null, limits: nothing, sample: () => undefined })[0])
      .toMatchObject({ text: '—', detail: 'pi · 연결 준비 중' });
  });
});
