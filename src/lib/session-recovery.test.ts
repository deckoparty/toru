import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OfficeData, Project } from '../types';

const { ensureProjectDir, runChat, saveData } = vi.hoisted(() => ({
  ensureProjectDir: vi.fn<(dir: string) => Promise<void>>(),
  runChat: vi.fn<(req: import('./bridge').ChatRequest) => Promise<void>>(),
  saveData: vi.fn<(data: OfficeData) => Promise<void>>(),
}));
vi.mock('./bridge', () => ({ inTauri: false, ensureProjectDir, runChat, saveData, readDesignImage: vi.fn() }));
const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
});

const { useStore, needsSessionRun, findPath, migrate } = await import('../store');
const get = useStore.getState;
const oldProject = (): Project => ({
  id: 'existing', sectionId: 's', name: '기존 프로젝트', dir: 'D:\\기존 프로젝트', imported: true,
  goal: '', phase: 'plan', suggestions: [], staff: {}, sessionId: '',
  messages: [{ id: 'm', role: 'user', at: '', text: '기존 요청' }], activity: [], createdAt: '', updatedAt: '',
});

function init() {
  const data: OfficeData = {
    version: 3, sections: [{ id: 's', name: '프로젝트' }], projects: [oldProject()], today: ['existing'],
    usage: { inputTokens: 17, outputTokens: 3, cacheTokens: 0, costUsd: .17, runs: 1 },
  };
  useStore.setState({ view: 'home', activeId: 'existing', running: [], data, settings: { ...get().settings, engine: 'claude' } });
}

beforeEach(() => {
  vi.useFakeTimers();
  ensureProjectDir.mockReset().mockResolvedValue(undefined);
  runChat.mockReset().mockResolvedValue(undefined);
  saveData.mockReset().mockResolvedValue(undefined);
  init();
});

afterEach(async () => {
  await vi.runOnlyPendingTimersAsync();
  vi.useRealTimers();
});

const base = { sectionId: 's', title: '', prompt: '' };

