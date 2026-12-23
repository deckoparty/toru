/** 활동 막대에 올라가는 도구. 각 도구는 메인 화면을 갈아 끼우는 화면이다. */
export const tools = [{ id: 'mail', label: '메일', Icon: MailIcon }] as const;
export type ToolId = (typeof tools)[number]['id'];

export function MailIcon() {
  return <svg width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.7" aria-hidden="true">
    <rect x="2.5" y="4.5" width="19" height="15" rx="3" />
    <path d="m3.5 6 7.3 6a2 2 0 0 0 2.4 0l7.3-6" />
  </svg>;
}
