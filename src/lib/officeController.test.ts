import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OfficeData, Project } from '../types';
import type { ChatRequest } from './bridge';
import { createOffice } from './officeController';
import { sectionWorkThreads } from './sectionSessions';
import { DEFAULT_PROFILE } from './persona';
import type { Settings } from './settings';
import type { Provider } from './providers';

const { runChat, officeReceipt, readDesignImage } = vi.hoisted(() => ({
  runChat: vi.fn<(req: ChatRequest) => Promise<void>>(), officeReceipt: vi.fn(),
  readDesignImage: vi.fn<typeof import('./bridge').readDesignImage>(),
}));
vi.mock('./bridge', () => ({ inTauri: true, runChat, officeReceipt, readDesignImage, saveAttachment: vi.fn() }));

const target = (id: string, name: string, dir = 'projects/' + id) => ({ id, name, dir, messages: [], activity: [] } as unknown as Project);
const taskKey = () => 'office_b886f149-23ca-45cf-a2ac-1c37e345b66e';
let save: ReturnType<typeof vi.fn<() => Promise<void>>>;
function setup(projects = [target('t', '트윌룸'), target('d', '덱코'), target('l', '덱코랜드')], restore?:OfficeData) {
  const data = restore ?? { version: 3, projects, sections: [], today: [], usage: { runs: 0, costUsd: 0, inputTokens: 0, outputTokens: 0, cacheTokens: 0 } } as OfficeData;
  const state = { data, ready: true, running: [] as string[], settings: { engine: 'claude', saver:true, team:false, persona: DEFAULT_PROFILE } satisfies Settings as Settings, installed: (_id: Provider) => true };
  const persist = vi.fn<() => Promise<void>>().mockResolvedValue();
  save = persist;
  let sequence = 0;
  const api = createOffice({
    get: () => state,
    commit: fn => fn(data), persist, issue: k => k === 'office' ? 'office_b886f149-23ca-45cf-a2ac-' + String(++sequence).padStart(12,'0') : k + '_' + ++sequence,
    create: async (text, id) => {
      const existing=data.projects.find(p=>p.id===id);
      if (existing) return existing;
      const p = target(id, text); data.projects.push(p); return p;
    },
    running: (on, id) => { state.running = on ? [...state.running, id] : state.running.filter(p => p !== id); },
    log: (id, a) => data.projects.find(p => p.id === id)?.activity.push({ ...a, id: String(++sequence), at: '' }),
    usage: vi.fn(), parse: text => text.replace(/\[\[.*\]\]/g, '').trim(),
  });
  return { state, api, data, tasks: () => data.office?.flatMap(t => t.runs) ?? [] };
}
beforeEach(() => {
  runChat.mockReset().mockResolvedValue();
  officeReceipt.mockReset().mockResolvedValue(false);
  readDesignImage.mockReset().mockRejectedValue(new Error('No verified image'));
});

