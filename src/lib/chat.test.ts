import * as browser from './browser';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) });

const { useStore, parseMarkers } = await import('../store');
const bridge = await import('./bridge');
const realSend = useStore.getState().send;
const msg = (id: string, role: 'user' | 'assistant', text: string) => ({ id, role, text, at: '2026-01-01T00:00:00Z' });

const project = () => ({
  id: 'a', sectionId: 's', name: 'a', goal: '', dir: 'projects/a', imported: false, phase: 'plan' as const, suggestions: ['다음'], staff: {}, sessionId: 'sess-1', agent: 'claude' as const,
  messages: [msg('1', 'user', '메모 앱 만들어줘'), msg('2', 'assistant', '기획을 시작할게요')], activity: [], createdAt: '', updatedAt: '',
});
const cur = () => useStore.getState().data.projects[0];

beforeEach(() => {
  useStore.setState({
    view: 'work', activeId: 'a', running: [], directRunning: [], browserLogins: {}, send: realSend,
    data: { version: 3, sections: [{ id: 's', name: 's' }], projects: [project()], today: ['a'], usage: { inputTokens: 0, outputTokens: 0, cacheTokens: 0, costUsd: 0, runs: 0 } },
  });
});

describe('정보 요청 표식', () => {
  it('offers a browser handoff instead of a credential form, only after the worker finishes', async () => {
    expect(parseMarkers('[[LOGIN]] 예시').login).toBeUndefined();
    const target = vi.spyOn(browser, 'prepareAgent').mockResolvedValue({ project: 'project:a', id: 'page-a', helper: 'toru-browser.cjs' });
    const environment = vi.spyOn(bridge, 'inTauri', 'get').mockReturnValue(true);
    const run = vi.spyOn(bridge, 'runChat').mockImplementation(async req => {
      expect(req.guide).toContain('node "toru-browser.cjs" <동작>');
      expect(req.browserTarget).toEqual({ id: 'page-a', project: 'project:a' });
      expect(req.prompt).not.toContain('page-a');
      req.onText?.('브라우저에서 로그인해 주세요.\n[[ASK: 비밀번호!]]\n[[LOGIN]]');
      expect(useStore.getState().browserLogins.a).toBeUndefined();
    });
    try {
      useStore.setState(s => ({ browserLogins: { other: 'other-reply' }, settings: { ...s.settings, engine: 'codex' } }));
      await realSend('a', '페이지 열기');
      expect(cur().ask).toBeUndefined();
      expect(cur().messages.at(-1)?.text).toBe('브라우저에서 로그인해 주세요.');
      expect(useStore.getState().browserLogins.a).toEqual(cur().messages.at(-1)?.id);
      expect(run).toHaveBeenCalledTimes(1);
      run.mockResolvedValue(undefined);
      await realSend('a', '계속');
      expect(useStore.getState().browserLogins).toEqual({ other: 'other-reply' });
    } finally { run.mockRestore(); target.mockRestore(); environment.mockRestore(); }
  });
  it('continues non-browser work without suggesting another browser when native setup fails', async () => {
    const environment = vi.spyOn(bridge, 'inTauri', 'get').mockReturnValue(true);
    const target = vi.spyOn(browser, 'prepareAgent').mockRejectedValue(new Error('no webview'));
    const run = vi.spyOn(bridge, 'runChat').mockResolvedValue(undefined);
    try {
      useStore.setState(s => ({ settings: { ...s.settings, engine: 'codex' } }));
      await realSend('a', '목록 정리');
      expect(run).toHaveBeenCalledTimes(1);
      expect(run.mock.calls[0][0].guide).toContain('브라우저가 필요한 단계만 보류');
      expect(run.mock.calls[0][0].prompt).toContain('브라우저 연결 불가');
    } finally { run.mockRestore(); target.mockRestore(); environment.mockRestore(); }
  });
  it('[[ASK]] 를 칸으로 바꾸고 ! 는 비밀 칸으로 본다', () => {
    const m = parseMarkers('로그인이 필요해요.\n[[ASK: 아이디 | 비밀번호!]]');
    expect(m.text).toBe('로그인이 필요해요.');
    expect(m.ask).toEqual([{ label: '아이디', secret: false }, { label: '비밀번호', secret: true }]);
  });
  it('표식이 없으면 ask 도 없다', () => {
    expect(parseMarkers('그냥 답').ask).toBeUndefined();
  });
});

