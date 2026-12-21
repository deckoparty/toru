// The work surface is an observation, not a transcript. Nothing from a model
// thought, tool arguments/results, process logs or raw errors is public here.
import type { Activity } from '../types';
import type { OfficeRun } from './officeRuns';
import { currentRequest } from './workStage';

export type PublicTool = 'read' | 'find' | 'write' | 'edit' | 'command' | 'web' | 'delegate';
export type PublicPhase = 'idle' | 'queued' | 'working' | 'answering' | 'done' | 'error' | 'stopped' | 'interrupted' | 'review' | 'stopping';
export interface PublicStep { kind: PublicTool; at: string; count: number }
export interface WorkPulse { phase: PublicPhase; steps: PublicStep[]; total: number; at: string | undefined }
export interface OlderPulse { at: string; pulse: WorkPulse }

const codes = new Map<string, PublicTool>([
  ['Read', 'read'], ['Glob', 'find'], ['Grep', 'find'], ['Write', 'write'], ['Edit', 'edit'],
  ['Bash', 'command'], ['WebFetch', 'web'], ['WebSearch', 'web'], ['Agent', 'delegate'], ['Task', 'delegate'],
]);
export const toolCaption: Record<PublicTool, string> = {
  read: '파일 읽기', find: '파일 찾기', write: '파일 작성', edit: '파일 수정',
  command: '명령 도구', web: '웹 도구', delegate: '작업 위임',
};
export const phaseCaption: Record<PublicPhase, string> = {
  idle: '아직 작업 없음', queued: '시작 대기', working: '작업 중', answering: '응답 작성 중',
  done: '작업 완료', error: '작업 실패', stopped: '중지됨', interrupted: '복구 대기',
  review: '확인 대기', stopping: '중지 중',
};

const usableAt = (at: unknown): at is string => typeof at === 'string' && Number.isFinite(Date.parse(at));

/** Office scope requires a receipt; when absent it may not inherit today's
 * unrelated work from the same Drop. Direct Drop mode uses its latest request. */
export function observedRequest(activity: Activity[], run?: OfficeRun, officeScope = false): Activity[] {
  return officeScope ? (run?.execution ? activity.filter(event => event.req === run.execution) : []) : currentRequest(activity);
}

export function workPulse(events: Activity[], busy: boolean, run?: OfficeRun, answering = false, waiting = false): WorkPulse {
  const observed: PublicStep[] = [];
  let total = 0;
  for (const event of events) {
    const kind = event.kind === 'tool' && codes.get(event.tool ?? '');
    if (!kind || !usableAt(event.at)) continue;
    total++;
    const last = observed.at(-1);
    if (last?.kind === kind) {
      last.count++;
      last.at = event.at;
    } else {
      observed.push({ kind, at: event.at, count: 1 });
      if (observed.length > 14) observed.shift();
    }
  }
  const last = events.at(-1);
  const at = usableAt(run?.at) ? run.at : events.find(event => usableAt(event.at))?.at;
  let phase: PublicPhase;
  if (run?.state === 'queued') phase = 'queued';
  else if (run?.state === 'review' || waiting) phase = 'review';
  else if (run?.state === 'interrupted') phase = 'interrupted';
  else if (run?.state === 'error') phase = 'error';
  else if (run?.state === 'stopped') phase = 'stopped';
  else if (run?.state === 'done') phase = 'done';
  else if (run?.note === '중지 중…') phase = 'stopping';
  else if (busy) phase = run?.answer || answering || total === 0 ? 'answering' : 'working';
  else if (last?.kind === 'done') phase = 'done';
  else if (last?.kind === 'error') phase = last.label === '사용자가 중지했습니다' ? 'stopped' : 'error';
  else phase = events.length ? 'interrupted' : 'idle'; // No observed terminal event is not a success.
  return { phase, steps: observed, total, at };
}

export function previousPulses(activity: Activity[]): OlderPulse[] {
  const groups: Activity[][] = [];
  for (const event of activity) {
    const current = groups.at(-1);
    if (!current || (event.req ? current[0].req !== event.req : event.kind === 'text' && event.label.startsWith('요청: '))) {
      groups.push([event]);
    } else current.push(event);
  }
  return groups.slice(-10, -1).reverse().flatMap(group => {
    const pulse = workPulse(group, false);
    return pulse.at ? [{ at: pulse.at, pulse }] : [];
  });
}

const publicNotes = new Set([
  '이 실행기는 메인 대화의 제한 실행에 연결되어 있지 않아요.',
  '연결된 방울을 찾을 수 없어요.', '앞선 실행을 마친 뒤 이어 주세요.',
  '연결이 끊긴 동안 도구 기록 일부가 지나갔어요.', '앱이 닫히기 전 시작하지 않았어요.',
  '실행이 끊겼어요. 저장된 대화와 작업 파일은 남아 있어요.', '요청을 저장하지 못해 실행하지 않았어요.',
  '요청을 저장하지 못해 실행하지 않았어요. 저장을 다시 시도해 주세요.',
  '작업에 다시 연결하지 못했어요. 재연결할 때까지 새 실행을 시작하지 않아요.',
  '이전 실행의 상태를 확인할 수 없어요.', '이전 실행 상태를 확인할 수 없어 새 작업을 시작하지 않았어요.',
  '검토를 취소했어요. 실행하지 않았어요.', '실행하기 전에 중지했어요.', '사용자가 작업을 중지했습니다.',
  '저장소 연결을 확인한 다음 다시 시도해 주세요.',
  '먼저 기본 모델을 골라 주세요.', '먼저 기본 엔진을 골라 주세요.', '작업 기록을 저장하지 못해 시작하지 않았어요.',
  'Gemini는 해당 방울을 직접 열어서 사용해 주세요.',
  'Codex 설치를 확인해 주세요. 다른 실행기로 바꾸지 않았어요.',
  'Claude 설치를 확인해 주세요. 다른 실행기로 바꾸지 않았어요.',

]);
export function safeOfficeNote(state: OfficeRun['state'], note?: string): string | undefined {
  if (note && publicNotes.has(note)) return note;
  if (state === 'error') return '실행을 완료하지 못했어요. 연결을 확인한 뒤 다시 시도해 주세요.';
  if (state === 'interrupted') return '실행이 끊겼어요. 저장된 작업에서 이어갈 수 있어요.';
  return;
}

export function pickLiveRun(turns: readonly { runs: readonly OfficeRun[] }[], projects: ReadonlySet<string>, suppressed: ReadonlySet<string>) {
  for (let i = turns.length - 1; i >= 0; i--) {
    const run = turns[i].runs.find(r => r.state === 'running' && !r.reviewOnly && !!r.execution
      && r.project !== null && projects.has(r.project) && !suppressed.has(r.execution));
    if (run) return run;
  }
}
