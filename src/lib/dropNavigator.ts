import { officeStatus, type OfficeTurn } from './officeRuns';
import type { Project } from '../types';

/** 방울과 알림이 같은 자리(활동 막대 옆 열 또는 좁은 창의 서랍)를 나눠 쓴다. */
export const DROP_NAV_DOCK_WIDTH = 1232;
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
export function sidePanelPresentation(wide: boolean, docked: SidePanelId | null, overlay: SidePanelId | null) {
  return { panel: (wide ? docked : overlay) as SidePanelId | null, placement: (wide ? 'dock' : 'overlay') as SidePanelPlacement };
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
