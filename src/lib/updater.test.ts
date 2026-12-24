import { describe, expect, it } from 'vitest';
import { AWAY_MS, holdsUpdate, IDLE_MS, restingEnough } from './updater';

describe('업데이트 설치 시점', () => {
  it('작업 중이거나 보내지 않은 글이 있으면 미룬다', () => {
    expect(holdsUpdate(true, false)).toBe('work');
    expect(holdsUpdate(false, true)).toBe('draft');
    expect(holdsUpdate(false, false)).toBeNull();
  });

  it('창을 2분 떠났거나 5분 손대지 않아야 저절로 설치한다', () => {
    const now = 10_000_000;
    expect(restingEnough(now, now, null)).toBe(false);
    expect(restingEnough(now, now, now - AWAY_MS)).toBe(true);
    expect(restingEnough(now, now - IDLE_MS, null)).toBe(true);
    expect(restingEnough(now, now - IDLE_MS + 1, now - AWAY_MS + 1)).toBe(false);
  });
});