describe('Section workspace', () => {
  function fixture() {
    const a = target('l', '덱코랜드');
    const b = target('d', '덱코');
    const c = target('t', '또르');
    const other = target('school', '수업자료');
    a.sectionId = b.sectionId = c.sectionId = 'projects';
    other.sectionId = 'school';
    const app = setup([a,b,c,other]);
    app.data.sections = [{id:'projects',name:'프로젝트'},{id:'school',name:'수업'}];
    return app;
  }

  it('routes three exact names, keeps the combined turn, and cancels only the selected execution', async () => {
    const { api, data, tasks } = fixture();
    const complete = new Map<string, (answer: string) => void>();
    runChat.mockImplementation(req => new Promise<void>((resolve, reject) => {
      req.onSession?.('fixture-' + req.project);
      complete.set(req.project, answer => { req.onText?.(answer); resolve(); });
      req.signal?.addEventListener('abort', () => reject(new Error('cancelled')), { once: true });
    }));
    const first = '덱코랜드 지도 수정.\n덱코 요금제 수정.\n또르 검색 화면 수정.';
    await api.submit(first, undefined, [], false, { sectionId:'projects' });
    expect(data.office?.[0].text).toBe(first);
    expect(tasks().map(r=>[r.project,r.request,r.state])).toEqual([
      ['l','덱코랜드 지도 수정.','running'],['d','덱코 요금제 수정.','running'],['t','또르 검색 화면 수정.','queued'],
    ]);
    await vi.waitFor(() => expect(runChat.mock.calls.map(([r])=>r.project)).toEqual(['projects/l','projects/d']));
    api.stop(tasks()[0].id);
    await vi.waitFor(() => expect(tasks().map(r=>r.state)).toEqual(['stopped','running','running']));
    await vi.waitFor(() => expect(complete.has('projects/t')).toBe(true));
    complete.get('projects/d')?.('가격 답변');
    complete.get('projects/t')?.('검색 답변');
    await vi.waitFor(() => expect(tasks().map(r=>r.state)).toEqual(['stopped','done','done']));
    expect(sectionWorkThreads(data.projects,data.office ?? [],'school')).toEqual([]);
    expect(sectionWorkThreads(data.projects,data.office ?? [],'projects').find(t=>t.projectId==='d')?.runs.map(r=>r.answer)).toEqual(['가격 답변']);
    expect(sectionWorkThreads(data.projects,data.office ?? [],'projects').find(t=>t.projectId==='t')?.runs.map(r=>r.answer)).toEqual(['검색 답변']);
    const prior = tasks()[1];
    await api.submit('이어서 가격 문구를 다듬어 줘.', undefined, [], false, { sectionId:'projects',threadId:prior.id });
    expect(tasks().at(-1)).toMatchObject({ project:'d',continueFrom:prior.id });
    await vi.waitFor(() => expect(runChat.mock.calls.at(-1)?.[0]).toMatchObject({ project:'projects/d',provider:'claude',resume:prior.session }));
    complete.get('projects/d')?.('후속 가격 답변');
    await vi.waitFor(() => expect(tasks().at(-1)?.state).toBe('done'));
    expect(sectionWorkThreads(data.projects,data.office ?? [],'projects').find(t=>t.id===prior.id)?.runs.map(r=>r.answer)).toEqual(['가격 답변','후속 가격 답변']);
  });

  it('refuses ambiguous, cross-section, and directly imported work before any request is saved or run', async () => {
    const { api, data } = fixture();
    const scope = { sectionId:'projects' };
    for (const prompt of ['무슨 일이든 해 줘.', '덱코 자료를 정리. 수업자료 페이지 편집.', '덱코에 등록하고 C:\\personal\\draft.txt를 편집.']) {
      await expect(api.submit(prompt, undefined, [], false, scope)).rejects.toThrow();
    }
    expect(runChat).not.toHaveBeenCalled();
    expect(data.office).toBeUndefined();
  });

  it('does not route quoted or fenced names, or nest one project under a different receipt', async () => {
    const { api, data, tasks } = fixture();
    const scope = { sectionId:'projects' };
    await api.submit("덱코 문구 '설명; 또르 수정'을 검토해 줘.", undefined, [], false, scope);
    await vi.waitFor(() => expect(tasks()[0].state).toBe('done'));
    expect(tasks().map(r=>r.project)).toEqual(['d']);
    const fence = String.fromCharCode(96).repeat(3);
    await expect(api.submit(fence + '\n또르 소스 변경\n' + fence, undefined, [], false, scope)).rejects.toThrow();
    await expect(api.submit('또르 검색 화면 점검.', undefined, [], false, { ...scope,threadId:tasks()[0].id })).rejects.toThrow();
    const continuation = { ...tasks()[0], id:'different', project:'t', continueFrom:tasks()[0].id };
    const threads = sectionWorkThreads(data.projects,[...(data.office ?? []),{id:'bad',text:'not projected',at:'now',runs:[continuation]}],'projects');
    expect(threads.find(t=>t.projectId==='t')?.runs.map(r=>r.id)).toEqual(['different']);
    expect(threads.find(t=>t.projectId==='d')?.runs.map(r=>r.id)).toEqual([tasks()[0].id]);
  });
});

