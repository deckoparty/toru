import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OfficeData } from '../types';
import * as bridge from './bridge';
import { newSpaceIdentity } from './spaceIdentity';

const KEY = 'claude-office/state-v2';
const storage = new Map<string, string>();
const getItem = vi.fn((key: string) => storage.get(key) ?? null);
const setItem = vi.fn((key: string, value: string) => void storage.set(key, value));
vi.stubGlobal('localStorage', { getItem, setItem });
const { useStore } = await import('../store');
const get = useStore.getState;
const saved: OfficeData = {
  version: 3, sections: [{ id: 's', name: '꼭 지킬 기록' }], projects: [{
    id: 'keep', sectionId: 's', name: '작업', goal: '', dir: 'projects/keep', imported: false, phase: 'plan',
    suggestions: [], staff: {}, sessionId: 'preserved-id', messages: [{ id: 'm', role: 'user', text: '작업 기록', at: '' }],
    activity: [], createdAt: '', updatedAt: '',
  }],
  today: ['keep'], usage: { inputTokens: 100, outputTokens: 50, cacheTokens: 0, runs: 2, costUsd: .01 },
};

beforeEach(() => {
  vi.useFakeTimers();
  storage.clear();
  getItem.mockClear();
  setItem.mockClear();
  useStore.setState({
    data: { ...saved, sections: [{ id: 'initial', name: '기본' }], projects: [], today: [] },
    ready: false, loadError: false, view: 'home', workFrom: 'home', activeId: null,
  });
});
afterEach(async () => {
  await vi.runOnlyPendingTimersAsync();
  vi.useRealTimers();
});

describe('boot recovery without overwriting the session file', () => {
  it.each([
    '', 'null', '{', '[]', '{"version":9,"projects":[]}', '{"version":3}',
    '{"version":3,"projects":{}}', '{"version":3,"projects":[null]}',
    '{"version":3,"projects":[{"id":"partial"}]}',
    '{"version":3,"projects":[],"usage":{"costUsd":"wrong type"}}',
  ])(
    'keeps stored bytes when startup cannot read %s', async raw => {
      storage.set(KEY, raw);
      const initial = get().data;
      await get().init();
      expect(get()).toMatchObject({ ready: false, loadError: true });
      expect(get().data).toBe(initial);
      await vi.advanceTimersByTimeAsync(1000);
      expect(setItem).not.toHaveBeenCalled();
      expect(storage.get(KEY)).toBe(raw);
    },
  );

  it('recovers on retry without rewriting valid saved bytes', async () => {
    const status = vi.spyOn(bridge, 'agentStatus');
    try {
      const raw = JSON.stringify(saved);
      storage.set(KEY, raw);
      getItem.mockImplementationOnce(() => { throw Error('temporary read failure'); });
      await get().init();
      expect(get()).toMatchObject({ ready: false, loadError: true });
      expect(status).not.toHaveBeenCalled();
      const retry = get().init();
      expect(get().init()).toBe(retry);
      await retry;
      expect(get()).toMatchObject({ ready: true, loadError: false });
      expect(get().data.today).toEqual(saved.today);
      expect(get().data.projects[0]).toMatchObject(saved.projects[0]);
      expect(get().data.usage).toEqual(saved.usage);
      await vi.advanceTimersByTimeAsync(1000);
      expect(setItem).not.toHaveBeenCalled();
      expect(storage.get(KEY)).toBe(raw);
    } finally {
      status.mockRestore();
    }
  });

  it('opens version 2 sessions without requiring newer layout and archive fields', async () => {
    const p = saved.projects[0];
    const raw = JSON.stringify({ version: 2, projects: [{
      id: p.id, name: p.name, dir: p.dir, messages: p.messages, activity: p.activity, sessionId: p.sessionId,
    }] });
    storage.set(KEY, raw);
    await get().init();
    expect(get()).toMatchObject({ ready: true, loadError: false });
    expect(get().data.projects[0]).toMatchObject({ id: p.id, messages: p.messages, sessionId: p.sessionId });
    await vi.advanceTimersByTimeAsync(300);
    expect(storage.get(KEY)).toBe(raw);
  });

  it('creates and saves the space stamp before a project is ever selected, then never redraws on rename', async () => {
    storage.set(KEY, JSON.stringify(saved));
    await get().init();
    const run = vi.spyOn(bridge, 'runChat');
    try {
      const created = await get().createSession({ sectionId: 's', title: '새 지도', prompt: '', background: true });
      expect(get().view).not.toBe('work');
      expect(created.identity).toMatchObject({ version: 1, motif: 'pin' });
      await vi.advanceTimersByTimeAsync(300);
      expect(JSON.parse(storage.get(KEY)!).projects.find((p: { id: string }) => p.id === created.id).identity).toEqual(created.identity);
      get().openSession(created.id);
      get().renameSession(created.id, '개발로 이름 바꿈');
      await vi.advanceTimersByTimeAsync(300);
      useStore.setState({ ready: false, activeId: null });
      await get().init();
      expect(get().data.projects.find(p => p.id === created.id)).toMatchObject({ name: '개발로 이름 바꿈', identity: created.identity });
      expect(run).not.toHaveBeenCalled();
    } finally { run.mockRestore(); }
  });

  it('supplies a legacy stamp without saving over read-only data and keeps it on the first edit', async () => {
    const raw = JSON.stringify(saved);
    storage.set(KEY, raw);
    await get().init();
    const [project] = get().data.projects;
    expect(project.identity).toEqual(newSpaceIdentity(project.id, project.name));
    await vi.advanceTimersByTimeAsync(300);
    expect(storage.get(KEY)).toBe(raw);
    get().renameSession(project.id, '물류 API');
    await vi.advanceTimersByTimeAsync(300);
    expect(JSON.parse(storage.get(KEY)!).projects[0].identity).toEqual(project.identity);
  });

  it('keeps the correct way back through switching the working Space', async () => {
    storage.set(KEY, JSON.stringify(saved));
    await get().init();
    get().goLibrary();
    get().openSession('keep');
    expect(get()).toMatchObject({ view: 'work', workFrom: 'library', activeId: 'keep' });
    get().startWork(['keep', 'missing', 'keep']);
    expect(get()).toMatchObject({ view: 'work', workFrom: 'library', data: { today: ['keep'] } });
    get().goHome();
    get().openSession('keep');
    expect(get()).toMatchObject({ view: 'work', workFrom: 'home' });
  });

  it('writes the preview sample only when the key is actually absent', async () => {
    await get().init();
    expect(get()).toMatchObject({ ready: true, loadError: false });
    await vi.advanceTimersByTimeAsync(300);
    expect(setItem).toHaveBeenCalledTimes(1);
    // A browser preview starts from the sample Drops; the desktop app still starts empty.
    const written = JSON.parse(storage.get(KEY)!);
    expect(written.version).toBe(3);
    expect(written.projects.map((p: { id: string }) => p.id)).toContain('decko_pricing');
    expect(written.automations).toHaveLength(3);
  });
});
