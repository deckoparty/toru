import type { SpaceIdentity } from './spaceIdentity';
import type { DesignComparison } from './designComparison';
import { allowsDirect, type Provider } from './providers';

export type OfficeState = 'queued' | 'running' | 'done' | 'error' | 'stopped' | 'interrupted' | 'review';
export interface OfficeRun {
  id: string;
  project: string | null; // A real stored space ID, or no space.
  title: string;
  /** A reply keeps the Space stamp even if its source record is removed. */
  identity?: SpaceIdentity;
  request: string;
  provider: Provider | null; // Can be missing before a task has ever started.
  engineIssue?: boolean;
  /** Explicit, single use search in a fresh general conversation. */
  webSearch?: true;
  searchSteps?: string[];
  state: OfficeState;
  at: string;
  execution?: string;
  session?: string;
  /** New work gets its own thread. Explicit continuations name their previous task. */
  independent?: boolean;
  continueFrom?: string;
  routedBy?: 'named'|'pinned'|'brief'|'history'|'continued'|'confirmed';
  cursor?: number;
  answer?: string;
  design?: DesignComparison;
  note?: string;
  retry?: boolean;
  reviewOnly?: boolean;
  files?: { name: string; path: string }[];
}
export interface OfficeProposal {
  id: string;
  request: string;
  kind: 'new'|'choose';
  title?: string;
  options?: string[];
  state: 'waiting'|'reserved'|'resolved'|'dismissed';
  reservation?: { project: string; task: string; provider: Provider|null };
}

export interface OfficeTurn {
  id: string;
  text: string;
  at: string;
  runs: OfficeRun[];
  proposals?: OfficeProposal[];
  /** A status question is answered from local records, without invoking a worker. */
  summary?: string;
}
export const GENERAL_SCOPE = '@general' as const;
export const officeStatus: Record<OfficeState, string> = {
  queued: '대기 중', running: '진행 중', done: '완료', error: '실행 실패',
  stopped: '중지됨', interrupted: '복구 대기', review: '실행 전 검토',
};
export const MAX_OFFICE_PARALLEL = 2;
const EXTERNAL = /배포|공개|판매\s*(?:시작|활성)|운영\s*(?:반영|적용|서버)|릴리[스즈]|발행|삭제|게시|업로드|발송|결제\s*(?:활성|실행|진행)|구매|승인|\b(?:push|deploy|publish|upload|production|purchase|release|delete)\b/iu;

/** This is for presentation only. A miss never grants the worker more tools. */
export const needsReview = (text: string) => EXTERNAL.test(text);
export function asksForOfficeStatus(text: string) {
  return /^(?:(?:지금|현재)\s*)?(?:뭐\s*하고\s*있어|뭐해|어떻게\s*되고\s*있어|진행\s*(?:상황|상태)|작업\s*(?:현황|상태)|남은\s*(?:일|작업))(?:\s*(?:알려\s*줘|보여\s*줘|어때))?[?!.\s]*$/iu.test(text.trim());
}

export function summarizeOffice(turns: OfficeTurn[] = []) {
  const byProject = new Map<string, OfficeRun>();
  for (const turn of turns) for (const run of turn.runs) if (run.project !== null) byProject.set(run.project, run);
  const pending = turns.flatMap(t=>t.proposals ?? []).filter(p=>p.state==='waiting' || p.state==='reserved').length;
  const latest = [...byProject.values()].slice(-12).map(r => r.title + ' · ' + officeStatus[r.state]);
  if (pending) latest.push(`방울 확인 대기 ${pending}개`);
  return latest.join('\n') || '아직 맡은 작업이 없어요.';
}

