import { describe, expect, it } from 'vitest';
import { shortWhen, upcomingWhen } from './when';

const local = (s: string) => new Date(s);

describe('short times', () => {
  it('reads as minutes and hours today, then yesterday, then a day', () => {
    const now = local('2026-12-17T12:00:00');
    expect(shortWhen('2026-12-17T11:59:30', now)).toBe('방금');
    expect(shortWhen('2026-12-17T11:47:00', now)).toBe('13분');
    expect(shortWhen('2026-12-17T09:30:00', now)).toBe('2시간');
    expect(shortWhen('2026-12-16T23:30:00', now)).toBe('어제');
    expect(shortWhen('2026-12-14T09:00:00', now)).toBe('12/14');
    expect(shortWhen('not a date', now)).toBe('');
    expect(shortWhen('2026-12-17T12:30:00', now)).toMatch(/^\d{2}:\d{2}$/);
  });

  it('names an upcoming moment by today, tomorrow or the date', () => {
    const now = local('2026-12-17T12:00:00');
    expect(upcomingWhen(local('2026-12-17T18:00:00'), now)).toBe('18:00');
    expect(upcomingWhen(local('2026-12-18T09:00:00'), now)).toBe('내일 09:00');
    expect(upcomingWhen(local('2026-12-28T10:00:00'), now)).toBe('12/28 10:00');
  });
});
