import { describe, expect, it } from 'vitest';
import { lastRunLabel, nextRun, scheduleLabel, weekdayIndex } from './schedule';

const at = (s: string) => new Date(s);

describe('automation schedule', () => {
  it('names each cadence in Korean', () => {
    expect(scheduleLabel({ kind: 'daily', time: '09:00' })).toBe('매일 09:00');
    expect(scheduleLabel({ kind: 'weekdays', time: '18:30' })).toBe('주중 18:30');
    expect(scheduleLabel({ kind: 'weekly', weekday: 5, time: '18:00' })).toBe('매주 금요일 18:00');
    expect(scheduleLabel({ kind: 'weekly', time: '10:00' })).toBe('매주 월요일 10:00');
    expect([weekdayIndex('일'), weekdayIndex('금'), weekdayIndex('')]).toEqual([0, 5, 1]);
  });

  it('rolls a passed time to the next matching day', () => {
    // 2026-12-17 is a Thursday.
    const thursday = at('2026-12-17T10:30:00');
    const local = (d: Date) => `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
    expect(local(nextRun({ kind: 'daily', time: '09:00' }, thursday))).toBe('12/18 9:00');
    expect(local(nextRun({ kind: 'daily', time: '11:00' }, thursday))).toBe('12/17 11:00');
    // Friday 09:00 is next; a Friday 18:00 weekly run lands the same week, a Monday one next week.
    expect(local(nextRun({ kind: 'weekdays', time: '09:00' }, at('2026-12-18T12:00:00')))).toBe('12/21 9:00');
    expect(local(nextRun({ kind: 'weekly', weekday: 5, time: '18:00' }, thursday))).toBe('12/18 18:00');
    expect(local(nextRun({ kind: 'weekly', weekday: 1, time: '10:00' }, thursday))).toBe('12/21 10:00');
  });

  it('falls back to sane clock values and describes the last run', () => {
    const from = at('2026-12-17T10:00:00');
    expect(nextRun({ kind: 'daily', time: 'bad' }, from).getHours()).toBe(9);
    expect(nextRun({ kind: 'daily', time: '99:99' }, from).getHours()).toBe(23);
    const now = at('2026-12-17T12:00:00');
    expect(lastRunLabel({ at: '2026-12-17T11:58:00', state: 'done' }, now)).toBe('성공 · 2분 전');
    expect(lastRunLabel({ at: '2026-12-16T11:00:00', state: 'error' }, now)).toBe('실패 · 1일 전');
    expect(lastRunLabel({ at: '2026-12-14T11:00:00', state: 'error' }, now)).toBe('실패 · 3일 전');
  });
});