export function canReadOffice(value: unknown): value is OfficeTurn[] {
  if (!Array.isArray(value)) return false;
  const str = (s: unknown) => typeof s === 'string';
  const optional = (s: unknown) => s === undefined || str(s);
  const turns = new Set<string>(), runs = new Set<string>(), executions = new Set<string>(), proposals = new Set<string>();
  const unique = (xs: Set<string>, id: string) => !xs.has(id) && !!xs.add(id);
  return value.every(t => t && str(t.id) && unique(turns, t.id) && str(t.text) && str(t.at)
    && optional(t.summary) && Array.isArray(t.runs)
    && (t.runs.length > 0 || (Array.isArray(t.proposals) && t.proposals.length > 0) || typeof t.summary === 'string' && t.summary.trim().length > 0)
    && (t.proposals === undefined || Array.isArray(t.proposals) && t.proposals.length <= 6
      && t.proposals.every((p: OfficeProposal) => p && str(p.id) && unique(proposals,p.id) && str(p.request) && p.request.length <= 12_000
        && ['new','choose'].includes(p.kind) && ['waiting','reserved','resolved','dismissed'].includes(p.state)
        && optional(p.title) && (p.options === undefined || Array.isArray(p.options) && p.options.length <= 6 && p.options.every(str))
        && (p.reservation === undefined || p.reservation && str(p.reservation.project) && str(p.reservation.task)
          && (p.reservation.provider === null || allowsDirect(p.reservation.provider)))
        && (!['reserved','resolved'].includes(p.state) || !!p.reservation)
        && (p.state !== 'resolved' || t.runs.some((r:OfficeRun)=>r?.id===p.reservation!.task && r.project===p.reservation!.project))))
    && t.runs.every((r: OfficeRun) => r && str(r.id)
    && unique(runs, r.id) && (r.project === null || str(r.project) && !!r.project) && str(r.title) && str(r.request) && str(r.at)
    && (r.project !== null || !r.files?.length)
    && (r.webSearch === undefined || (r.webSearch === true && r.project === null && !r.session
      && (r.provider === 'claude' || r.provider === 'codex')))
    && Object.hasOwn(officeStatus, r.state) && (allowsDirect(r.provider) || (r.provider === null && !r.execution && !r.session
      && (r.reviewOnly === true && (r.state === 'review' || r.state === 'stopped') || r.engineIssue === true && r.state === 'error')))
    && (r.engineIssue === undefined || typeof r.engineIssue === 'boolean')
    && (r.searchSteps === undefined || (r.project === null && Array.isArray(r.searchSteps)
      && r.searchSteps.length <= 6 && r.searchSteps.every((s: unknown) => typeof s === 'string' && s.length <= 120)))
    && optional(r.answer) && optional(r.note) && optional(r.session) && optional(r.execution)
    && (r.routedBy === undefined || ['named','pinned','brief','history','continued','confirmed'].includes(r.routedBy))
    && optional(r.continueFrom) && (r.independent === undefined || typeof r.independent === 'boolean')
    && (r.cursor === undefined || (Number.isSafeInteger(r.cursor) && r.cursor >= 0))
    && (r.retry === undefined || typeof r.retry === 'boolean')
    && (r.reviewOnly === undefined || typeof r.reviewOnly === 'boolean')
    && (r.files === undefined || Array.isArray(r.files) && r.files.every(f => f && str(f.name) && str(f.path)
      && /^attachments\/[^/\\]+$/.test(f.path) && !['.','..'].includes(f.path.slice('attachments/'.length))))
    && (!r.execution || /^office_[a-f0-9-]{36}$/.test(r.execution) && unique(executions, r.execution))
    && (r.state !== 'running' || !!r.execution)));
}

/** Interruption is not failure, and neither authorizes a fresh run. */
export function recoverOffice(office: OfficeTurn[], alive: ReadonlySet<string>): OfficeTurn[] {
  return office.map(t => ({ ...t, runs: t.runs.map(r => {
    if (!['queued', 'running'].includes(r.state) || (r.execution && alive.has(r.execution))) return r;
    return { ...r, state: 'interrupted', note: r.state === 'queued'
      ? '앱이 닫히기 전 시작하지 않았어요.' : '실행이 끊겼어요. 저장된 대화와 작업 파일은 남아 있어요.' };
  }) }));
}

/** Conservative JS check for a single scheduler. Native execution also locks the canonical path. */
export function rootsOverlap(a: string, b: string) {
  const clean = (s: string) => s.replaceAll('\\','/').replace(/\/+$/, '').normalize('NFC').toLocaleLowerCase();
  const x = clean(a), y = clean(b);
  return x === y || x.startsWith(y + '/') || y.startsWith(x + '/');
}
