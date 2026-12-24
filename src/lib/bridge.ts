import type { OfficeData, RateLimit } from '../types';
import type { DesignReceipt } from './designComparison';
import { providerName, type EngineId, type Provider } from './providers';
import { decodeClaudeLimits, decodeUsage, type RunUsage } from './usage';
import { handleCodex, handleGemini } from './agents';
import { describeTool, type ToolUse } from './tools';

export { describeTool };
export type { ToolUse };

/** Tauri 안에서 도는지. 아니면(브라우저 `npm run dev`) 미리보기용 모의 실행기를 쓴다. */
export const inTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export interface ChatRequest {
  runId: string;
  provider: Provider;
  prompt: string;
  /** 프로젝트 폴더 (데이터 폴더 기준 상대 경로) */
  project: string;
  tools: string;
  allowed: string;
  guide: string;
  browserTarget?: { id: string; project: string };
  webSearch?: true;
  resume?: string;
  effort: string;
  maxBudget: number;
  signal?: AbortSignal;
  onSession?: (id: string) => void;
  onText?: (text: string) => void;
  onTool?: (t: ToolUse) => void;
  /** 총괄이 팀원에게 일을 맡김 (description 은 "역할명: 할 일") */
  onDelegate?: (d: { id: string; description: string }) => void;
  /** 팀원이 일을 끝냄 */
  onDelegateDone?: (id: string) => void;
  onUsage?: (u: RunUsage) => void;
  onRateLimit?: (l: RateLimit) => void;
  /** Main conversation workers have a bounded replayable event feed. */
  office?: { attach?: boolean; after?: number; onCursor: (cursor: number, dropped: boolean) => void };
}
export interface FileEntry {
  path: string;
  is_dir: boolean;
  size: number;
  /** 마지막 수정 시각 (유닉스 초) */
  modified: number;
}
export interface AgentStatus {
  installed: boolean;
  office_installed?: boolean;
  version: string;
}

const LS_KEY = 'claude-office/state-v2';

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

export async function updateSpaceIcon(rgba: number[], png: string): Promise<void> {
  if (inTauri) await call('set_space_icon', { rgba, png });
}

