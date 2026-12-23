import type { OfficeData } from '../types';

export type NoticeKind = 'ask' | 'review' | 'error' | 'interrupted' | 'done';
export interface Notice {
  id: string;
  kind: NoticeKind;
  /** 방울 id. 일반 대화에서 나온 알림은 null */
  project: string | null;
  title: string;
  line: string;
  at: string;
  /** 직접 처리하기 전까지 남는 알림. 읽음으로 넘기지 않는다 */
  todo: boolean;
}
export type NoticeRow = Notice & { read: boolean };
export type NoticeMark = 'read' | 'cleared';
export type NoticeMarks = Readonly<Record<string, NoticeMark>>;

const titles: Record<NoticeKind, string> = {
  ask: '입력 필요', review: '실행 전 검토', error: '실행 실패', interrupted: '복구 대기', done: '작업 완료',
};
const attention = new Set(['review', 'error', 'interrupted', 'done']);

/**
 * 기다리는 일과 끝난 일만 모은다. 진행 중·대기 중인 작업은 방울 목록이 보여 주므로 여기 두지 않는다.
 * 안 읽은 것이 위, 그 안에서 최신순이다. 지운(cleared) 기록은 나오지 않는다.
 */
export function listNotices(data: OfficeData, marks: NoticeMarks = {}): NoticeRow[] {
  const rows: Notice[] = [];
  const known = new Set(data.projects.map(p => p.id));
  for (const p of data.projects) {
    if (p.ask?.length) rows.push({ id: `ask:${p.id}`, kind: 'ask', project: p.id, title: titles.ask,
      line: p.ask.map(f => f.label).join(', '), at: p.updatedAt, todo: true });
  }
  for (const turn of data.office ?? []) for (const run of turn.runs) {
    if (!attention.has(run.state)) continue;
    if (run.project !== null && !known.has(run.project)) continue; // 지워진 방울의 기록
    if (run.project === null && run.state === 'done') continue; // 일반 답변은 메인 대화에 이미 보인다
    rows.push({ id: `run:${run.id}`, kind: run.state as NoticeKind, project: run.project, title: titles[run.state as NoticeKind],
      line: run.request || run.title, at: run.at, todo: run.state !== 'done' });
  }
  return rows.filter(n => marks[n.id] !== 'cleared')
    .map(n => ({ ...n, read: marks[n.id] === 'read' }))
    .sort((a, b) => Number(a.read) - Number(b.read) || b.at.localeCompare(a.at));
}

export function unreadNotices(rows: readonly NoticeRow[]): number {
  return rows.filter(n => !n.read).length;
}

const marksKey = 'toru-notice-marks';
export function loadNoticeMarks(): NoticeMarks {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(marksKey) ?? '{}');
    const out: Record<string, NoticeMark> = {};
    if (raw && typeof raw === 'object') for (const [id, mark] of Object.entries(raw)) {
      if (mark === 'read' || mark === 'cleared') out[id] = mark;
    }
    return out;
  } catch { return {}; }
}
export function saveNoticeMarks(marks: NoticeMarks) {
  try { localStorage.setItem(marksKey, JSON.stringify(marks)); } catch { /* 이 창에서만 유지된다 */ }
}
