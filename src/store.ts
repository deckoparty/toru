import { createAutomationRunner, UNATTENDED, type Outcome } from './lib/automationRunner';
import { GENERAL_SCOPE } from './lib/officeRuns';
import { addMeasurement, measuredRequest, mergeLimit, readSavedLimits, readUsageReceipts, readUsageSeries, type RunUsage, type UsageSnapshot } from './lib/usage';
import { designGuide, designRecord, finishDesign, readDesignComparison, type DesignTarget } from './lib/designComparison';
import type { Provider } from './lib/providers';
import { create } from 'zustand';
import type { Activity, AskField, Automation, OfficeData, Phase, Project, RateLimit, SavedChat, Section, Skill, StaffState } from './types';
import { disposeBrowser, prepareAgent, projectBrowser, releaseAgent } from './lib/browser';
import { agentStatus, inTauri, ensureProjectDir, loadData, readDesignImage, runChat, saveData, type AgentStatus } from './lib/bridge';
import { ALLOWED, TOOLS, buildGuide, kickoffPrompt, roleForPhase, roleFromDescription, rolesOf, type RunOptions } from './lib/profiles';
import { limitsFor, loadSettings, saveSettings, type Settings } from './lib/settings';
import { allowsDirect, conversationEngine, ENGINES, type EngineId } from './lib/providers';
import { createOffice } from './lib/officeController';
import { canReadOffice } from './lib/officeRuns';
import type { SectionWorkScope } from './lib/sectionSessions';
import { newSpaceIdentity, readSpaceIdentity, spaceIdentityFor, spaceIdentityKey } from './lib/spaceIdentity';
import { listNotices, loadNoticeMarks, saveNoticeMarks, type NoticeMark, type NoticeMarks } from './lib/notices';
import { readAutomations, readSkills } from './lib/catalog';
import { demoData } from './lib/demoData';

export const uid = (p: string) => `${p}_${crypto.randomUUID()}`;
const now = () => new Date().toISOString();
const slug = (s: string) => s.trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'project';
/** 현재 대화를 목록에 넣을 형태로. 제목은 첫 요청에서 따온다. */
export const chatOf = (p: Project): SavedChat => ({
  id: uid('chat'),
  title: (p.messages.find((m) => m.role === 'user')?.text ?? '대화').replace(/\s+/g, ' ').slice(0, 60),
  messages: p.messages, sessionId: p.sessionId, agent: p.agent, suggestions: p.suggestions, updatedAt: now(),
});
const idle = (): StaffState => ({ status: 'idle', task: '', last: '', actions: 0 });
const emptyStaff = (): Record<string, StaffState> => Object.fromEntries(rolesOf().map((r) => [r.id, idle()]));
const PHASE_IDS: Phase[] = ['plan', 'design', 'build', 'test', 'maintain'];
const PHASE_NAME: Record<Phase, string> = { plan: '기획', design: '설계', build: '개발', test: '테스트', maintain: '유지보수' };

/** 응답에서 [[PHASE:x]] · [[NEXT: a | b]] · [[ASK: 아이디 | 비밀번호!]] 표식을 떼어 낸다. 라벨 끝의 ! 는 가려서 받는 칸. */
export function parseMarkers(text: string): { text: string; phase?: Phase; next?: string[]; ask?: AskField[]; login?: true } {
  let phase: Phase | undefined;
  let next: string[] | undefined;
  let ask: AskField[] | undefined;
  const login = /\[\[LOGIN\]\]\s*$/.test(text);
  const out = text.replace(/\[\[LOGIN\]\]\s*$/, '')
    .replace(/\[\[PHASE:\s*(\w+)\s*\]\]/g, (_, p: string) => ((phase = PHASE_IDS.find((x) => x === p.toLowerCase()) ?? phase), ''))
    .replace(/\[\[NEXT:\s*([^\]]*)\]\]/g, (_, n: string) => ((next = n.split('|').map((x) => x.trim()).filter(Boolean).slice(0, 3)), ''))
    .replace(/\[\[ASK:\s*([^\]]*)\]\]/g, (_, a: string) => {
      ask = a.split('|').map((x) => x.trim()).filter(Boolean).slice(0, 5).map((x) => ({ label: x.replace(/!+$/, '').trim(), secret: x.endsWith('!') }));
      return '';
    })
    .trim();
  if (login) return { text: out || '앱 브라우저에서 직접 로그인해 주세요.', phase, login: true };
  return { text: out, phase, next, ask: ask?.length ? ask : undefined };
}

export interface NewSession {
  sectionId: string;
  /** 비우면 프롬프트에서 만든다 */
  title: string;
  prompt: string;
  /** 기존 폴더. undefined는 프롬프트에서 찾고, 빈 문자열은 연결하지 않는다. */
  folder?: string;
  /** 새 섹션을 만들 경우, 세션 생성과 함께 저장한다. */
  newSectionName?: string;
  /** 그 폴더에서 하던 Claude 대화를 이어 간다 */
  continuePrev?: boolean;
  /** Keep the main conversation in view when creating a scratch project. */
  background?: boolean;
  /** Fixed only after a durable user-approved proposal. */
  managedId?: string;
}