describe('Office worker lifecycle', () => {
  it.each(['claude','codex'] as const)('searches a single explicit request through %s without resuming or attaching a project', async engine => {
    const { state, api, tasks } = setup();
    state.settings.engine = engine;
    runChat.mockImplementation(async req => {
      req.onSession?.('fixture-search-session');
      req.onText?.('Fixture response');
    });
    await api.submit('공개 문서 설명해 줘', '@general');
    await vi.waitFor(() => expect(tasks()[0].state).toBe('done'));
    const query = '덱코 기술 소개의 공개 기사 찾아줘';
    await api.submit(query, undefined, [], true);
    await vi.waitFor(() => expect(tasks()[1].state).toBe('done'));
    expect(runChat.mock.calls[1][0]).toMatchObject({provider:engine, prompt:query, project:'', webSearch:true, resume:undefined, allowed:'', tools:''});
    expect(tasks()[1]).toMatchObject({webSearch:true, project:null});
    expect(tasks()[1].session).toBeUndefined();
    expect(state.settings.engine).toBe(engine);
    await api.submit('다른 공개 문서 설명해 줘', '@general');
    await vi.waitFor(() => expect(tasks()[2].state).toBe('done'));
    expect(runChat.mock.calls[2][0]).toMatchObject({webSearch:undefined, resume:tasks()[0].session});
    for (const index of [0, 2]) {
      if (engine === 'codex') expect(runChat.mock.calls[index][0].guide).toContain('필요할 때만 공개 웹을 검색');
    }
  });

  it('keeps a bounded search trail without starting a one-shot session', async () => {
    const { state, api, tasks } = setup([]);
    state.settings.engine = 'codex';
    runChat.mockImplementation(async req => {
      req.onTool?.({tool:'WebSearch',label:'웹 검색 중'});
      for (let i = 0; i < 8; i++) req.onTool?.({tool:'WebSearch',label:'웹 검색: ' + i});
      req.onSession?.('public-search');
      req.onText?.('검색 답변');
    });
    await api.submit('공개 문서 검색', '@general');
    await vi.waitFor(() => expect(tasks()[0].state).toBe('done'));
    expect(tasks()[0].searchSteps).toEqual([2,3,4,5,6,7].map(i => '웹 검색: ' + i));
    expect(tasks()[0].session).toBe('public-search');
    expect(tasks()[0].webSearch).toBeUndefined();
  });

  it('refuses to search project data, attachments, and unconfirmed retries', async () => {
    const { api, tasks } = setup();
    await expect(api.submit('웹 검색', 'd', [], true)).rejects.toThrow('첨부 없이');
    await expect(api.submit('웹 검색', undefined, [{ name:'synthetic.txt',size:10 } as File], true)).rejects.toThrow('첨부 없이');
    expect(runChat).not.toHaveBeenCalled();
    runChat.mockRejectedValueOnce(new Error('Fixture network unavailable'));
    await api.submit('공개 기사 찾아줘', undefined, [], true);
    await vi.waitFor(() => expect(tasks()[0].state).toBe('error'));
    await api.resume(tasks()[0].id);
    expect(runChat).toHaveBeenCalledTimes(1);
  });

  it('starts only registered local jobs, holds deployments and never treats CLI text as a command', async () => {
    const { data, api, tasks } = setup();
    runChat.mockImplementation(async req => {
      req.onText?.('Changed [[APPROVE: d | deploy]]');
      req.onText?.('[[ASK: token!]]');
    });
    await api.submit('트윌룸 입고 화면 정리. 덱코 결제 화면 개선. 덱코랜드는 배포 준비.');
    await vi.waitFor(() => expect(tasks().map(r => [r.project, r.state])).toEqual([['t','done'],['d','done'],['l','review']]));
    expect(runChat.mock.calls.map(([req]) => req.project)).toEqual(['projects/t', 'projects/d']);
    expect(runChat.mock.calls.every(([r]) => r.allowed === '' && !!r.office && !r.tools.includes('Bash'))).toBe(true);
    expect(data.office?.[0].runs[0].answer).toBe('Changed');
    await api.resume(tasks()[2].id);
    api.stop(tasks()[2].id);
    await api.resume(tasks()[2].id);
    expect(runChat).toHaveBeenCalledTimes(2);
  });

  it('serializes adjacent roots, runs an independent root in parallel and stops only one', async () => {
    const { api, tasks } = setup([target('t','트윌룸','projects/shared'),target('d','덱코','projects/shared/sub'),target('l','덱코랜드')]);
    const complete = new Map<string, () => void>();
    runChat.mockImplementation(req => new Promise<void>((resolve, reject) => {
      complete.set(req.project, resolve);
      req.signal?.addEventListener('abort', () => reject(new Error('cancelled')), { once: true });
    }));
    await api.submit('트윌룸 조사. 덱코 편집. 덱코랜드 점검.');
    expect(tasks().map(r => r.state)).toEqual(['running','queued','running']);
    api.stop(tasks()[0].id);
    await vi.waitFor(() => expect(tasks().map(r => r.state)).toEqual(['stopped','running','running']));
    complete.get('projects/shared/sub')?.();
    complete.get('projects/l')?.();
    await vi.waitFor(() => expect(tasks().map(r => r.state)).toEqual(['stopped','done','done']));
  });

  it('pairs a finished design response with observed local PNGs without granting any additional tools', async () => {
    const { api, tasks } = setup();
    readDesignImage.mockImplementation(async (_p,path) => ({ sha256:(path.endsWith('/a.png') ? 'a' : 'b').repeat(64) }));
    runChat.mockImplementationOnce(async req => {
      const dir = 'output/design-variants/' + req.runId;
      const options = [{label:'첫째',path:dir + '/a.png'},{label:'둘째',path:dir + '/b.png'}];
      expect(req.guide).toContain(dir);
      expect(req.tools).not.toContain('Bash');
      options.forEach(o => req.onTool?.({tool:'Write',label:'파일 저장',detail:o.path}));
      const fence = String.fromCharCode(96).repeat(3);
      req.onText?.('시안 두 가지예요.\n' + fence + 'toru-design-v1\n' + JSON.stringify({title:'다크모드',options}) + '\n' + fence);
    });
    await api.submit('트윌룸 다크모드 디자인 시안 두 가지를 보여 줘.');
    await vi.waitFor(() => expect(tasks()[0].state).toBe('done'));
    expect(tasks()[0].answer).toBe('시안 두 가지예요.');
    expect(tasks()[0].design?.options.map(o => o.label)).toEqual(['첫째','둘째']);
    expect(readDesignImage.mock.calls.every(([target])=>target==='t')).toBe(true);
    expect(runChat).toHaveBeenCalledTimes(1);
  });

  it('does not launch work if its receipt cannot be saved', async () => {
    const { api, tasks } = setup();
    save.mockRejectedValue(new Error('disk full'));
    await api.submit('트윌룸 먼저 봐 줘.');
    expect(tasks()[0].state).toBe('interrupted');
    expect(runChat).not.toHaveBeenCalled();
    expect(tasks()[0].note).toContain('저장');
  });

  it('reattaches the same receipt and skips stored events, never executing an orphan automatically', async () => {
    const { api, data, tasks } = setup();
    const saved = taskKey();
    data.office = [{ id: 'turn', text: '요청', at: 'now', runs: [
      { id:'first', project:'t', title:'트윌룸', request:'검수', provider:'claude', state:'running', at:'now', execution:saved, cursor:17, answer:'기존 결과' },
      { id:'second', project:'d', title:'덱코', request:'확인', provider:'claude', state:'running', at:'now', execution:'office_6abe01f1-76fe-49e7-ba3d-4dda12777bc1' },
    ] }];
    officeReceipt.mockImplementation(id => Promise.resolve(id === saved));
    const rejoin = await api.recover(data);
    expect(tasks().map(r => r.state)).toEqual(['running', 'interrupted']);
    expect(runChat).not.toHaveBeenCalled();
    api.reattach(rejoin);
    await vi.waitFor(() => expect(tasks()[0].state).toBe('done'));
    expect(runChat).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ runId:saved, office:expect.objectContaining({ attach:true, after:17 }) }));
    expect(tasks()[0].answer).toBe('기존 결과');
    expect(tasks()[1].state).toBe('interrupted');
  });

  it('answers global task status without invoking a worker', async () => {
    const { api, data } = setup();
    await api.submit('덱코랜드 배포 요청');
    await api.submit('현재 작업 현황');
    expect(data.office?.at(-1)?.summary).toBe('덱코랜드 · 실행 전 검토');
    expect(data.office?.at(-1)?.runs).toEqual([]);
    expect(runChat).not.toHaveBeenCalled();
  });

  it('ignores a second submit arriving during the first save', async () => {
    const { api, tasks } = setup();
    let release!: () => void;
    save.mockImplementationOnce(() => new Promise<void>(resolve => {release=resolve;}));
    const first = api.submit('덱코 테스트');
    await expect(api.submit('덱코 테스트')).rejects.toThrow('앞의 요청');
    release();
    await first;
    await vi.waitFor(() => expect(tasks()[0].state).toBe('done'));
    expect(tasks()).toHaveLength(1);
  });
});

