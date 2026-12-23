const time = new Intl.DateTimeFormat('ko-KR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

const day = (at: Date) => `${at.getMonth() + 1}/${at.getDate()}`;

/** 목록 옆 짧은 시각: 방금 · N분 · N시간, 오늘이 아니면 날짜. 더 늦은 시각은 시계로 표시한다 */
export function shortWhen(iso: string, now = new Date()): string {
  const at = new Date(iso);
  if (!Number.isFinite(at.getTime())) return '';
  const minutes = Math.floor((now.getTime() - at.getTime()) / 60_000);
  if (minutes < 0) return time.format(at);
  if (minutes < 1) return '방금';
  if (minutes < 60) return `${minutes}분`;
  if (at.toDateString() === now.toDateString()) return `${Math.floor(minutes / 60)}시간`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (at.toDateString() === yesterday.toDateString()) return '어제';
  return day(at);
}

/** 앞으로 올 시각: 오늘이면 시각, 내일이면 "내일", 아니면 날짜와 시각 */
export function upcomingWhen(at: Date, now = new Date()): string {
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  if (at.toDateString() === now.toDateString()) return time.format(at);
  if (at.toDateString() === tomorrow.toDateString()) return `내일 ${time.format(at)}`;
  return `${day(at)} ${time.format(at)}`;
}
