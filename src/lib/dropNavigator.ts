import { officeStatus, type OfficeTurn } from './officeRuns';
import type { Project } from '../types';

export const DROP_NAV_DOCK_WIDTH = 1232;
export type DropNavPlacement = 'dock' | 'overlay';
const preferenceKey = 'toru-drop-dock';

export function loadDropDock(): boolean {
  try { return localStorage.getItem(preferenceKey) !== 'closed'; }
  catch { return true; }
}
export function saveDropDock(open: boolean) {
  try { localStorage.setItem(preferenceKey, open ? 'open' : 'closed'); }
  catch { /* Keep this window's explicit choice if storage is unavailable. */ }
}
/** 어느 화면에서든 같은 패널이 열린다. 넓은 창은 저장된 선호(dock), 좁은 창은 임시 서랍(overlay)만 본다. */
export function dropNavigatorPresentation(wide: boolean, dock: boolean, overlay: boolean) {
  return { open: wide ? dock : overlay, placement: (wide ? 'dock' : 'overlay') as DropNavPlacement };
}

type EntryMood = 'running' | 'waiting' | 'attention' | 'quiet';
type DropEntry = { project: Project; mood: EntryMood; status: string };
const quiet: Omit<DropEntry, 'project'> = { mood: 'quiet', status: '' };
const form = (s: string) => s.trim().normalize('NFC').toLocaleLowerCase();
export function listDropRows(projects: Project[], turns: OfficeTurn[], direct: string[], query: string) {
  const status = new Map<string, Omit<DropEntry, 'project'>>();
  for (const turn of turns) for (const run of turn.runs) {
    const id = run.project; if (id === null) continue;
    let mood: EntryMood;
    switch (run.state) {
      case 'running': mood = 'running'; break;
      case 'queued': mood = 'waiting'; break;
      case 'review': case 'interrupted': case 'error': mood = 'attention'; break;
      default: mood = 'quiet';
    }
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
