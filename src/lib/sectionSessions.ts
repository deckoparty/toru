import { hasImportedPath, planConversation, type RoutingPlan } from './officeRouting';
import type { OfficeRun, OfficeTurn } from './officeRuns';
import type { OfficeData, Project } from '../types';

export interface SectionWorkScope { sectionId: string; threadId?: string }
export interface SectionWorkThread { id: string; projectId: string; runs: OfficeRun[] }

/** Project IDs and the explicit receipt chain are the only links. Never copy
 * a parent turn's combined text, use a title as identity, or read another drop. */
export function sectionWorkThreads(projects: readonly Project[], turns: readonly OfficeTurn[], sectionId?: string) {
  const ids = new Set(projects.filter(p => sectionId === undefined || p.sectionId === sectionId).map(p => p.id));
  const threads: SectionWorkThread[] = [];
  const found = new Map<string, { thread: SectionWorkThread; run: OfficeRun }>();
  for (const turn of turns) for (const run of turn.runs) {
    if (!run.project || !ids.has(run.project)) continue;
    const parent = run.continueFrom && found.get(run.continueFrom);
    const inherited = parent && parent.run.project === run.project && parent.run.provider === run.provider ? parent.thread : undefined;
    const thread: SectionWorkThread = inherited ?? { id: run.id, projectId: run.project, runs: [] };
    if (!inherited) threads.push(thread);
    thread.runs.push(run);
    found.set(run.id, { thread, run });
  }
  return threads.reverse().sort((a,b) => b.runs.at(-1)!.at.localeCompare(a.runs.at(-1)!.at));
}

export function sectionWorkPlan(text: string, data: OfficeData, scope: SectionWorkScope): RoutingPlan {
  if (!data.sections.some(s => s.id === scope.sectionId)) throw new Error('선택한 섹션을 찾을 수 없어요.');
  if (hasImportedPath(text)) throw new Error('여기서는 이미 연결된 방울만 쓸 수 있어요. 새 폴더 경로를 직접 넣지 마세요.');
  const allowed = new Set(data.projects.filter(p => p.sectionId === scope.sectionId).map(p => p.id));
  // Recognize names across the library locally so an out-of-section name
  // cannot be mistaken for a clause belonging to an in-section project.
  const named = planConversation(text, data.projects);
  if (named.invalid === 'too-many') throw new Error('한 번에 여섯 가지 일까지 맡길 수 있어요.');
  if (scope.threadId) {
    const thread = sectionWorkThreads(data.projects, data.office ?? [], scope.sectionId).find(t => t.id === scope.threadId);
    const previous = thread?.runs.at(-1);
    if (!thread || !previous || !allowed.has(thread.projectId)) throw new Error('이 섹션의 대화를 다시 골라 주세요.');
    if (previous.state !== 'done') throw new Error('앞선 작업을 마치거나 오른쪽에서 다시 시도해 주세요.');
    if (named.tasks.some(t => t.project && t.project !== thread.projectId)
      || named.holds.some(h => h.options?.some(id => id !== thread.projectId))) {
      throw new Error('다른 방울에 맡기려면 왼쪽에서 여러 방울에 맡기기를 골라 주세요.');
    }
    const single = planConversation(text, data.projects, [], thread.projectId);
    return { tasks: single.tasks.map(t => ({ ...t, follow: previous.id })), holds: [] };
  }
  if (named.holds.length || !named.tasks.length || named.tasks.some(t => !t.project || !allowed.has(t.project) || t.routedBy !== 'named')) {
    throw new Error('이 섹션에 속한 정확한 방울 이름을 각 요청 앞에 써 주세요. 애매한 요청은 실행하지 않았어요.');
  }
  return named;
}