describe('대화 여러 개', () => {
  it('releases the session browser when its login conversation is replaced or deleted', () => {
    const pending = 'assistant-login';
    useStore.setState({ browserLogins: { a: pending } });
    useStore.getState().cancelBrowserLogin('another');
    expect(useStore.getState().browserLogins.a).toEqual(pending);
    useStore.getState().newChat('a');
    expect(useStore.getState().browserLogins.a).toBeUndefined();
    useStore.setState({ browserLogins: { a: pending } });
    useStore.getState().deleteSession('a');
    expect(useStore.getState().browserLogins.a).toBeUndefined();
  });
  it('방울의 실제 실행만 메인 관람 대상으로 노출하고, 완료되면 해제한다', async () => {
    let finish!: () => void;
    const bridgeRun = vi.spyOn(bridge, 'runChat').mockImplementation(() => new Promise<void>(ok => { finish = ok; }));
    try {
      useStore.setState(s => ({ running: ['other-office'], settings: { ...s.settings, engine:'codex' } }));
      const sent = useStore.getState().send('a', '이 방울 파일 확인해 줘.');
      expect(useStore.getState().directRunning).toEqual(['a']);
      expect(useStore.getState().running).toEqual(['other-office','a']);
      finish();
      await sent;
      expect(useStore.getState().directRunning).toEqual([]);
      expect(useStore.getState().running).toEqual(['other-office']);
    } finally { bridgeRun.mockRestore(); }
  });
  it('새 대화를 열면 지금 대화는 목록에 남고 현재 대화는 비워진다', () => {
    useStore.getState().newChat('a');
    expect(cur().messages).toEqual([]);
    expect(cur().sessionId).toBe('');
    expect(cur().history).toHaveLength(1);
    expect(cur().history![0].title).toBe('메모 앱 만들어줘');
    expect(cur().history![0].sessionId).toBe('sess-1');
  });
  it('비어 있는 대화는 목록에 쌓지 않는다', () => {
    useStore.getState().newChat('a');
    useStore.getState().newChat('a');
    expect(cur().history).toHaveLength(1);
  });
  it('지난 대화를 열면 현재 대화와 맞바뀐다', () => {
    useStore.getState().newChat('a');
    useStore.setState((s) => ({ data: { ...s.data, projects: [{ ...s.data.projects[0], messages: [msg('9', 'user', '다른 일'), msg('10', 'assistant', '네')], sessionId: 'sess-2' }] } }));
    const past = cur().history![0];
    useStore.getState().openChat('a', past.id);
    expect(cur().messages[0].text).toBe('메모 앱 만들어줘');
    expect(cur().sessionId).toBe('sess-1');
    expect(cur().history).toHaveLength(1);
    expect(cur().history![0].title).toBe('다른 일');
  });
  it('작업 중에는 대화를 바꾸지 못한다', () => {
    useStore.setState({ running: ['a'] });
    useStore.getState().newChat('a');
    expect(cur().messages).toHaveLength(2);
  });
  it('지난 대화를 지운다', () => {
    useStore.getState().newChat('a');
    useStore.getState().deleteChat('a', cur().history![0].id);
    expect(cur().history).toEqual([]);
  });
});

describe('정보 입력 보내기', () => {
  it('비밀 칸은 대화 기록에 남기지 않고 Claude 에게만 보낸다', async () => {
    const send = vi.fn(async () => {});
    useStore.setState((s) => ({ send, data: { ...s.data, projects: [{ ...s.data.projects[0], ask: [{ label: '아이디', secret: false }, { label: '비밀번호', secret: true }] }] } }));
    await useStore.getState().answerAsk('a', ['kim', 'p@ss']);
    const [, shown, opts] = send.mock.calls[0] as unknown as [string, string, { prompt: string }];
    expect(shown).toBe('아이디: kim\n비밀번호: ••••••••');
    expect(shown).not.toContain('p@ss');
    expect(opts.prompt).toContain('비밀번호: p@ss');
  });
});