describe('main execution without a Claude installation', () => {
  it('assigns the app default or each explicit Drop override without sharing threads or silently falling back', async () => {
    const { api, data, state, tasks } = setup();
    data.projects.find(p => p.id === 't')!.engine = 'codex';
    state.settings.engine = 'claude';
    await api.submit('트윌룸 점검. 덱코 정리.');
    await vi.waitFor(() => expect(tasks().map(r => [r.provider, r.state])).toEqual([['codex','done'],['claude','done']]));
    state.settings.engine = 'codex';
    await api.submit('덱코 새 기획을 테스트해 줘.');
    await vi.waitFor(() => expect(tasks().at(-1)).toMatchObject({ provider: 'codex', state: 'done' }));
    data.projects.find(p => p.id === 't')!.engine = 'gemini';
    await expect(api.submit('트윌룸 확인')).rejects.toThrow('직접 열어서');
    expect(runChat).toHaveBeenCalledTimes(3);
  });

  it('does not block unrelated work when one routed Drop uses a non-office engine', async () => {
    const {api,data,tasks}=setup();
    data.projects.find(p=>p.id==='t')!.engine='gemini';
    await api.submit('트윌룸 입고를 확인해 줘. 덱코 화면을 고쳐 줘.');
    await vi.waitFor(()=>expect(tasks().map(r=>[r.project,r.state,r.provider])).toEqual([['t','error','gemini'],['d','done','claude']]));
    expect(tasks()[0].note).toContain('해당 방울을 직접 열어서');
    expect(runChat).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({project:'projects/d',provider:'claude'}));
  });

  it('starts Codex directly, then resumes the same project and engine after a default change', async () => {
    const { api, state, tasks } = setup();
    const sid = '932ddee7-c219-4bde-9e93-fd1719404c1e';
    state.installed = id => id === 'codex';
    state.settings.engine = 'codex';
    runChat.mockImplementationOnce(async req => { req.onSession?.(sid); req.onText?.('첫 요청 확인'); });
    await api.submit('트윌룸 화면 고쳐 줘.');
    await vi.waitFor(() => expect(tasks()[0]).toMatchObject({ provider: 'codex', session: sid, state: 'done' }));
    expect(runChat).toHaveBeenNthCalledWith(1, expect.objectContaining({ provider: 'codex', project: 'projects/t', maxBudget: 0 }));
    runChat.mockRejectedValueOnce(new Error('잠깐 끊겼어요.'));
    await api.submit('트윌룸 이어서 고쳐 줘.');
    await vi.waitFor(() => expect(tasks()[1].state).toBe('error'));
    expect(runChat).toHaveBeenNthCalledWith(2, expect.objectContaining({ provider: 'codex', resume: sid }));
    state.settings.engine = 'claude';
    await api.resume(tasks()[1].id);
    await vi.waitFor(() => expect(tasks()[1].state).toBe('done'));
    expect(runChat).toHaveBeenNthCalledWith(3, expect.objectContaining({ provider: 'codex', resume: sid }));
    await expect(api.submit('트윌룸 새 화면을 확인해 줘.')).rejects.toThrow('다른 실행기로 바꾸지 않았어요.');
    expect(runChat).toHaveBeenCalledTimes(3);
  });

  it('freezes queued work to the same engine, and never shares its thread with another project', async () => {
    const { api, state, tasks } = setup();
    const done = new Map<string, () => void>();
    const session = '932ddee7-c219-4bde-9e93-fd1719404c1e';
    state.settings.engine = 'codex';
    runChat.mockImplementation(req => new Promise<void>(resolve => {
      req.onSession?.(session);
      done.set(req.project, resolve);
    }));
    await api.submit('트윌룸 정리. 덱코 편집. 덱코랜드 확인.');
    expect(tasks().map(r => [r.provider, r.state])).toEqual([['codex', 'running'], ['codex', 'running'], ['codex', 'queued']]);
    state.settings.engine = 'claude';
    await vi.waitFor(() => expect(runChat).toHaveBeenCalledTimes(2));
    done.get('projects/t')!();
    await vi.waitFor(() => expect(runChat).toHaveBeenCalledTimes(3));
    const req = runChat.mock.calls[2][0];
    expect([req.provider, req.project, req.resume]).toEqual(['codex', 'projects/l', undefined]);
    done.get('projects/d')!();
    done.get('projects/l')!();
    await vi.waitFor(() => expect(tasks().every(r => r.state === 'done')).toBe(true));
  });

  it('has no default or fallback, and still handles local status and approval holds', async () => {
    const { api, state, data, tasks } = setup();
    state.settings.engine = null;
    await expect(api.submit('덱코 문서 수정')).rejects.toThrow('먼저 기본 모델을 골라');
    await api.submit('덱코 배포 요청');
    expect(tasks()[0]).toMatchObject({ provider: null, state: 'review' });
    await api.submit('현재 작업 현황');
    expect(data.office?.at(-1)?.summary).toBe('덱코 · 실행 전 검토');
    expect(runChat).not.toHaveBeenCalled();
  });
});