const QUOTED_PATH = /["'“]([A-Za-z]:[\\/][^"'”\r\n]+)["'”]/; // 공백이 든 경로는 따옴표로 감싼다
const BARE_PATH = /(?<![\p{L}\p{N}_:\/\\])[A-Za-z]:[\\/](?![\\/])[^\s"'<>|?*]*/u;
const ABSOLUTE_FOLDER = /^(?:[A-Za-z]:[\\/]|\/|\\\\[^\\/]+[\\/][^\\/]+)/;
/** 프롬프트 안에 적힌 폴더 경로 (예: C:\work\myapp, "C:\my work\app") 를 찾는다. */
export function findPath(text: string): string | undefined {
  const q = text.match(QUOTED_PATH);
  if (q) return q[1].trim();
  const m = text.match(BARE_PATH);
  return m ? m[0].replace(/[.,;:)\]]+$/, '') : undefined;
}
/** 빈 요청이나 폴더 경로만 제출한 경우 모델을 실행하지 않는다. */
export function needsSessionRun(prompt: string, folder?: string): boolean {
  const text = prompt.trim();
  return !!text && !(folder && [folder, '"' + folder + '"', "'" + folder + "'", '“' + folder + '”'].includes(text));
}
/** 세션 제목: 프롬프트 첫 줄(경로 제외) → 폴더 이름 → 기본값 */
export function titleFrom(prompt: string, folder?: string): string {
  const line = prompt.replace(QUOTED_PATH, '').replace(BARE_PATH, '').split('\n').map((l) => l.trim()).find(Boolean) ?? '';
  const t = line.replace(/\s+/g, ' ').slice(0, 60).trim();
  return t || folder?.split(/[\\/]/).filter(Boolean).pop() || '새 방울';
}

type NewDrop = { title: string; folder?: string; sectionId?: string };

const DEFAULT_SECTIONS = ['프로젝트', '스터디', '과제'];
const emptyData = (): OfficeData => ({
  version: 3,
  sections: DEFAULT_SECTIONS.map((name) => ({ id: uid('sec'), name })),
  projects: [],
  today: [],
  usage: { inputTokens: 0, outputTokens: 0, cacheTokens: 0, costUsd: 0, runs: 0 },
});

/** 저장된 데이터를 현재 형식으로 올린다. v2(종류별 프로젝트) 는 섹션 하나로 모은다. */
/** 미리보기가 예시 데이터로 바꾸는 텅 빈 상태. 한 번이라도 뭔가 남긴 상태는 건드리지 않는다 */
const isEmpty = (d: OfficeData) => !d.projects.length && !d.office?.length && !d.automations?.length && !d.skills?.length;
export function migrate(raw: unknown): OfficeData | null {
  const d = raw as { version?: number; projects?: any[]; sections?: Section[]; today?: string[]; usage?: OfficeData['usage']; office?: unknown; usageByEngine?: unknown; usageReceipts?: unknown; limits?: unknown; automations?: unknown; skills?: unknown } | null;
  if (!d || (d.version !== 2 && d.version !== 3)) return null;
  // 깨진 문서를 첫 실행 데이터로 바꾸지 않는다. v2의 선택 필드는 그대로 허용한다.
  if (!Array.isArray(d.projects) || d.projects.some(p => !p || typeof p.id !== 'string')) return null;
  if (d.sections !== undefined && (!Array.isArray(d.sections) || d.sections.some(s => !s || typeof s.id !== 'string' || typeof s.name !== 'string'))) return null;
  if (d.today !== undefined && (!Array.isArray(d.today) || d.today.some(id => typeof id !== 'string'))) return null;
  if (d.office !== undefined && !canReadOffice(d.office)) return null;
  const base = emptyData();
  const sections = d.version === 3 && d.sections?.length ? d.sections : [{ id: uid('sec'), name: '기본' }];
  const used = new Set(d.projects.flatMap(p => {
    const existing = readSpaceIdentity(p.identity);
    return existing ? [spaceIdentityKey(existing)] : [];
  }));
  const projects: Project[] = d.projects.map((p) => {
    const identity = typeof p.name === 'string' ? readSpaceIdentity(p.identity) ?? newSpaceIdentity(p.id, p.name, used) : undefined;
    if (identity) used.add(spaceIdentityKey(identity));
    return {
      ...p, identity,
      sectionId: ((d.version === 3 && p.sectionId === '') || sections.some(x => x.id === p.sectionId)) ? p.sectionId : sections[0].id,
      phase: p.phase ?? 'plan',
      imported: p.imported ?? false,
      suggestions: p.suggestions ?? [],
      staff: { ...emptyStaff(), ...Object.fromEntries(Object.entries(p.staff ?? {}).map(([k, v]) => [k, { ...(v as StaffState), status: 'idle' as const }])) },
    };
  });
  return { ...base, version: 3, sections, projects, today: (d.today ?? []).filter((id) => projects.some((p) => p.id === id)), usage: d.usage ?? base.usage, ...(d.usageByEngine === undefined ? {} : { usageByEngine: readUsageSeries(d.usageByEngine) }), ...(d.usageReceipts === undefined ? {} : { usageReceipts: readUsageReceipts(d.usageReceipts) }), ...(d.limits === undefined ? {} : { limits: readSavedLimits(d.limits) }), ...(d.office === undefined ? {} : { office: d.office }), ...(d.automations === undefined ? {} : { automations: readAutomations(d.automations) }), ...(d.skills === undefined ? {} : { skills: readSkills(d.skills) }) };
}

