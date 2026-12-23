import { BookOpenIcon, CalendarClockIcon } from './Icons';

export function MailIcon() {
  return <svg width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.7" aria-hidden="true">
    <rect x="2.5" y="4.5" width="19" height="15" rx="3" />
    <path d="m3.5 6 7.3 6a2 2 0 0 0 2.4 0l7.3-6" />
  </svg>;
}

/** 활동 막대에 올라가는 페이지. 각 페이지는 메인 화면을 갈아 끼운다. */
export const pages = [
  { id: 'mail', label: '메일', Icon: MailIcon, rail: 'primary' },
  { id: 'automations', label: '자동화', Icon: CalendarClockIcon, rail: 'more' },
  { id: 'skills', label: '스킬', Icon: BookOpenIcon, rail: 'more' },
] as const;
export type PageId = (typeof pages)[number]['id'];
/** 자주 쓰는 도구는 막대에 바로 놓고, 나머지는 그룹 끝의 ‘더 보기’에 둔다. */
export const primaryPages = pages.filter(page => page.rail === 'primary');
export const morePages = pages.filter(page => page.rail === 'more');
