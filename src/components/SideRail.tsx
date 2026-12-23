import type { RefObject } from 'react';
import type { SidePanelId, SidePanelPlacement } from '../lib/dropNavigator';
import { BellIcon } from './Icons';
import { pages, type PageId } from './pages';
import { ToolbarIcon } from './ToolbarIcon';
import './SideRail.css';

interface Props {
  panel: SidePanelId | null;
  placement: SidePanelPlacement;
  unread: number;
  dropsRef: RefObject<HTMLButtonElement | null>;
  onPanel: (id: SidePanelId) => void;
  page?: PageId;
  onPage: (id: PageId) => void;
  onSettings: () => void;
}

/** 가장 왼쪽 활동 막대: 탐색·알림 패널, 페이지(도구), 맨 아래 설정. 빈 머리글 없이 첫 아이콘부터 시작한다. */
export function SideRail({ panel, placement, unread, dropsRef, onPanel, page, onPage, onSettings }: Props) {
  const popup = placement === 'overlay';
  return <nav className="side-rail" aria-label="또르 메뉴">
    <button ref={dropsRef} type="button" className="activity-item" title="탐색" aria-label="탐색"
      aria-expanded={panel === 'drops'} aria-controls="drop-navigator" aria-haspopup={popup ? 'dialog' : undefined}
      aria-keyshortcuts="Meta+k Control+k" onClick={() => onPanel('drops')}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
        <path d="m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5" />
      </svg></button>
    <button type="button" className="activity-item" title="알림" aria-label="알림" aria-expanded={panel === 'alerts'}
      aria-controls="alert-center" aria-haspopup={popup ? 'dialog' : undefined} onClick={() => onPanel('alerts')}>
      <BellIcon />{unread > 0 && <span className="activity-dot" aria-hidden="true" />}
      <span className="activity-sr">{unread > 0 ? `새 알림 ${unread}개` : ''}</span>
    </button>
    {pages.map(({ id, label, Icon }) => <button key={id} type="button" className="activity-item" data-page={id}
      title={label} aria-label={label} aria-current={page === id ? 'page' : undefined} onClick={() => onPage(id)}><Icon /></button>)}
    <span className="activity-spacer" />
    <button type="button" className="activity-item" title="앱 설정" aria-label="설정" aria-haspopup="dialog" onClick={onSettings}>
      <ToolbarIcon name="settings" /></button>
  </nav>;
}