export async function agentStatus(provider: EngineId): Promise<AgentStatus> {
  if (!inTauri) return { installed: false, version: '브라우저 미리보기' };
  return call('agent_status', { provider });
}
export async function fetchCodexQuota(includeDaily: boolean): Promise<unknown> {
  return inTauri ? call('codex_quota', { includeDaily }) : null;
}
export async function loadData(): Promise<unknown> {
  const raw = inTauri ? await call<string | null>('load_state') : localStorage.getItem(LS_KEY);
  if (raw === null) return null; // 파일 또는 저장 키가 실제로 없는 경우만 처음 실행이다.
  const saved: unknown = JSON.parse(raw);
  if (saved === null) throw new Error('저장된 세션 형식을 읽을 수 없습니다.');
  return saved; // 형식 확인과 변환은 store 의 migrate 가 한다
}
export async function saveData(data: OfficeData): Promise<void> {
  const raw = JSON.stringify(data);
  if (!inTauri) return localStorage.setItem(LS_KEY, raw);
  await call('save_state', { json: raw });
}
export async function ensureProjectDir(project: string): Promise<void> {
  if (inTauri) await call('ensure_project_dir', { project });
}
export async function listFiles(project: string): Promise<FileEntry[]> {
  if (!inTauri) return (await import('./mock')).mockFiles(project);
  return call('list_files', { project });
}
export async function readText(project: string, path: string): Promise<string> {
  if (!inTauri) return (await import('./mock')).mockRead(path, project);
  return call('read_text', { project, path });
}
/** 기존 프로젝트 폴더 고르기. 취소하면 null. */
export async function pickFolder(): Promise<string | null> {
  if (!inTauri) return null;
  const { open } = await import('@tauri-apps/plugin-dialog');
  const r = await open({ directory: true, multiple: false, title: '연결할 작업 폴더' });
  return typeof r === 'string' ? r : null;
}
/** 첨부 파일을 세션 폴더에 저장하고 상대 경로를 돌려준다. */
export async function saveAttachment(project: string, file: File): Promise<string> {
  if (!inTauri) return `attachments/${file.name}`;
  const buf = new Uint8Array(await file.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return call('save_attachment', { project, name: file.name, data: btoa(bin) });
}
export async function readDataUrl(project: string, path: string): Promise<string> {
  if (!inTauri) return (await import('./mock')).mockDataUrl(path, project);
  return call('read_data_url', { project, path });
}
/** 영상처럼 큰 파일은 내용을 읽지 않고 WebView 가 직접 가져가는 주소를 받는다. */
export async function mediaUrl(project: string, path: string): Promise<string> {
  if (!inTauri) throw new Error('브라우저 미리보기에서는 영상을 열 수 없어요.');
  const { convertFileSrc } = await import('@tauri-apps/api/core');
  return convertFileSrc(await call<string>('preview_media', { project, path }));
}
export async function readDesignImage(projectId: string, path: string, {reported, runFolder, sha256}: { reported?: string; runFolder?: string; sha256?: string }): Promise<DesignReceipt> {
  if (!inTauri) throw new Error('저장된 시안 파일을 열 수 없어요.');
  return call('read_design_image', { projectId, path, reported, runFolder, sha256 });
}
export async function openUrl(url: string): Promise<void> {
  if (inTauri) await call('open_url', { url });
  else window.open(url, '_blank');
}
export type BrowserChange = {
  id: string; kind: 'title' | 'url' | 'start' | 'finish' | 'popup'; value: string;
};
export async function watchBrowser(receive: (event: BrowserChange) => void) {
  const { getCurrentWebview } = await import('@tauri-apps/api/webview');
  return getCurrentWebview().listen<BrowserChange>('browser-change', event => receive(event.payload));
}

// Preserve mount/hide/close order even when the native view takes time to start.
const pending = new Map<string, Promise<void>>();
export async function browserHelper() {
  if (!navigator.userAgent.includes('Windows')) throw new Error('Windows에서만 브라우저 자동화를 지원합니다.');
  const { resolveResource } = await import('@tauri-apps/api/path');
  return resolveResource('toru-browser.cjs');
}
export function browserCommand<T = void>(
  cmd: 'open' | 'show' | 'hide' | 'go' | 'action' | 'close' | 'idle', id: string, args = {},
): Promise<T> {
  const result = (pending.get(id) ?? Promise.resolve()).then(() => call<T>('browser_' + cmd, { id, ...args }));
  const done = result.then(() => {}, () => {});
  pending.set(id, done);
  void done.then(() => { if (pending.get(id) === done) pending.delete(id); });
  return result;
}

export async function openPath(project?: string): Promise<void> {
  if (inTauri) await call('open_path', { project: project ?? null });
}

/** 모델별 출력 한 줄을 해석해 콜백으로 나눠 준다. 에러 문자열을 돌려주면 이번 턴이 실패한 것. */
export function handleLine(line: string, req: ChatRequest): string | undefined {
  let ev: Record<string, any>;
  try { ev = JSON.parse(line); } catch { return; }
  if (!Object.hasOwn(streamAdapters, req.provider)) return '등록되지 않은 실행기예요.';
  return streamAdapters[req.provider](ev, req);
}

function handleClaude(ev: Record<string, any>, req: ChatRequest): string | undefined {
  if (typeof ev.session_id === 'string') req.onSession?.(ev.session_id);
  switch (ev.type) {
    case 'assistant': {
      const parent: string | undefined = ev.parent_tool_use_id || undefined;
      for (const part of ev.message?.content ?? []) {
        if (part.type === 'text' && part.text?.trim() && !parent) req.onText?.(part.text); // 팀원의 혼잣말은 대화에 싣지 않는다
        if (part.type === 'tool_use') {
          if (part.name === 'Agent' || part.name === 'Task') req.onDelegate?.({ id: part.id, description: String(part.input?.description ?? '') });
          else req.onTool?.({ ...describeTool(part.name, part.input ?? {}), parent });
        }
      }
      return;
    }
    case 'system':
      if (ev.subtype === 'task_notification' && typeof ev.tool_use_id === 'string') req.onDelegateDone?.(ev.tool_use_id);
      return;
    case 'rate_limit_event': {
      for (const result of decodeClaudeLimits(ev.rate_limit_info)) req.onRateLimit?.(result);
      return;
    }
    case 'result': {
      const usage = decodeUsage('claude', ev.usage, ev.total_cost_usd);
      if (usage) req.onUsage?.(usage);
      return ev.is_error ? String(ev.result ?? 'Claude 실행 오류') : undefined;
    }
  }
}

const streamAdapters: Record<Provider, (event: Record<string, any>, req: ChatRequest) => string | undefined> = {
  claude: handleClaude, codex: handleCodex, gemini: handleGemini,
};

interface OfficeFeed {
  cursor: number;
  lines: [number, string][];
  finished: boolean;
  dropped: boolean;
  error?: string | null;
}

export async function officeReceipt(runId: string): Promise<boolean> {
  if (!inTauri) return false;
  return !!await call<OfficeFeed | null>('office_progress', { runId, after: 0 });
}

const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

async function watchOffice(req: ChatRequest, start?: Promise<number>): Promise<void> {
  let settled = false, bootFailure: unknown;
  if (start) void start.then(() => { settled = true; }, e => { settled = true; bootFailure = e; });
  let after = req.office?.after ?? 0;
  let failure: string | undefined;
  let sendCancel = false;
  let pollsFailed = 0;
  while (true) {
    if (req.signal?.aborted && !sendCancel) {
      // Cancellation can arrive before registration. Retry once a receipt appears.
      await call('cancel_agent', { runId: req.runId });
    }
    let feed: OfficeFeed | null;
    try {
      feed = await call<OfficeFeed | null>('office_progress', { runId: req.runId, after });
      pollsFailed = 0;
    } catch {
      if (++pollsFailed < 3) { await wait(300); continue; }
      throw new Error('작업에 다시 연결하지 못했어요. 재연결할 때까지 새 실행을 시작하지 않아요.');
    }
    if (!feed) {
      if (req.office?.attach || settled) throw new Error(bootFailure ? String(bootFailure) : '이전 실행의 상태를 확인할 수 없어요.');
    } else {
      if (req.signal?.aborted) {
        await call('cancel_agent', { runId: req.runId });
        sendCancel = true;
      }
      for (const [, line] of feed.lines) {
        if (handleLine(line, req)) failure = providerName(req.provider) + ' 실행을 완료하지 못했어요. 로그인과 사용량을 확인해 주세요.';
      }
      if (feed.cursor !== after || feed.dropped) req.office?.onCursor(feed.cursor, feed.dropped);
      after = feed.cursor;
      if (feed.finished) {
        if (req.signal?.aborted) throw new Error('사용자가 작업을 중지했습니다.');
        if (failure || feed.error) throw new Error(feed.error ?? failure!);
        return;
      }
    }
    await wait(320);
  }
}

/** 대화 한 턴. 끝나면 resolve, 실패 · 중지면 throw. */
export async function runChat(req: ChatRequest): Promise<void> {
  if (!inTauri) return (await import('./mock')).mockChat(req);
  const { invoke, Channel } = await import('@tauri-apps/api/core');
  const args = {
    browserTarget: req.browserTarget ?? null,
    runId: req.runId, provider: req.provider, prompt: req.prompt, project: req.project, tools: req.tools,
    allowed: req.allowed, appendPrompt: req.guide, webSearch: req.webSearch ?? false, resume: req.resume ?? null, effort: req.effort, maxBudget: req.maxBudget,
  };
  if (req.office) {
    if (req.signal?.aborted && !req.office.attach) throw new Error('사용자가 작업을 중지했습니다.');
    return watchOffice(req, req.office.attach ? undefined : invoke<number>('run_agent', {
      ...args, office: true, onLine: new Channel<string>(),
    }));
  }
  let failure: string | undefined;
  const channel = new Channel<string>();
  channel.onmessage = (line) => { failure = handleLine(line, req) ?? failure; };
  const abort = () => { void invoke('cancel_agent', { runId: req.runId }).catch(() => {}); };
  req.signal?.addEventListener('abort', abort, { once: true });
  try {
    await invoke('run_agent', { ...args, office: false, onLine: channel });
  } finally {
    req.signal?.removeEventListener('abort', abort);
  }
  if (req.signal?.aborted) throw new Error('사용자가 작업을 중지했습니다.');
  if (failure) throw new Error(failure);
}
