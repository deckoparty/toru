import type { SettingsTab } from './Settings';

export function SettingsNavIcon({ section }: { section: SettingsTab }) {
  return <svg className="settings-nav-icon" data-icon={section} width="20" height="20" viewBox="0 0 24 24"
    fill="currentColor" aria-hidden="true" focusable="false">
    {section === 'agent' && <>
      <path d="M12 2.15c1.05 1.4 8.25 7.34 8.25 12.3A7.95 7.95 0 0 1 12 22.2a7.95 7.95 0 0 1-8.25-7.75C3.75 9.5 10.95 3.55 12 2.15Z" />
      <path d="M8.2 13.25h.04m7.52 0h.04m-5.1 3.0a2.13 2.13 0 0 0 2.6 0" fill="none"
        stroke="var(--icon-detail)" strokeLinecap="round" strokeWidth="1.7" />
    </>}
    {section === 'engines' && <>
      <path d="M11.95 2.25a9.75 9.75 0 1 0 .1 19.5 9.75 9.75 0 0 0-.1-19.5Z" />
      <path d="m12.9 6.45-5.35 6.48h3.72l-.33 4.75 5.51-6.86h-3.73l.18-4.37Z" fill="var(--icon-detail)" />
    </>}
    {section === 'mail' && <>
      <rect x="2" y="4.5" width="20" height="15" rx="3" />
      <path d="m4 7 8 6 8-6" fill="none" stroke="var(--icon-detail)" strokeWidth="1.7" />
    </>}
    {section === 'general' && <>
      <rect x="2.4" y="4.55" width="19.2" height="12.85" rx="3.1" />
      <path d="M8.3 21h7.4v-1.5H8.3z" />
      <path d="M5.4 7.3h13.2v6.6H5.4z" fill="var(--icon-detail)" opacity=".82" />
      <path d="M5.4 7.3h5.55v6.6H5.4z" opacity=".34" />
    </>}
    {section === 'store' && <>
      <path d="M3 12.3h18v6.3a2.3 2.3 0 0 1-2.3 2.3H5.3A2.3 2.3 0 0 1 3 18.6z" />
      <path d="M6.3 3.2h11.4l3.3 9.1H3z" opacity=".72" />
      <path d="M7.15 14h9.7a1.9 1.9 0 0 1-1.9 1.9h-5.9a1.9 1.9 0 0 1-1.9-1.9Z" fill="var(--icon-detail)" />
    </>}
  </svg>;
}