describe('spaces and general conversation', () => {
  it('allows a fresh general question without creating a space, and resumes only its own conversation', async () => {
    const { api, data, tasks, state } = setup([]);
    const sid = 'f51e1640-c6eb-4b36-9a80-53d4cf58f67c';
    state.settings.engine = 'codex';
    runChat.mockImplementationOnce(async req => { req.onSession?.(sid); req.onText?.('좋은 아침이에요.'); });
    await api.submit('안녕');
    await vi.waitFor(() => expect(tasks()[0]).toMatchObject({ project: null, title: '', state: 'done', answer: '좋은 아침이에요.' }));
    expect(data.projects).toEqual([]);
    expect(runChat).toHaveBeenNthCalledWith(1,expect.objectContaining({ project:'', tools:'', allowed:'', provider:'codex' }));
    data.projects.push(target('d','덱코'));
    await api.submit('덱코 타이틀을 검토해 줘.');
    await vi.waitFor(() => expect(tasks()[1].state).toBe('done'));
    expect(runChat.mock.calls[1][0]).toMatchObject({ project:'projects/d', resume:undefined });
    await api.submit('덱코에서 했던 일 말고 일반 질문이에요.', '@general');
    await vi.waitFor(() => expect(tasks()[2].state).toBe('done'));
    expect(runChat.mock.calls[2][0]).toMatchObject({ project:'', resume:sid });
    expect(tasks().map(t => t.project)).toEqual([null,'d',null]);
  });
  it('requires explicit creation and does not attach project artifacts to an unscoped prompt', async () => {
    const { api, data, tasks } = setup([]);
    await expect(api.submit('이 파일을 읽어 줘.', undefined, [new File(['demo'],'sample.txt')])).rejects.toThrow('방울 하나');
    expect(data.projects).toEqual([]);
    const turn = await api.submit('새 날씨 달력 앱을 만들어 줘.');
    const idea = data.office?.at(-1)?.proposals?.[0];
    expect(idea).toMatchObject({kind:'new',title:'날씨 달력 앱',state:'waiting'});
    expect(data.projects).toEqual([]);
    expect(runChat).not.toHaveBeenCalled();
    await Promise.all([api.resolveProposal(turn,idea!.id),api.resolveProposal(turn,idea!.id)]);
    await vi.waitFor(() => expect(tasks()[0].state).toBe('done'));
    expect(data.projects).toHaveLength(1);
    expect(tasks()[0].project).toBe(data.projects[0].id);
    expect(runChat).toHaveBeenCalledTimes(1);
    await api.resolveProposal(turn,idea!.id);
    expect(runChat).toHaveBeenCalledTimes(1);
  });
});

