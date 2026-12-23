import type { RefObject } from 'react';
import type { SidePanelId, SidePanelPlacement } from '../lib/dropNavigator';
import { BellIcon, CompassIcon } from './Icons';
import { pages, type PageId } from './pages';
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
 * 가장 왼쪽 활동 막대. 같은 24 격자 선 아이콘 한 벌로, 위부터 또르 표시(메인 대화로 돌아가기),
 * 탐색·알림(옆 패널), 얇은 구분선, 메일·자동화·스킬(본 화면을 갈아 끼우는 페이지), 맨 아래 설정.
 * 빈 머리글 없이 첫 아이콘부터 시작한다.
 */
export function SideRail({ panel, placement, unread, home, dropsRef, onPanel, onHome, page, onPage, onSettings }: Props) {
  const popup = placement === 'overlay';
  return <nav className="side-rail" aria-label="또르 메뉴">
    <button type="button" className="activity-item activity-home" title="메인 대화" aria-label="메인 대화"
      aria-current={home && !page ? 'page' : undefined} onClick={onHome}><ToolbarIcon name="drop" /></button>
    <button ref={dropsRef} type="button" className="activity-item" title="탐색" aria-label="탐색"
      aria-expanded={panel === 'drops'} aria-controls="drop-navigator" aria-haspopup={popup ? 'dialog' : undefined}
      aria-keyshortcuts="Meta+k Control+k" onClick={() => onPanel('drops')}><CompassIcon /></button>
    <button type="button" className="activity-item" title="알림" aria-label="알림" aria-expanded={panel === 'alerts'}
      aria-controls="alert-center" aria-haspopup={popup ? 'dialog' : undefined} onClick={() => onPanel('alerts')}>
      <BellIcon />{unread > 0 && <span className="activity-dot" aria-hidden="true" />}
      <span className="activity-sr">{unread > 0 ? `새 알림 ${unread}개` : ''}</span>
    </button>
    <span className="activity-rule" aria-hidden="true" />
    {pages.map(({ id, label, Icon }) => <button key={id} type="button" className="activity-item" data-page={id}
      title={label} aria-label={label} aria-current={page === id ? 'page' : undefined} onClick={() => onPage(id)}><Icon /></button>)}
    <span className="activity-spacer" />
    <button type="button" className="activity-item" title="앱 설정" aria-label="설정" aria-haspopup="dialog" onClick={onSettings}>
      <ToolbarIcon name="settings" /></button>
  </nav>;
}
