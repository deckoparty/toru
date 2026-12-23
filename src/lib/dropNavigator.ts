import { officeStatus, type OfficeTurn } from './officeRuns';
import { sectionWorkThreads } from './sectionSessions';
import type { Project } from '../types';

/** 방울과 알림이 같은 자리(활동 막대 옆 열 또는 좁은 창의 서랍)를 나눠 쓴다. */
export const DROP_NAV_DOCK_WIDTH = 600;
export type SidePanelPlacement = 'dock' | 'overlay';
export type DropNavPlacement = SidePanelPlacement;
export type SidePanelId = 'drops' | 'alerts';
const preferenceKey = 'toru-side-panel';
const legacyKey = 'toru-drop-dock';

/** 넓은 창에 붙어 있는 패널. 옛 방울 선호가 '닫힘'이면 없음, 아니면 방울 */
export function loadSidePanel(): SidePanelId | null {
  try {
    const saved = localStorage.getItem(preferenceKey);
    if (saved === 'drops' || saved === 'alerts') return saved;
    if (saved === 'closed') return null;
    return localStorage.getItem(legacyKey) === 'closed' ? null : 'drops';
  } catch { return 'drops'; }
}
export function saveSidePanel(id: SidePanelId | null) {
  try { localStorage.setItem(preferenceKey, id ?? 'closed'); }
  catch { /* Keep this window's explicit choice if storage is unavailable. */ }
}
/** 어느 화면에서든 같은 패널이 열린다. 넓은 창은 저장된 선호(dock), 좁은 창은 임시 서랍(overlay)만 본다. */
export function sidePanelPresentation(wide: boolean, docked: SidePanelId | null, overlay: SidePanelId | null, pageOpen = false) {
  return { panel: pageOpen ? null : wide ? docked : overlay, placement: (wide ? 'dock' : 'overlay') as SidePanelPlacement };
}

type EntryMood = 'running' | 'waiting' | 'attention' | 'quiet';
type DropEntry = { project: Project; mood: EntryMood; status: string };
const quiet: Omit<DropEntry, 'project'> = { mood: 'quiet', status: '' };
const form = (s: string) => s.trim().normalize('NFC').toLocaleLowerCase();
export type ChatOrder = 'priority' | 'spaces';
export type ChatRow = {
  key: string; project: Project | null; target?: string;
  name: string; preview: string; at: string; mood: EntryMood; status: string;
};
const priority = { attention: 0, running: 1, waiting: 2, quiet: 3 };
export function loadChatOrder(): ChatOrder {
  try { return localStorage.getItem('toru-chat-order') === 'spaces' ? 'spaces' : 'priority'; }
  catch { return 'priority'; }
}
export function saveChatOrder(order: ChatOrder) {
  try { localStorage.setItem('toru-chat-order', order); } catch { /* Keep the in-memory choice. */ }
}

function runMood(state: OfficeTurn['runs'][number]['state']): EntryMood {
  switch (state) {
    case 'running': return 'running';
    case 'queued': return 'waiting';
    case 'review': case 'interrupted': case 'error': return 'attention';
    default: return 'quiet';
  }
}

/** Direct chats and delegated threads have separate transcripts even for the same project. */
export function listConversations(projects: Project[], turns: OfficeTurn[], running: string[], query: string, order: ChatOrder) {
  const term = form(query);
  const rows: ChatRow[] = [];
  const byId = new Map(projects.map(p => [p.id, p]));
  const direct = new Set(running);
  for (const project of projects) {
    const last = project.messages.at(-1);
    if (!last && !direct.has(project.id) && !project.ask?.length) continue;
    const error = project.activity.at(-1)?.kind === 'error';
    const mood = project.ask?.length ? 'attention' : direct.has(project.id) ? 'running' : error ? 'attention' : 'quiet';
    const status = project.ask?.length ? '입력 필요' : direct.has(project.id) ? '진행 중'
      : error ? '확인 필요' : last?.role === 'assistant' ? '완료' : '대기';
    rows.push({ key: 'direct:' + project.id, project, name: project.name, mood, status,
      preview: last?.text || project.ask?.[0]?.label || (last ? '첨부 파일' : '답변 중'), at: last?.at ?? project.updatedAt });
  }
  for (const thread of sectionWorkThreads(projects, turns)) {
    const run = thread.runs.at(-1)!;
    const project = byId.get(thread.projectId)!;
    rows.push({ key: 'thread:' + thread.id, project, name: project.name, target: 'run:' + run.id,
      preview: run.request || run.title, at: run.at, mood: runMood(run.state), status: officeStatus[run.state] });
  }
  const general = turns.findLast(turn => turn.proposals?.some(p => p.state === 'waiting'))
    ?? turns.findLast(turn => turn.runs.some(run => run.project === null && (run.state === 'running' || run.state === 'queued')))
    ?? turns.findLast(turn => !turn.runs.length || turn.runs.some(run => run.project === null));
  if (general) {
    const run = general.runs.findLast(r => r.project === null);
    const pending = general.proposals?.some(p => p.state === 'waiting');
    rows.push({ key: 'main', project: null, name: '메인 대화', target: 'turn:' + general.id,
      preview: run?.request || general.text, at: general.at, mood: pending ? 'attention' : run ? runMood(run.state) : 'quiet',
      status: pending ? '배정 필요' : run ? officeStatus[run.state] : '완료' });
  }
  const filtered = rows.filter(row => !term || form(row.name).includes(term) || form(row.preview).includes(term))
    .sort((a,b) => priority[a.mood] - priority[b.mood] || b.at.localeCompare(a.at));
  if (order === 'priority') return [{ key: 'all', name: '', rows: filtered }];
  const groups = new Map<string, { key: string; name: string; rows: ChatRow[] }>();
  for (const row of filtered) {
    const key = row.project ? 'project:' + row.project.id : 'main';
    const group = groups.get(key) ?? { key, name: row.name, rows: [] };
    group.rows.push(row);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export function listDropRows(projects: Project[], turns: OfficeTurn[], direct: string[], query: string) {
  const status = new Map<string, Omit<DropEntry, 'project'>>();
  for (const turn of turns) for (const run of turn.runs) {
    const id = run.project; if (id === null) continue;
    const mood = runMood(run.state);
    const previous = status.get(id);
    // An older concurrent run must not appear idle just because a newer entry ended.
    if (previous?.mood === 'running' && mood !== 'running' || previous?.mood === 'waiting' && mood === 'quiet') continue;
    status.set(id, mood === 'quiet' ? quiet : { mood, status: officeStatus[run.state] });
  }
  const running = new Set(direct), term = form(query);
  return projects.filter(p => !term || form(p.name).includes(term)).map(project => {
    const entry = project.ask?.length ? { mood: 'attention' as const, status: '입력 필요' }
      : running.has(project.id) ? { mood: 'running' as const, status: '진행 중' } : status.get(project.id) ?? quiet;
    return { project, ...entry };
  }).sort((a,b) => b.project.updatedAt.localeCompare(a.project.updatedAt) || a.project.name.localeCompare(b.project.name, 'ko'));
}
