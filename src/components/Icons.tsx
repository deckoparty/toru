import type { ReactNode } from 'react';

/** 선 아이콘: 글자색(currentColor)을 따라가서 테마와 색감이 맞는다. */
const svg = (d: ReactNode) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
);

export const PlusIcon = () => svg(<path d="M12 5v14M5 12h14" />);
export const TrashIcon = () => svg(<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />);
export const FolderIcon = () => svg(<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />);

export function IconButton({ label, onClick, danger, children }: { label: string; onClick: () => void; danger?: boolean; children: ReactNode }) {
  return (
    <button type="button" className={`iconbtn ${danger ? 'danger' : ''}`} title={label} aria-label={label} onClick={onClick}>
      {children}
    </button>
  );
}
export const FolderLinkIcon = () => svg(<><path d="M4 7.1a2 2 0 0 1 2-2h4l1.8 2.15H18a2 2 0 0 1 2 2v7.65a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" fill="currentColor" fillOpacity=".13" /><path d="M10.35 13.1h4.9m-2.15-2.05 2.15 2.05-2.15 2.05" /></>);
export const SpaceListIcon = () => svg(<><circle cx="9.5" cy="12.5" r="5.8" /><path d="M16 5a6 6 0 0 1 3.8 10.1M6.9 11.2a2.9 2.9 0 0 1 1.4-1.4" /></>);
export const ListIcon = () => svg(<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />);
export const BackIcon = () => svg(<path d="M15 5l-7 7 7 7" />);
export const ChevronIcon = () => svg(<path d="M9 5l7 7-7 7" />);
export const ClipIcon = () => svg(<path d="M20 11.5l-8 8a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8" />);
export const ResizeIcon = ({ expanded }: { expanded: boolean }) => svg(<path d={expanded
  ? 'M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5'
  : 'M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5'} />);
export const CloseIcon = () => svg(<path d="M6 6l12 12M18 6L6 18" />);
export const GearIcon = () => svg(<><path d="m9.8 3.2-.5 2-1.6.9-2-.6-1.9 3.3 1.5 1.4v1.8l-1.5 1.4 1.9 3.3 2-.6 1.6.9.5 2h3.8l.5-2 1.6-.9 2 .6 1.9-3.3-1.5-1.4v-1.8l1.5-1.4-1.9-3.3-2 .6-1.6-.9-.5-2Z" transform="translate(.3 .9)" /><circle cx="12" cy="12" r="2.6" /></>);
export const RefreshIcon = () => svg(<path d="M20 12a8 8 0 1 1-2.6-5.9M20 4v5h-5" />);
export const SearchIcon = () => svg(<><circle cx="10.5" cy="10.5" r="6.8" /><path d="m16 16 5 5" /></>);
export const HistoryIcon = () => svg(<path d="M3 10a9 9 0 1 1 2 8M3 4v6h6m3-3v5l3.5 2" />);
export const ScreenIcon = () => svg(<><rect x="2" y="4" width="20" height="14" rx="2.4" /><path d="M8 21h8m-4-3v3" /></>);
export const MessageIcon = () => svg(<path d="M19 4a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-6 4V6a2 2 0 0 1 2-2Z" />);
export const ShieldIcon = () => svg(<path d="M12 2 4 5v6q0 7 8 11 8-4 8-11V5ZM8.8 11.7l2.2 2.2 4.5-4.8" />);
export const StopIcon = () => svg(<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none" />);
export const MoreIcon = () => svg(<path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="2.7" />);
export const PanelIcon = () => svg(<><rect x="2.5" y="4" width="19" height="16" rx="2.5" /><path d="M9.5 4v16" /></>);
export const BellIcon = () => svg(<><path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2.5h-15L6 16Z" /><path d="M10 21a2.2 2.2 0 0 0 4 0" /></>);
/** 자동화: 시각에 저절로 돌아가는 일. 달력·시계는 ‘일정’으로 읽혀 번개를 쓴다. */
export const ZapIcon = () => svg(<path d="M13 2.5 3.5 14h9l-1 7.5L21 10h-9l1-7.5z" />);
export const CupIcon = () => svg(<><path d="M4 9h13v5a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6z" /><path d="M17 10h1.5a2.5 2.5 0 0 1 0 5H17M8 3v3m5-3v3" /></>);
/** 탐색: 방울과 대화를 둘러보는 나침반. */
export const CompassIcon = () => svg(<><circle cx="12" cy="12" r="9.2" /><path d="m16.2 7.8-2.1 6.3-6.3 2.1 2.1-6.3z" /></>);
export const BookOpenIcon = () => svg(<><path d="M12 6.5C10.5 5 8.5 4.5 4 4.5v14c4.5 0 6.5.5 8 2 1.5-1.5 3.5-2 8-2v-14c-4.5 0-6.5.5-8 2Z" /><path d="M12 6.5v14" /></>);
export const CheckCheckIcon = () => svg(<><path d="M18 6 7 17l-5-5" /><path d="m22 10-7.5 7.5L13 16" /></>);
export const DotIcon = () => svg(<circle cx="12" cy="12" r="4.5" fill="currentColor" stroke="none" />);