describe('name-first Drop creation', () => {
  it('opens an ungrouped Drop without a default engine and persists it without touching old files or running', async () => {
    useStore.setState({ settings: { ...get().settings, engine: null } });
    const before = structuredClone(get().data);
    const project = await get().createDrop({ title: '  다음 발표  ' });
    expect(project).toMatchObject({ name: '다음 발표', sectionId: '', sessionId: '', goal: '', messages: [], imported: false });
    expect(ensureProjectDir).toHaveBeenCalledExactlyOnceWith(project.dir);
    expect(get()).toMatchObject({ view: 'work', activeId: project.id, workFrom: 'home' });
    expect(get().data.projects[1]).toEqual(before.projects[0]);
    expect(get().data.sections).toEqual(before.sections);
    expect(runChat).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(300);
    expect(migrate(saveData.mock.lastCall?.[0])?.projects[0]).toMatchObject({ id: project.id, sectionId: '', dir: project.dir });
  });

  it('preserves explicit list context and ignores a filesystem path typed as the name', async () => {
    const path = 'D:\\notes';
    const project = await get().createDrop({ title: path, sectionId: 's' });
    expect(project).toMatchObject({ name: path, sectionId: 's', imported: false });
    expect(ensureProjectDir).toHaveBeenCalledExactlyOnceWith(project.dir);
    expect(project.dir).toMatch(/^projects\//);
    expect(runChat).not.toHaveBeenCalled();
  });

  it('links only the explicitly supplied folder; it never resumes an old thread at creation', async () => {
    const folder = 'D:\\work\\shared slides';
    const project = await get().createDrop({ title: '슬라이드', folder });
    expect(ensureProjectDir).toHaveBeenCalledExactlyOnceWith(folder);
    expect(project).toMatchObject({ dir: folder, imported: true, sessionId: '', messages: [] });
    expect(runChat).not.toHaveBeenCalled();
  });

  it('requires a name even if a folder was picked and retains the original state on failure', async () => {
    const data = get().data;
    await expect(get().createDrop({ title: '  ', folder: '/sample/work' })).rejects.toThrow('방울 이름');
    expect(ensureProjectDir).not.toHaveBeenCalled();
    ensureProjectDir.mockRejectedValueOnce(new Error('access denied'));
    await expect(get().createDrop({ title: '초안', folder: '/sample/work' })).rejects.toThrow('선택한 폴더를 열 수 없어요');
    expect(get().data).toBe(data);
    expect(runChat).not.toHaveBeenCalled();
  });
});

describe('recoverable session creation', () => {
  it('keeps the exact selected folder, opens the session and does not send an empty request', async () => {
    const folder = 'C:\\My work\\notes';
    const before = structuredClone(get().data);
    const project = await get().createSession({ ...base, folder, prompt: '  ', continuePrev: true });
    expect(ensureProjectDir).toHaveBeenCalledExactlyOnceWith(folder);
    expect(project).toMatchObject({ dir: folder, name: 'notes', goal: '', imported: true, sessionId: '', messages: [], activity: [] });
    expect(get()).toMatchObject({ activeId: project.id, view: 'work', running: [] });
    expect(get().data.projects[1]).toEqual(before.projects[0]);
    expect(get().data.today).toEqual(['existing', project.id]);
    expect(get().data.usage).toEqual(before.usage);
    expect(runChat).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(300);
    expect(saveData.mock.lastCall?.[0].projects[0].dir).toBe(folder);
  });

  it('keeps an existing thread on its actual engine and uses the saved Drop override for a new one', async () => {
    const target = get().data.projects[0];
    target.sessionId = 'claude-thread'; target.agent = 'claude'; target.engine = 'codex';
    await get().send(target.id, '이어서 작업');
    expect(runChat).toHaveBeenLastCalledWith(expect.objectContaining({ provider: 'claude', resume: 'claude-thread' }));
    get().newChat(target.id);
    await get().send(target.id, '새 대화');
    expect(runChat).toHaveBeenLastCalledWith(expect.objectContaining({ provider: 'codex', resume: undefined }));
    await get().setDropEngine(target.id);
    get().newChat(target.id);
    await get().send(target.id, '기본 엔진 대화');
    expect(runChat).toHaveBeenLastCalledWith(expect.objectContaining({ provider: 'claude', resume: undefined }));
  });

  it('restores the last engine if the override cannot be saved, and permits retrying', async () => {
    const target = get().data.projects[0];
    saveData.mockRejectedValueOnce(new Error('write failed'));
    await expect(get().setDropEngine(target.id, 'codex')).rejects.toThrow('write failed');
    expect(get().data.projects[0].engine).toBeUndefined();
    expect(get().saveError).toBe(true);
    await get().setDropEngine(target.id, 'codex');
    expect(saveData.mock.lastCall?.[0].projects[0].engine).toBe('codex');
    expect(get().saveError).toBe(false);
  });

  it('does not create a work folder as a side effect of an unsendable first prompt', async () => {
    useStore.setState({ settings: { ...get().settings, engine: null } });
    await expect(get().createSession({ ...base, title: '초안', prompt: '아직 보낼 수 없음' })).rejects.toThrow('기본 모델');
    expect(ensureProjectDir).not.toHaveBeenCalled();
    expect(runChat).not.toHaveBeenCalled();
  });

  it('does not launch a run if a pasted path is the whole request', async () => {
    const folder = 'C:\\My work\\notes';
    expect(needsSessionRun(' “‘not a path” ', folder)).toBe(true);
    expect(needsSessionRun(' “' + folder + '” ', folder)).toBe(false);
    const project = await get().createSession({ ...base, prompt: '"' + folder + '"' });
    expect(project).toMatchObject({ dir: folder, goal: '', imported: true });
    expect(runChat).not.toHaveBeenCalled();
  });

  it('preserves the selected target and provides a recoverable failure instead of creating a different one', async () => {
    const before = get().data;
    const folder = 'Z:\\missing';
    ensureProjectDir.mockRejectedValueOnce(new Error('private service implementation details'));
    await expect(get().createSession({ ...base, prompt: '이전 요구 반영해줘', folder, newSectionName: '새 섹션' }))
      .rejects.toThrow('선택한 폴더를 열 수 없어요.');
    expect(ensureProjectDir).toHaveBeenCalledExactlyOnceWith(folder);
    expect(get().data).toBe(before);
    expect(get()).toMatchObject({ view: 'home', activeId: 'existing', running: [] });
    expect(runChat).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(300);
    expect(saveData).not.toHaveBeenCalled();
    const retried = await get().createSession({ ...base, folder: 'D:\\now-valid', newSectionName: ' 새 섹션 ' });
    expect(get().data.sections).toEqual([...before.sections, { id: retried.sectionId, name: '새 섹션' }]);
    expect(get().data.projects[0].sectionId).toBe(retried.sectionId);
  });

  it('rejects relative folder links before invoking a bridge command that may create directories', async () => {
    const before = get().data;
    await expect(get().createSession({ ...base, folder: 'projects/not-a-link' })).rejects.toThrow('선택한 폴더를 열 수 없어요.');
    expect(ensureProjectDir).not.toHaveBeenCalled();
    expect(get().data).toBe(before);
  });

  it('fails an unavailable inferred folder and supports intentionally detaching it', async () => {
    const prompt = 'D:\\away 에서 새 작업';
    ensureProjectDir.mockRejectedValueOnce('unavailable');
    await expect(get().createSession({ ...base, prompt })).rejects.toThrow('선택한 폴더를 열 수 없어요.');
    expect(ensureProjectDir).toHaveBeenCalledExactlyOnceWith('D:\\away');
    const project = await get().createSession({ ...base, prompt, folder: '' });
    expect(project.imported).toBe(false);
    expect(ensureProjectDir).toHaveBeenLastCalledWith(project.dir);
    expect(runChat).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ project: project.dir, resume: undefined }));
  });

  it('does not confuse web addresses and links with folder references', async () => {
    const url = 'https://example.com/image.png';
    expect(findPath('"' + url + '" 열어줘')).toBeUndefined();
    expect(findPath('이 URL 비교: ' + url + ' / https://www.other.example')).toBeUndefined();
    const project = await get().createSession({ ...base, prompt: 'Open ' + url });
    expect(project.imported).toBe(false);
    expect(runChat).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ project: project.dir }));
  });

  it('keeps explicit resume for an actual prompt in a linked folder', async () => {
    const folder = 'D:\\select-me';
    const prompt = '초안 이어서 작업해줘';
    await get().createSession({ ...base, folder, prompt, continuePrev: true });
    expect(runChat).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ project: folder, resume: '__continue__', prompt: expect.stringContaining(prompt) }));
  });

  it('does not create a section on storage failure with no linked folder', async () => {
    const before = get().data;
    ensureProjectDir.mockRejectedValueOnce('unavailable');
    await expect(get().createSession({ ...base, prompt: '새 요청', newSectionName: '새 섹션' })).rejects.toThrow('새 작업 폴더를 만들 수 없어요.');
    expect(get().data).toBe(before);
    expect(runChat).not.toHaveBeenCalled();
  });

  it('does not orphan a new session when its target section is deleted during folder validation', async () => {
    let release: () => void = () => { throw new Error(); };
    ensureProjectDir.mockImplementationOnce(() => new Promise<void>(r => { release = r; }));
    const pending = get().createSession({ ...base, folder: 'D:\\linked' });
    get().renameSection('s', 'new name');
    get().deleteSection('s');
    release();
    await expect(pending).rejects.toThrow('선택한 섹션이 없어요.');
    expect(get().data.projects).toEqual([]);
    expect(runChat).not.toHaveBeenCalled();
  });
});

describe('preserve all saved conversations', () => {
  it('keeps more than 30 conversations through new chat, save and reopen', async () => {
    const project = oldProject();
    project.history = Array.from({ length: 30 }, (_, i) => ({
      id: 'old-' + i, title: '기록 ' + i, messages: [], sessionId: 'session-' + i, suggestions: [], updatedAt: '',
    }));
    useStore.setState(s => ({ data: { ...s.data, projects: [project] } }));
    get().newChat(project.id);
    expect(get().data.projects[0].history).toHaveLength(31);
    await vi.advanceTimersByTimeAsync(300);
    const saved = saveData.mock.lastCall?.[0];
    expect(saved?.projects[0].history?.at(-1)?.id).toBe('old-29');
    useStore.setState({ data: structuredClone(saved!) });
    get().openChat(project.id, 'old-29');
    expect(get().data.projects[0].sessionId).toBe('session-29');
    expect(get().data.projects[0].history).toHaveLength(30);
  });
});
