import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Project } from '../types';
import type { SidePanelPlacement } from '../lib/dropNavigator';
import type { NoticeMark, NoticeRow } from '../lib/notices';
import { shortWhen } from '../lib/when';
import { ProjectMark } from './ProjectMark';
import { ToolbarIcon } from './ToolbarIcon';
import { BackIcon, CheckCheckIcon, CloseIcon, DotIcon } from './Icons';
import './SidePane.css';
import './AlertCenter.css';

interface Props {
  open: boolean;
  blocked: boolean;
  placement: SidePanelPlacement;
  rows: NoticeRow[];
  projects: Project[];
  onOpen: (row: NoticeRow) => void;
  onMark: (id: string, mark: NoticeMark | null) => void;
  onMarkAll: () => void;
  onClearRead: () => void;
  onClose: () => void;
}
const controls = 'button:not([disabled])';

/** 알림: 기다리는 일과 끝난 작업을 한 목록으로. 안 읽은 것이 위, 읽은 기록은 지우기 전까지 남는다. */
export function AlertCenter({ open, blocked, placement, rows, projects, onOpen, onMark, onMarkAll, onClearRead, onClose }: Props) {
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [clock, setClock] = useState(() => new Date());
  const tools = useRef<HTMLDivElement>(null);
  const isOverlay = placement === 'overlay';
  const isActive = open && !blocked;
  const byId = useMemo(() => new Map(projects.map(p => [p.id, p])), [projects]);
  const unread = rows.filter(n => !n.read).length;
  const unreadNews = rows.some(n => !n.todo && !n.read);
  const anyRead = rows.some(n => n.read);
  const shown = unreadOnly ? rows.filter(n => !n.read) : rows;
  // A drawer is modal: its first control takes focus, since the rail button behind it is inert.
  useLayoutEffect(() => {
    if (!isActive || !isOverlay) return;
    tools.current?.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus({ preventScroll: true });
  }, [isActive, isOverlay]);
  useEffect(() => {
    if (!isActive) return;
    const timer = setInterval(() => setClock(new Date()), 60_000);
    return () => clearInterval(timer);
  }, [isActive]);
  return <><div className="side-pane-backdrop" data-open={isActive && isOverlay || undefined} aria-hidden="true" onClick={onClose} />
    <aside className="side-pane alert-center" id="alert-center" data-placement={placement} data-open={open || undefined}
    role={isOverlay ? 'dialog' : undefined} aria-modal={isOverlay && isActive || undefined}
    aria-label="알림" aria-hidden={!isActive || undefined} inert={!isActive || undefined}
    onKeyDown={e => {
      if (e.defaultPrevented || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); return; }
      if (!isOverlay || e.key !== 'Tab') return;
      const els = [...e.currentTarget.querySelectorAll<HTMLElement>(controls)].filter(x => x.getClientRects().length);
      const first = els[0], last = els.at(-1);
      if (!first || !last) { e.preventDefault(); return; }
      if (e.shiftKey && document.activeElement === first || !e.shiftKey && document.activeElement === last) {
        e.preventDefault(); (e.shiftKey ? last : first).focus();
      }
    }}>
    <header data-tauri-drag-region>
      <h2 className="side-pane-title" data-tauri-drag-region>알림</h2>
      {unread > 0 && <span className="alert-count" aria-label={`읽지 않은 알림 ${unread}개`}>{unread}</span>}
      <button type="button" className="side-pane-close" aria-label={isOverlay ? '알림 패널 닫기' : '알림 패널 접기'}
        title={isOverlay ? '알림 패널 닫기' : '알림 패널 접기'} onClick={onClose}>{isOverlay ? <CloseIcon /> : <BackIcon />}</button>
    </header>
    <div className="alert-tools" role="group" aria-label="알림 표시 방식" ref={tools}>
      <button type="button" className="alert-tool" aria-pressed={unreadOnly} onClick={() => setUnreadOnly(v => !v)}>안 읽음</button>
      <button type="button" className="alert-tool" disabled={!unreadNews} onClick={onMarkAll}>전체 읽음</button>
      <button type="button" className="alert-tool" disabled={!anyRead} onClick={onClearRead}>읽은 기록 지우기</button>
    </div>
    <ul className="alert-list" aria-label="알림 목록">
      {shown.map(n => {
        const project = n.project ? byId.get(n.project) : undefined;
        return <li key={n.id} className="alert-item" data-read={n.read || undefined} data-todo={n.todo || undefined}>
          <button type="button" className="alert-row" title={n.line} onClick={() => onOpen(n)}>
            <span className="alert-mark">{project ? <ProjectMark space={project} size={22} /> : <ToolbarIcon name="drop" />}</span>
            <span className="alert-body">
              <span className="alert-head"><span className="alert-title">{project?.name ?? '일반 대화'}</span><time dateTime={n.at}>{shortWhen(n.at, clock)}</time></span>
              <span className="alert-line">{n.title} · {n.line}</span>
            </span>
          </button>
          {!n.todo && <span className="alert-actions">
            <button type="button" className="iconbtn" aria-label={n.read ? '읽지 않음으로' : '읽음으로'} title={n.read ? '읽지 않음으로' : '읽음으로'}
              onClick={() => onMark(n.id, n.read ? null : 'read')}>{n.read ? <DotIcon /> : <CheckCheckIcon />}</button>
            {n.read && <button type="button" className="iconbtn" aria-label="지우기" title="지우기" onClick={() => onMark(n.id, 'cleared')}><CloseIcon /></button>}
          </span>}
        </li>;
      })}
    </ul>
    {!shown.length && <div className="alert-empty" role="status">
      <CheckCheckIcon />
      <b>{unreadOnly && rows.length ? '안 읽은 알림이 없어요' : '알림이 없어요'}</b>
      {unreadOnly && rows.length
        ? <button type="button" onClick={() => setUnreadOnly(false)}>읽은 기록 보기</button>
        : <small>기다리는 일과 끝난 작업이 여기에 나타나요. 진행 중인 작업은 방울 목록에서 보여요.</small>}
    </div>}
  </aside></>;
}