/** Validate the parts that are rendered and edited after boot, after applying compatibility defaults. */
function canOpen(data: OfficeData): boolean {
  const text = (value: unknown) => typeof value === 'string';
  const messages = (list: Project['messages']) => Array.isArray(list)
    && list.every(m => m && text(m.id) && text(m.text) && (m.role === 'user' || m.role === 'assistant')
      && (m.files == null || (Array.isArray(m.files) && m.files.every(f => f && text(f.name) && text(f.path)))));
  const suggestions = (list: string[]) => Array.isArray(list) && list.every(text);
  const usage: (keyof OfficeData['usage'])[] = ['inputTokens', 'outputTokens', 'cacheTokens', 'costUsd', 'runs'];
  return usage.every(k => Number.isFinite(data.usage[k]))
    && data.projects.every(p => text(p.name) && text(p.dir) && p.dir.length > 0
      && messages(p.messages) && suggestions(p.suggestions)
      && Array.isArray(p.activity) && p.activity.every(a => a && text(a.label))
      && (p.ask == null || (Array.isArray(p.ask) && p.ask.every(f => f && text(f.label))))
      && (p.history == null || (Array.isArray(p.history)
        && p.history.every(c => c && text(c.id) && text(c.title) && messages(c.messages) && suggestions(c.suggestions)))));
}

interface Store {
  ready: boolean;
  /** 기존 저장 내용을 읽지 못했다. 데이터를 그대로 두고 다시 열 수 있다. */
  loadError: boolean;
  data: OfficeData;
  /** 모델별 설치 상태 (아직 확인 전이면 키가 없다) */
  agents: Partial<Record<EngineId, AgentStatus>>;
  refreshAgents: () => Promise<void>;
  rateLimits: Record<string, RateLimit>;
  /** 브라우저를 미리보기로 불러올 때마다 올라간다 */
  browserFocus: number;
  browserLogins: Record<string, string>;
  focusBrowser: () => void;
  cancelBrowserLogin: (id: string) => void;
  running: string[];
  /** In-process Drop conversation workers; excludes durable Office workers. */
  directRunning: string[];
  settings: Settings;
  setSettings: (s: Partial<Settings>) => void;
  init: () => Promise<void>;
  /** Home is the main conversation; a Drop chat or a section workspace opens over it. */
  view: 'home' | 'work' | 'office-section';
  officeSection: { id: string; projectId?: string } | null;
  openOfficeSection: (id: string, projectId?: string) => void;
  activeId: string | null;
  goHome: () => void;
  submitOffice: (text: string, selection?: string | null, files?: File[], webSearch?: boolean, section?: SectionWorkScope) => Promise<string>;
  resumeOffice: (id: string) => Promise<void>;
  stopOffice: (id: string) => void;
  resolveProposal: (turn: string, proposal: string, project?: string) => Promise<void>;
  dismissProposal: (turn: string, proposal: string) => Promise<void>;
  saveError: boolean;
  retrySave: () => Promise<void>;
  saveDesignChoice: (ref: DesignTarget, path: string, sha256: string) => Promise<void>;
  startWork: (ids: string[]) => void;
  openSession: (id: string) => void;
  addSection: (name: string) => string;
  renameSection: (id: string, name: string) => void;
  deleteSection: (id: string) => void;
  moveSession: (id: string, sectionId: string) => void;
  renameSession: (id: string, name: string) => void;
  setDropEngine: (id: string, engine?: Provider) => Promise<void>;
  createDrop: (n: NewDrop) => Promise<Project>;
  createSession: (n: NewSession) => Promise<Project>;
  deleteSession: (id: string) => void;
  send: (projectId: string, text: string, opts?: { prompt?: string; resume?: string; files?: { name: string; path: string }[] }) => Promise<void>;
  /** 새 대화를 연다 (지금 대화는 목록에 남는다) */
  newChat: (projectId: string) => void;
  /** 지난 대화를 현재 대화로 연다 */
  openChat: (projectId: string, chatId: string) => void;
  deleteChat: (projectId: string, chatId: string) => void;
  /** Claude 가 요청한 정보를 보낸다. 가려서 받은 값은 대화 기록에 남기지 않는다. */
  answerAsk: (projectId: string, values: string[]) => Promise<void>;
  dismissAsk: (projectId: string) => void;
  /** 알림 읽음·지움 표시. 저장 파일이 아니라 이 기기의 로컬 저장소에 남는다 */
  noticeMarks: NoticeMarks;
  markNotice: (id: string, mark: NoticeMark | null) => void;
  markAllNoticesRead: () => void;
  clearReadNotices: () => void;
  addAutomation: (input: Omit<Automation, 'id' | 'createdAt'>) => void;
  setAutomationEnabled: (id: string, enabled: boolean) => void;
  removeAutomation: (id: string) => void;
  /** 시각이 된 자동화를 실행한다. 데스크톱 앱이 켜져 있는 동안 주기적으로 부른다. */
  tickAutomations: () => void;
  setSkillEnabled: (id: string, enabled: boolean) => void;
  stop: (projectId: string) => void;
}

