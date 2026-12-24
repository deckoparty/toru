export interface AutomationSchedule {
  kind: 'daily' | 'weekdays' | 'weekly';
  /** weekly: 0(일) ~ 6(토) */
  weekday?: number;
  /** HH:mm, 로컬 시각 */
  time: string;
}

export const WEEKDAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'] as const;
const days = new Set(['일', '월', '화', '수', '목', '금', '토']);

export function scheduleLabel(s: AutomationSchedule): string {
  const cadence = s.kind === 'daily' ? '매일' : s.kind === 'weekdays' ? '주중' : `매주 ${WEEKDAY_NAMES[s.weekday ?? 1]}요일`;
  return `${cadence} ${s.time}`;
}

/** 입력 폼의 요일 이름("월")을 0~6으로. 모르는 값은 월요일로 본다 */
export function weekdayIndex(name: string): number {
  const i = WEEKDAY_NAMES.indexOf(name as typeof WEEKDAY_NAMES[number]);
  return i < 0 || !days.has(name) ? 1 : i;
}

/** 다음 실행 시각(로컬). 지금보다 뒤의 첫 후보를 고른다 */
export function nextRun(s: AutomationSchedule, from: Date): Date {
  const [h, m] = s.time.split(':').map(Number);
  const hour = Number.isInteger(h) ? Math.min(23, Math.max(0, h)) : 9;
  const minute = Number.isInteger(m) ? Math.min(59, Math.max(0, m)) : 0;
  const start = new Date(from);
  start.setSeconds(0, 0);
  for (let ahead = 0; ahead < 8; ahead++) {
    const candidate = new Date(start);
    candidate.setDate(start.getDate() + ahead);
    candidate.setHours(hour, minute, 0, 0);
    if (candidate <= from) continue;
    const day = candidate.getDay();
    if (s.kind === 'weekdays' && (day === 0 || day === 6)) continue;
    if (s.kind === 'weekly' && day !== (s.weekday ?? 1)) continue;
    return candidate;
  }
  return from;
}

/** 지금까지 지난 예정 시각 가운데 가장 가까운 것 */
export function previousRun(s: AutomationSchedule, now: Date): Date | undefined {
  // nextRun 은 주어진 시각보다 뒤를 고르므로, 8일 전부터 따라온다.
  let found: Date | undefined;
  const from = new Date(now);
  from.setDate(from.getDate() - 8);
  for (let next = nextRun(s, from); next <= now && next > (found ?? from); next = nextRun(s, next)) found = next;
  return found;
}

/** 실행 기록 한 줄: 상태와 시각 */
export function lastRunLabel(last: { at: string; state: 'done' | 'error' | 'missed' }, now = new Date()): string {
  const minutes = Math.round((now.getTime() - new Date(last.at).getTime()) / 60_000);
  const when = minutes < 1 ? '방금' : minutes < 60 ? `${minutes}분 전` : minutes < 24 * 60 ? `${Math.floor(minutes / 60)}시간 전` : `${Math.floor(minutes / 60 / 24)}일 전`;
  return `${{ done: '성공', error: '실패', missed: '놓침' }[last.state]} · ${when}`;
}
