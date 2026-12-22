import { beforeEach, describe, expect, it, vi } from 'vitest';
import { activeTab, disposeBrowser, projectBrowser, useBrowsers } from './browser';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) });

const { useStore } = await import('../store');

const session = (id: string, sectionId: string) => ({
  id, sectionId, name: id, goal: '', dir: `projects/${id}`, imported: false, phase: 'plan' as const, suggestions: [], staff: {}, sessionId: '',
  messages: [], activity: [], createdAt: '', updatedAt: '',
});

beforeEach(() => {
  useStore.setState({
    view: 'work', activeId: 'a', running: [],
    data: { version: 3, sections: [{ id: 's1', name: '하나' }, { id: 's2', name: '둘' }], projects: [session('a', 's1'), session('b', 's1'), session('c', 's2')], today: ['a', 'b', 'c'], usage: { inputTokens: 0, outputTokens: 0, cacheTokens: 0, costUsd: 0, runs: 0 } },
  });
});

describe('삭제', () => {
  it('열려 있는 세션을 지우면 오늘 목록의 다른 세션으로 넘어간다', () => {
    useStore.getState().deleteSession('a');
    const s = useStore.getState();
    expect(s.data.projects.map((p) => p.id)).toEqual(['b', 'c']);
    expect(s.data.today).toEqual(['b', 'c']);
    expect(s.activeId).toBe('b');
    expect(s.view).toBe('work');
  });
  it('마지막 세션을 지우면 섹션 화면으로 돌아간다', () => {
    for (const id of ['a', 'b', 'c']) useStore.getState().deleteSession(id);
    const s = useStore.getState();
    expect(s.data.projects).toHaveLength(0);
    expect(s.view).toBe('home');
  });
  it('섹션 삭제는 소속 세션의 탭과 로그인 인계만 정리한다', async () => {
    const [a, b, c] = ['a', 'b', 'c'].map(projectBrowser);
    [a, b, c].forEach(activeTab);
    useStore.setState({ browserLogins: { a: 'first', b: 'second', c: 'third' } });
    useStore.getState().deleteSection('s1');
    expect(useStore.getState().browserLogins).toEqual({ c: 'third' });
    await vi.waitFor(() => expect(Object.keys(useBrowsers.getState())).toEqual([c]));
    await disposeBrowser(c);
    useStore.setState({ browserLogins: {} });
  });
  it('섹션을 지우면 그 안의 세션과 오늘 목록 항목도 함께 없어진다', () => {
    useStore.getState().deleteSection('s1');
    const s = useStore.getState();
    expect(s.data.sections.map((x) => x.id)).toEqual(['s2']);
    expect(s.data.projects.map((p) => p.id)).toEqual(['c']);
    expect(s.data.today).toEqual(['c']);
  });
});
