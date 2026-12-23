import { useRef, useState, type RefObject } from 'react';
import type { SidePanelId, SidePanelPlacement } from '../lib/dropNavigator';
import { BellIcon, MoreIcon } from './Icons';
import { morePages, primaryPages, type PageId } from './pages';
import { Popover } from './Popover';
import { ToolbarIcon } from './ToolbarIcon';
import './SideRail.css';

interface Props {
  panel: SidePanelId | null;
  placement: SidePanelPlacement;
  unread: number;
  /** The main conversation is the screen in view. */
  home: boolean;
  dropsRef: RefObject<HTMLButtonElement | null>;
  onPanel: (id: SidePanelId) => void;
  onHome: () => void;
  page?: PageId;
  onPage: (id: PageId) => void;
  onSettings: () => void;
}

/**
 * 가장 왼쪽 활동 막대. 위부터 앱 표시(메인 대화)·대화 탐색·알림·자주 쓰는 도구가 한 묶음이고,
 * 묶음 끝의 ‘더 보기’에 나머지 도구가 들어간다. 맨 아래는 설정이다.
 */
export function SideRail({ panel, placement, unread, home, dropsRef, onPanel, onHome, page, onPage, onSettings }: Props) {
  const popup = placement === 'overlay';
  const moreButton = useRef<HTMLButtonElement>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const inMore = page !== undefined && morePages.some(item => item.id === page);
  return <nav className="side-rail" aria-label="또르 메뉴">
    <button type="button" className="activity-item activity-home" title="메인 대화" aria-label="메인 대화"
      aria-current={home && !page ? 'page' : undefined} onClick={onHome}><ToolbarIcon name="drop" /></button>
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
    {primaryPages.map(({ id, label, Icon }) => <button key={id} type="button" className="activity-item" data-page={id}
      title={label} aria-label={label} aria-current={page === id ? 'page' : undefined} onClick={() => onPage(id)}><Icon /></button>)}
    <button ref={moreButton} type="button" className="activity-item activity-more" title="더 보기" aria-label="더 보기"
      aria-haspopup="menu" aria-expanded={moreOpen} aria-current={inMore ? 'page' : undefined}
      onClick={() => setMoreOpen(open => !open)}><MoreIcon />
      {inMore && !moreOpen && <span className="activity-sr">{morePages.find(item => item.id === page)?.label} 열림</span>}
    </button>
    <span className="activity-spacer" />
    <button type="button" className="activity-item" title="앱 설정" aria-label="설정" aria-haspopup="dialog" onClick={onSettings}>
      <ToolbarIcon name="settings" /></button>
    {moreOpen && moreButton.current && <Popover anchor={moreButton.current} onClose={() => setMoreOpen(false)} minWidth={172} focusWithin floating>
      <div className="rail-more" role="menu" aria-label="더 보기">
        {morePages.map(({ id, label, Icon }) => <button key={id} type="button" role="menuitem" data-popover-focus={page === id || undefined}
          aria-current={page === id ? 'page' : undefined} onClick={() => { moreButton.current?.focus({ preventScroll: true }); onPage(id); setMoreOpen(false); }}>
          <Icon />{label}</button>)}
      </div>
    </Popover>}
  </nav>;
}