const controllers = new Map<string, AbortController>();
let saveTimer: ReturnType<typeof setTimeout> | undefined;

export const useStore = create<Store>((set, get) => {
  let saving = Promise.resolve();
  const pendingDropEngine = new Map<string, symbol>();
  const pendingChoices = new Set<string>();
  const persist = () => {
    clearTimeout(saveTimer);
    const write = saving.then(() => saveData(get().data));
    saving = write.then(() => { if (get().saveError) set({ saveError: false }); }, () => set({ saveError: true }));
    return write;
  };
  const commit = (fn: (d: OfficeData) => void) => {
    const next = structuredClone(get().data);
    fn(next);
    set({ data: next });
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { void persist().catch(() => {}); }, 250);
  };
  const retireSession = (id: string) => {
    get().cancelBrowserLogin(id);
    get().stop(id);
    const scope = projectBrowser(id);
    // Retry only the handles whose native close failed.
    void disposeBrowser(scope).catch(() => disposeBrowser(scope))
      .catch(() => console.warn('세션 브라우저를 닫지 못했습니다.'));
  };
  const patch = (id: string, fn: (p: Project) => void) =>
    commit((d) => {
      const p = d.projects.find((x) => x.id === id);
      if (p) { fn(p); p.updatedAt = now(); }
    });
  const act = (id: string, a: Omit<Activity, 'id' | 'at'>) =>
    patch(id, (p) => { p.activity.push({ ...a, id: uid('act'), at: now() }); if (p.activity.length > 300) p.activity.splice(0, p.activity.length - 300); });
  const staffOf = (p: Project, who: string) => (p.staff[who] ??= idle());

  const countUsage = (provider: Provider, runId: string, requestAt: string, usage: RunUsage) => {
    const sample: UsageSnapshot = { runId, requestAt, usage };
    const snapshot = get().data;
    const seen = snapshot.usageReceipts ?? [];
    const next = measuredRequest(seen, runId);
    if (next === seen || snapshot.usageByEngine?.[provider]?.runId === runId) return;
    commit(d => {
      d.usageReceipts = next;
      d.usageByEngine = addMeasurement(d.usageByEngine ?? {}, provider, sample);
      // Retain legacy totals for older on-disk readers. The new UI reports the measured inclusive sample.
      const cached = (usage.cacheReadTokens ?? 0) + (usage.cacheWriteTokens ?? 0);
      d.usage.inputTokens += Math.max(0, (usage.inputTokens ?? 0) - cached);
      d.usage.outputTokens += usage.outputTokens ?? 0; d.usage.cacheTokens += cached;
      d.usage.costUsd += usage.costUsd ?? 0; d.usage.runs += 1;
    });
  };
  // Keep the last reported window with the record, so a restart does not blank the usage bar.
  const setLimit = (l: RateLimit) => {
    set({ rateLimits: { ...get().rateLimits, [l.kind]: l } });
    commit(d => { d.limits = mergeLimit(d.limits, l); });
  };

  const office = createOffice({
    get: () => ({ ...get(), installed: id => !!get().agents[id]?.office_installed }),
    commit, persist, issue: uid, log: act,
    parse: raw => parseMarkers(raw).text,
    create: (title, managedId) => get().createSession({
      sectionId: get().data.sections[0]?.id ?? '', newSectionName: get().data.sections.length ? undefined : '방울',
      title, prompt: '', folder: '', background: true, managedId,
    }),
    running: (add, id) => set(s => ({ running: add ? [...new Set([...s.running, id])] : s.running.filter(p => p !== id) })),
    usage: countUsage, rateLimit: setLimit,
  });

  const runAutomation = async (automation: Automation): Promise<Outcome> => {
    const { project: id, prompt } = automation;
    if (id === null) {
      const turn = await get().submitOffice(prompt, GENERAL_SCOPE);
      const runs = () => get().data.office?.find(t => t.id === turn)?.runs ?? [];
      const pending = () => runs().some(r => r.state === 'queued' || r.state === 'running');
      if (pending()) await new Promise<void>(resolve => {
        const stop = useStore.subscribe(() => { if (!pending()) { stop(); resolve(); } });
      });
      const failed = runs().find(r => r.state !== 'done');
      return failed ? { state: 'error', note: failed.note } : { state: 'done' };
    }
    if (!get().data.projects.some(p => p.id === id)) throw new Error('대상 방울이 지워졌어요.');
    await get().send(id, prompt, { prompt: `${prompt}\n\n${UNATTENDED}` });
    const project = get().data.projects.find(p => p.id === id);
    const last = project?.activity.findLast(a => a.kind === 'done' || a.kind === 'error');
    return last?.kind === 'done' ? { state: 'done' } : { state: 'error', note: last?.detail?.slice(0, 200) };
  };
  const tickAutomations = createAutomationRunner({
    list: () => get().data.automations ?? [],
    now: () => new Date(),
    update: (id, patch) => commit(d => { const a = d.automations?.find(x => x.id === id); if (a) Object.assign(a, patch); }),
    persist: () => persist(),
    // 같은 방울(폴더)에는 두 작업을 동시에 보내지 않는다.
    busy: ({ project }) => project !== null && (get().running.includes(project)
      || !!get().data.office?.some(t => t.runs.some(r => r.project === project && r.state === 'running'))),
    run: runAutomation,
  });

  const openWork = (activeId: string) => set({ view: 'work', activeId });
  let opening: Promise<void> | undefined;

  const discoverEngines = async () => Object.fromEntries(await Promise.all(
    ENGINES.map(async ({ id }) => [id, await agentStatus(id).catch(() => ({ installed: false, version: '' }))] as const),
  ));

  async function loadOffice() {
    let data: OfficeData | null;
    try {
      const saved = await loadData();
      // 브라우저 미리보기: 저장 내용이 없거나 텅 비어 있으면 예시 데이터로 시작한다. 데스크톱 앱은 비어 있어도 그대로 둔다.
      data = saved === null ? (inTauri ? null : demoData()) : migrate(saved);
      if (saved !== null && (!data || !canOpen(data))) throw new Error();
      if (!inTauri && data && isEmpty(data)) data = demoData();
    } catch {
      set({ ready: false, loadError: true });
      return; // 읽지 못한 원본에는 절대로 기본값을 쓰지 않는다.
    }
    const detected = await discoverEngines();
    const rejoin = data ? await office.recover(data) : [];
    set({
      data: data ?? get().data, ready: true, loadError: false,
      agents: detected,
      rateLimits: Object.fromEntries((data?.limits ?? []).map(limit => [limit.kind, limit])),
    });
    if (!data || data.office) commit(() => {}); // Never rewrite unreadable data.
    office.reattach(rejoin);
  }

  return {
    ready: false,
    loadError: false,
    saveError: false,
    retrySave: () => persist().catch(() => {}),
    async saveDesignChoice(ref, path, sha256) {
      const key = JSON.stringify([ref.source,ref.project,ref.id]);
      if (pendingChoices.has(key)) throw new Error('앞의 선택을 저장하고 있어요.');
      const initial = designRecord(get().data, ref);
      if (!initial?.design.options.some(o => o.path === path && o.sha256 === sha256)) throw new Error('이 시안을 다시 열어 주세요.');
      if (initial.design.choice?.path === path && initial.design.choice?.sha256 === sha256) return;
      const selection = { path, sha256, at: now() };
      const apply = (d: OfficeData, allowHistory: boolean) => {
        const subject = designRecord(d,ref)?.subject ?? (allowHistory && ref.source === 'drop'
          ? d.projects.find(p => p.id === ref.project)?.history?.flatMap(c => c.messages)
            .find(m => m.id === ref.id && m.role === 'assistant') : undefined);
        const design = readDesignComparison(subject?.design);
        if (!subject || !design?.options.some(o => o.path === path && o.sha256 === sha256)) return false;
        subject.design = { ...design, choice: selection };
        return true;
      };
      pendingChoices.add(key);
      // Serialize with normal saves. Publish the record to React only after
      // durable storage confirms it, so the card cannot show a false choice.
      const write = saving.then(async () => {
        const snapshot = structuredClone(get().data);
        if (!apply(snapshot,false)) throw new Error('시안의 대화가 바뀌었어요.');
        await saveData(snapshot);
        const latest = structuredClone(get().data);
        if (apply(latest,true)) set({data:latest});
      });
      saving = write.then(() => {}, () => {});
      try { await write; }
      finally { pendingChoices.delete(key); }
    },
    data: emptyData(),
    view: 'home',
    activeId: null,
    agents: {},
    refreshAgents: async () => set({ agents: await discoverEngines() }),
    browserFocus: 0,
    browserLogins: {},
    cancelBrowserLogin(id) {
      if (!get().browserLogins[id]) return;
      releaseAgent(projectBrowser(id));
      const { [id]: _, ...browserLogins } = get().browserLogins;
      set({ browserLogins });
    },
    focusBrowser: () => set({ browserFocus: get().browserFocus + 1 }),
    rateLimits: {},
    running: [],
    directRunning: [],
    settings: loadSettings(),
    noticeMarks: loadNoticeMarks(),
    setSettings(p) {
      const next = { ...get().settings, ...p };
      saveSettings(next);
      set({ settings: next });
    },

    init() {
      if (get().ready) return Promise.resolve();
      return opening ??= loadOffice().finally(() => { opening = undefined; });
    },

    officeSection: null,
    openOfficeSection(id, projectId) {
      const data = get().data;
      if (!data.sections.some(s => s.id === id)) return;
      set({ view: 'office-section', officeSection: { id, projectId: data.projects.some(p => p.id === projectId && p.sectionId === id) ? projectId : undefined } });
    },
    goHome: () => set({ view: 'home' }),
    submitOffice: office.submit,
    resumeOffice: office.resume,
    stopOffice: office.stop,
    resolveProposal: office.resolveProposal,
    dismissProposal: office.dismissProposal,
    startWork(ids) {
      const targets = [...new Set(ids)].filter(id => get().data.projects.some(p => p.id === id));
      if (!targets.length) return;
      commit((d) => void (d.today = targets));
      openWork(targets[0]);
    },
    openSession: (id) => {
      if (!get().data.projects.some(p => p.id === id)) return;
      if (!get().data.today.includes(id)) commit(d => { d.today.push(id); });
      openWork(id);
    },
    addSection(name) {
      const id = uid('sec');
      commit((d) => void d.sections.push({ id, name: name.trim() || '새 섹션' }));
      return id;
    },
    renameSection: (id, name) => commit((d) => { const x = d.sections.find((sec) => sec.id === id); if (x && name.trim()) x.name = name.trim(); }),
    deleteSection(id) {
      const gone = get().data.projects.filter((p) => p.sectionId === id).map((p) => p.id);
      gone.forEach(retireSession);
      commit((d) => {
        d.sections = d.sections.filter((x) => x.id !== id);
        d.projects = d.projects.filter((p) => p.sectionId !== id); // 폴더의 파일은 지우지 않는다
        d.today = d.today.filter((t) => !gone.includes(t));
      });
    },
    moveSession: (id, sectionId) => patch(id, (p) => void (p.sectionId = sectionId)),
    renameSession: (id, name) => { if (name.trim()) patch(id, (p) => void (p.name = name.trim())); },
    async setDropEngine(id, engine) {
      const target = get().data.projects.find(p => p.id === id);
      if (!target || engine !== undefined && !allowsDirect(engine)) throw new Error('이 방울의 모델을 바꿀 수 없어요.');
      if (target.engine === engine) return;
      const before = target.engine;
      const change = Symbol();
      const apply = (value?: Provider) => commit(d => {
        const p = d.projects.find(p => p.id === id);
        if (p) { if (value) p.engine = value; else delete p.engine; }
      });
      pendingDropEngine.set(id, change);
      apply(engine);
      try {
        await persist();
      } catch (error) {
        if (pendingDropEngine.get(id) === change && get().data.projects.some(p => p.id === id)) apply(before);
        throw error;
      } finally {
        if (pendingDropEngine.get(id) === change) pendingDropEngine.delete(id);
      }
    },

    async createDrop({ title, folder, sectionId }) {
      if (!title.trim()) throw new Error('방울 이름을 적어 주세요.');
      // This form creates a workspace only. In particular, text is never
      // treated as a command, a continuation, or an implicit folder grant.
      return get().createSession({ title, folder: folder ?? '', sectionId: sectionId || '', prompt: '' });
    },

    async createSession(n) {
      if (n.managedId && (!n.background || n.folder !== '' || n.prompt || !/^proj_[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(n.managedId)))
        throw new Error('저장된 새 방울 요청을 확인해 주세요.');
      const id = n.managedId ?? uid('proj');
      const existing = n.managedId && get().data.projects.find(p=>p.id===id);
      if (existing) {
        if (existing.imported || !existing.dir.startsWith('projects/')) throw new Error('이전에 연결한 다른 폴더는 사용하지 않았어요.');
        return existing;
      }
      const linked = (n.folder ?? findPath(n.prompt)) || undefined;
      const sectionName = n.newSectionName?.trim();
      const sectionId = sectionName ? uid('sec') : n.sectionId;
      const checkSection = () => {
        if (sectionId && !sectionName && !get().data.sections.some(s => s.id === sectionId)) {
          throw new Error('선택한 섹션이 없어요. 다른 섹션을 골라 주세요.');
        }
      };
      checkSection();
      const name = n.title.trim() || titleFrom(n.prompt, linked);
      const goal = needsSessionRun(n.prompt, linked) ? n.prompt.trim() : '';
      if (goal && !n.background && !get().settings.engine) throw new Error('먼저 기본 모델을 골라 주세요.');
      const dir = linked ?? `projects/${slug(name)}-${id.slice(-6)}`;
      try {
        if (linked && !ABSOLUTE_FOLDER.test(linked)) throw new Error();
        await ensureProjectDir(dir);
      } catch {
        throw new Error(linked
          ? '선택한 폴더를 열 수 없어요. 경로와 접근 권한을 확인하거나 다른 폴더를 골라 주세요.'
          : '새 작업 폴더를 만들 수 없어요. 저장 공간과 접근 권한을 확인해 주세요.');
      }
      const already = n.managedId && get().data.projects.find(p=>p.id===id);
      if (already) return already;
      checkSection(); // 기다리는 동안 지워진 섹션에 새 세션을 저장하지 않는다.
      const used = new Set(get().data.projects.map(p => spaceIdentityKey(spaceIdentityFor(p))));
      const project: Project = {
        id, sectionId, name, identity: newSpaceIdentity(id, name, used), goal, imported: !!linked, phase: 'plan', suggestions: [], staff: emptyStaff(), dir,
        sessionId: '', messages: [], activity: [], createdAt: now(), updatedAt: now(),
      };
      commit((d) => {
        if (sectionName) d.sections.push({ id: sectionId, name: sectionName });
        d.projects.unshift(project);
        d.today.push(id);
      });
      if (!n.background) openWork(id);
      if (goal && !n.background) void get().send(id, goal, { prompt: kickoffPrompt(goal, !!linked), resume: linked && n.continuePrev && get().settings.engine === 'claude' ? '__continue__' : undefined }).catch(() => {});
      return project;
    },

    newChat(id) {
      if (get().running.includes(id)) return;
      get().cancelBrowserLogin(id);
      patch(id, (p) => {
        if (p.messages.length) p.history = [chatOf(p), ...(p.history ?? [])];
        p.messages = []; p.sessionId = ''; p.agent = undefined; p.suggestions = []; p.ask = undefined;
      });
    },
    openChat(id, chatId) {
      if (get().running.includes(id)) return;
      if (get().data.projects.find(p => p.id === id)?.history?.some(c => c.id === chatId)) get().cancelBrowserLogin(id);
      patch(id, (p) => {
        const target = p.history?.find((c) => c.id === chatId);
        if (!target) return;
        const rest = (p.history ?? []).filter((c) => c.id !== chatId);
        p.history = p.messages.length ? [chatOf(p), ...rest] : rest;
        p.messages = target.messages; p.sessionId = target.sessionId; p.agent = target.agent; p.suggestions = target.suggestions; p.ask = undefined;
      });
    },
    deleteChat: (id, chatId) => patch(id, (p) => void (p.history = (p.history ?? []).filter((c) => c.id !== chatId))),
    dismissAsk: (id) => patch(id, (p) => void (p.ask = undefined)),
    markNotice: (id, mark) => {
      const { [id]: _previous, ...rest } = get().noticeMarks;
      const next = mark ? { ...rest, [id]: mark } : rest;
      saveNoticeMarks(next);
      set({ noticeMarks: next });
    },
    // 기다리는 일(todo)은 처리하기 전까지 읽지 않은 상태로 남는다.
    markAllNoticesRead() {
      const next = { ...get().noticeMarks };
      for (const n of listNotices(get().data, next)) if (!n.read && !n.todo) next[n.id] = 'read';
      saveNoticeMarks(next);
      set({ noticeMarks: next });
    },
    clearReadNotices() {
      const next = { ...get().noticeMarks };
      for (const n of listNotices(get().data, next)) if (n.read) next[n.id] = 'cleared';
      saveNoticeMarks(next);
      set({ noticeMarks: next });
    },
    addAutomation: input => commit(d => { (d.automations ??= []).push({ ...input, id: uid('auto'), createdAt: now() }); }),
    setAutomationEnabled: (id, enabled) => commit(d => {
      const a = d.automations?.find(x => x.id === id);
      if (!a) return;
      a.enabled = enabled;
      if (enabled) a.handledAt = now(); // 꺼 둔 동안의 시각은 놓친 것으로 치지 않는다.
    }),
    tickAutomations: () => { if (get().ready) tickAutomations(); },
    removeAutomation: id => commit(d => { d.automations = d.automations?.filter(x => x.id !== id); }),
    setSkillEnabled: (id, enabled) => commit(d => { const s = d.skills?.find(x => x.id === id); if (s) s.enabled = enabled; }),
    async answerAsk(id, values) {
      const fields = get().data.projects.find((p) => p.id === id)?.ask;
      if (!fields) return;
      const shown = fields.map((f, i) => `${f.label}: ${f.secret ? '••••••••' : values[i] ?? ''}`).join('\n');
      const real = fields.map((f, i) => `${f.label}: ${values[i] ?? ''}`).join('\n');
      await get().send(id, shown, { prompt: `요청한 정보를 알려줄게. 이 값은 기록하지 말고 지금 작업에만 써.\n${real}` });
    },

    deleteSession(id) {
      retireSession(id);
      commit((d) => { d.projects = d.projects.filter((p) => p.id !== id); d.today = d.today.filter((t) => t !== id); });
      if (get().activeId === id) set({ activeId: get().data.today[0] ?? null });
      if (get().view === 'work' && !get().activeId) set({ view: 'home' });
      office.pump();
    },

    async send(projectId, text, opts) {
      const project = get().data.projects.find((p) => p.id === projectId);
      const files = opts?.files ?? [];
      if (!project || get().running.includes(projectId) || (!text.trim() && !files.length)) return;
      const state = get();
      const provider = conversationEngine(state.settings.engine, project);
      if (!provider) throw new Error('먼저 사용할 모델을 골라 주세요.');
      const cfg = { ...state.settings, provider, team: state.settings.team && provider === 'claude' };
      const shown = text.trim() || '(파일을 보냈어요)';
      const ac = new AbortController();
      controllers.set(projectId, ac);
      const scope = projectBrowser(projectId);
      const { [projectId]: _pendingLogin, ...browserLogins } = get().browserLogins;
      set({ running: [...get().running, projectId], directRunning: [...controllers.keys()], browserLogins });

      // 이번 요청의 기록은 같은 req 로 묶는다 (업무일지)
      const req = uid('req');
      const log = (a: Omit<Activity, 'id' | 'at'>) => act(projectId, { ...a, req });
      patch(projectId, (p) => {
        p.messages.push({ id: uid('msg'), role: 'user', text: shown, at: now(), files: files.length ? files : undefined });
        p.suggestions = [];
        p.ask = undefined;
        for (const s of Object.values(p.staff)) Object.assign(s, idle());
      });
      log({ kind: 'text', who: 'lead', label: `요청: ${shown.slice(0, 300)}` });

      // 첨부 파일은 세션 폴더에 저장돼 있다. 경로만 알려 주고 필요할 때 읽게 한다.
      const attached = files.length ? `\n\n첨부 파일 (이 폴더 안, 필요할 때 읽을 것):\n${files.map((f) => `- ${f.path}`).join('\n')}` : '';
      const { effort, maxBudget } = limitsFor(cfg);
      let finalText = '';
      let loginRequested = false;
      const delegates = new Map<string, string>(); // 위임 tool_use id → 직원 id
      const roleName = (id: string) => rolesOf().find((r) => r.id === id)?.name ?? id;
      let replyId = '';
      const runId = uid('run'), requestAt = now();
      try {
        // A failed WebView must not cancel unrelated file or chat work.
        const target = inTauri ? await prepareAgent(scope).catch(() => {
          releaseAgent(scope);
          return undefined;
        }) : undefined;
        if (ac.signal.aborted) throw new Error('중지됨');
        const browserNote = inTauri && !target ? '\n\n(이번 요청은 브라우저 연결 불가. 이전 연결이나 다른 창을 사용하지 않는다.)' : '';
        await runChat({
          browserTarget: target && { id: target.id, project: target.project },
          runId, provider: cfg.provider, prompt: `${opts?.prompt ?? text}${attached}${browserNote}`, project: project.dir, allowed: ALLOWED,
          tools: cfg.team ? `${TOOLS},Agent` : TOOLS, effort, maxBudget,
          guide: buildGuide(project.imported, { ...cfg, target }) + designGuide(shown, req),
          // 이전 대화는 같은 모델일 때만 이어 간다 (다른 모델의 대화 번호는 쓸 수 없다)
          resume: opts?.resume ?? (project.sessionId && (project.agent ?? 'claude') === cfg.provider ? project.sessionId : undefined), signal: ac.signal,
          onSession: (sid) => { if (sid && sid !== get().data.projects.find((p) => p.id === projectId)?.sessionId) patch(projectId, (p) => { p.sessionId = sid; p.agent = cfg.provider; }); },
          onText: (raw) => {
            const m = parseMarkers(raw);
            loginRequested = !!m.login;
            if (loginRequested) patch(projectId, p => { p.ask = undefined; p.suggestions = []; });
            if (m.next) patch(projectId, (p) => void (p.suggestions = m.next!));
            if (m.ask) patch(projectId, (p) => void (p.ask = m.ask));
            if (!m.text) return;
            finalText = m.text;
            patch(projectId, (p) => {
              const last = p.messages.find((x) => x.id === replyId);
              if (last) last.text += `\n\n${m.text}`;
              else { replyId = uid('msg'); p.messages.push({ id: replyId, role: 'assistant', text: m.text, at: now() }); }
            });
          },
          onDelegate: ({ id, description }) => {
            const who = roleFromDescription(description);
            delegates.set(id, who);
            const task = description.replace(/^[^:：]*[:：]\s*/, '') || description;
            patch(projectId, (p) => { const s = staffOf(p, who); s.status = 'working'; s.task = task; });
            log({ kind: 'tool', tool: 'Agent', who: 'lead', label: `${roleName(who)}에게 맡김: ${task}` });
          },
          onDelegateDone: (id) => {
            const who = delegates.get(id);
            if (!who) return;
            patch(projectId, (p) => { staffOf(p, who).status = 'idle'; });
            log({ kind: 'text', who, label: '맡은 일을 마쳤어요' });
          },
          onTool: (t) => {
            const who = (t.parent && delegates.get(t.parent)) || 'lead';
            patch(projectId, (p) => { const s = staffOf(p, who); s.last = t.label; s.actions += 1; });
            log({ kind: 'tool', tool: t.tool, who, label: t.label, detail: t.detail });
          },
          onUsage: u => countUsage(cfg.provider, runId, requestAt, u),
          onRateLimit: cfg.provider === 'claude' ? setLimit : undefined,
        });
        const current = get().data.projects.find(p => p.id === projectId);
        const fullText = current?.messages.find(m => m.id === replyId)?.text || finalText;
        const resolved = await finishDesign(fullText, current ? { project: current.id, requestId: req, activity: current.activity } : undefined, readDesignImage);
        if (ac.signal.aborted) throw new Error('중지됨');
        if (replyId) patch(projectId, p => {
          const message = p.messages.find(m => m.id === replyId);
          if (message) { message.text = resolved.text; message.design = resolved.design; }
        });
        if (loginRequested && replyId && target) {
          set({ browserLogins: { ...get().browserLogins, [projectId]: replyId } });
        }
        log({ kind: 'done', who: 'lead', label: '이번 요청을 마쳤습니다', detail: resolved.text.slice(0, 600) });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        log({ kind: 'error', who: 'lead', label: ac.signal.aborted ? '사용자가 중지했습니다' : '실패', detail: msg });
        if (!ac.signal.aborted) patch(projectId, (p) => void p.messages.push({ id: uid('msg'), role: 'assistant', text: `오류: ${msg}`, at: now() }));
      } finally {
        if (!get().browserLogins[projectId]) releaseAgent(scope);
        controllers.delete(projectId);
        patch(projectId, (p) => { for (const s of Object.values(p.staff)) { s.status = 'idle'; s.task = ''; } });
        set({ running: get().running.filter((x) => x !== projectId), directRunning: [...controllers.keys()] });
        office.pump();
      }
    },

    stop(projectId) {
      controllers.get(projectId)?.abort();
      office.stopProject(projectId);
    },
  };
});
