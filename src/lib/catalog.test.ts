import { describe, expect, it } from 'vitest';
import { readAutomations, readSkills } from './catalog';

describe('catalog records', () => {
  it('keeps older files untouched and drops malformed entries instead of refusing the file', () => {
    expect(readAutomations(undefined)).toBeUndefined();
    expect(readSkills('nope')).toEqual([]);
    const autos = readAutomations([
      { id: 'a', name: '브리핑', prompt: '정리해 줘', project: null, schedule: { kind: 'weekdays', time: '09:00' }, enabled: true, createdAt: '2026-12-17T00:00:00Z', lastRun: { at: '2026-12-17T01:00:00Z', state: 'done' } },
      { id: 'b', name: '깨진 시각', prompt: 'x', project: null, schedule: { kind: 'daily', time: '9시' } },
      { id: 'c', name: '모델 필드 없음', prompt: 'x', project: null, schedule: { kind: 'weekly', weekday: 5, time: '18:00' }, lastRun: { at: 1, state: 'maybe' } },
      null, 'junk',
    ]);
    expect(autos).toHaveLength(2);
    expect(autos![0]).toMatchObject({ id: 'a', lastRun: { state: 'done' } });
    expect(autos![1]).toMatchObject({ id: 'c', enabled: true, schedule: { kind: 'weekly', weekday: 5, time: '18:00' } });
    expect('lastRun' in autos![1]).toBe(false);
    expect(readSkills([{ id: 's', name: 'pr', description: 'd', enabled: false, updatedAt: '2026-12-17T00:00:00Z' }, { id: 1 }]))
      .toEqual([{ id: 's', name: 'pr', description: 'd', enabled: false, updatedAt: '2026-12-17T00:00:00Z' }]);
  });
});