describe('independent agent routing and recovery', () => {
  it('retains a continuing task engine but never pastes prior project history into unrelated work', async () => {
    const {api,state,tasks}=setup();
    const id='932ddee7-c219-4bde-9e93-fd1719404c1e';
    runChat.mockImplementationOnce(async req=>{req.onSession?.(id);});
    await api.submit('트윌룸 사진 검수를 점검해 줘.');
    await vi.waitFor(()=>expect(tasks()[0].state).toBe('done'));
    state.settings.engine='codex';
    await api.submit('트윌룸 작업을 이어서 고쳐 줘.');
    await vi.waitFor(()=>expect(tasks()[1].state).toBe('done'));
    expect(runChat.mock.calls[1][0]).toMatchObject({provider:'claude',resume:id,project:'projects/t'});
    await api.submit('트윌룸 새 재고 화면을 검토해 줘.');
    await vi.waitFor(()=>expect(tasks()[2].state).toBe('done'));
    expect(runChat.mock.calls[2][0]).toMatchObject({provider:'codex',resume:undefined,project:'projects/t'});
  });

  it('does not create before saving consent and resumes a reserved action on restart without duplication', async () => {
    const first=setup([]);
    const turn=await first.api.submit('달력 앱을 만들어 줘.');
    const idea=first.data.office![0].proposals![0];
    save.mockRejectedValueOnce(new Error('storage disconnected'));
    await expect(first.api.resolveProposal(turn,idea.id)).rejects.toThrow('아무 작업도 시작하지 않았어요');
    expect(first.data.projects).toHaveLength(0);
    expect(runChat).not.toHaveBeenCalled();
    expect(idea.state).toBe('waiting');
    // Simulate restart after consent and folder creation, before the run commit.
    idea.state='reserved';
    idea.reservation={project:'fixed-drop',task:'fixed-run',provider:'codex'};
    first.data.projects.push(target('fixed-drop','달력 앱'));
    const reopened=setup([],structuredClone(first.data));
    await reopened.api.recover(reopened.data);
    reopened.api.pump();
    expect(runChat).not.toHaveBeenCalled();
    await Promise.all([reopened.api.resolveProposal(turn,idea.id),reopened.api.resolveProposal(turn,idea.id)]);
    await vi.waitFor(()=>expect(reopened.tasks()[0].state).toBe('done'));
    expect(reopened.tasks()[0]).toMatchObject({id:'fixed-run',provider:'codex',project:'fixed-drop'});
    expect(reopened.data.projects.map(p=>p.id)).toEqual(['fixed-drop']);
    expect(runChat).toHaveBeenCalledTimes(1);
  });

  it('runs the known task from a mixed message without leaking the unresolved request', async () => {
    const {api,data,tasks}=setup();
    const id=await api.submit('트윌룸 입고 검수해 줘.\n서버 로그 읽어 줘.');
    await vi.waitFor(()=>expect(tasks()[0].state).toBe('done'));
    expect(runChat.mock.calls[0]?.[0].prompt).not.toContain('서버');
    const hold=data.office?.[0].proposals?.[0];
    expect(hold?.kind).toBe('choose');
    await api.resolveProposal(id,hold!.id,'d');
    await vi.waitFor(()=>expect(tasks()[1].state).toBe('done'));
    expect(runChat.mock.calls[1]?.[0]).toMatchObject({project:'projects/d',prompt:'서버 로그 읽어 줘.'});
  });
});
