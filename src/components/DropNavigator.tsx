import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { OfficeTurn } from '../lib/officeRuns';
import type { Project } from '../types';
import { listDropRows, type DropNavPlacement } from '../lib/dropNavigator';
import { NewDropAction } from './NewDropAction';
import { ProjectMark } from './ProjectMark';
import { BackIcon, ChevronIcon, CloseIcon, SearchIcon } from './Icons';
import './DropNavigator.css';

interface Props {
  open: boolean;
  blocked: boolean;
  placement: DropNavPlacement;
  projects: Project[];
  turns: OfficeTurn[];
  running: string[];
  current: string | null;
  searchRef: RefObject<HTMLInputElement | null>;
  focusRequest: number;
  onChoose: (id: string) => void;
  onNew: () => void;
  onClose: () => void;
  onManage: () => void;
  /** 전체 관리 화면 안에서는 같은 곳으로 돌아가는 걸 감춘다. */
  manage?: boolean;
}
const displayDate = new Intl.DateTimeFormat('ko-KR', { month: 'numeric', day: 'numeric' });
const displayTime = new Intl.DateTimeFormat('ko-KR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const controls = 'button:not([disabled]), input:not([disabled])';
type ScrollAnchor = { id?: string; gap: number; top: number };

function rememberScroll(el: HTMLDivElement): ScrollAnchor {
  const edge = el.getBoundingClientRect().top;
  const rows = el.querySelectorAll<HTMLButtonElement>('[data-drop-id]');
  let lo = 0, hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (rows[mid].getBoundingClientRect().bottom <= edge) lo = mid + 1;
    else hi = mid;
  }
  const row = rows[lo];
  return { id: row?.dataset.dropId, gap: row ? row.getBoundingClientRect().top - edge : 0, top: el.scrollTop };
}
function restoreScroll(el: HTMLDivElement, anchor: ScrollAnchor) {
  const row = anchor.id && el.querySelector<HTMLElement>('[data-drop-id="' + CSS.escape(anchor.id) + '"]');
  el.scrollTop = row
    ? el.scrollTop + row.getBoundingClientRect().top - el.getBoundingClientRect().top - anchor.gap
    : anchor.top;
}
const when = (str: string) => {
  const at = new Date(str), today = new Date();
  if (!Number.isFinite(at.getTime())) return '';
  return (today.toDateString() === at.toDateString() ? displayTime : displayDate).format(at);
};

export function DropNavigator({ open, blocked, placement, projects, turns, running, current, searchRef, focusRequest, onChoose, onNew, onClose, onManage, manage = true }: Props) {
  const [query, setQuery] = useState('');
  const scroller = useRef<HTMLDivElement>(null);
  const scrollAnchor = useRef<ScrollAnchor>({ gap: 0, top: 0 });
  const lastFocusRequest = useRef(0);
  const entries = useMemo(() => listDropRows(projects, turns, running, query), [projects, turns, running, query]);
  const active = entries.filter(entry => entry.mood !== 'quiet');
  const recent = entries.filter(entry => entry.mood === 'quiet');
  const isOverlay = placement === 'overlay';
  const isActive = open && !blocked;
  useLayoutEffect(() => {
    if (!open || !scroller.current) return;
    restoreScroll(scroller.current, scrollAnchor.current);
  }, [open, placement]);
  useLayoutEffect(() => {
    if (!isActive || lastFocusRequest.current === focusRequest) return;
    lastFocusRequest.current = focusRequest;
    searchRef.current?.focus({ preventScroll: true });
  }, [focusRequest, isActive, searchRef]);
  const render = (batch: typeof entries) => batch.map(({project,mood,status}) => <li key={project.id}>
    <button type="button" className="drop-nav-row" aria-current={project.id === current || undefined}
      data-drop-id={project.id} title={project.name} onClick={() => onChoose(project.id)}>
      <ProjectMark space={project} size={23} />
      <span className="drop-nav-name">{project.name}</span>
      {status ? <small className="drop-nav-status" data-mood={mood}>{status}</small>
        : <time dateTime={project.updatedAt}>{when(project.updatedAt)}</time>}
    </button>
  </li>);
  return <>
    <div className="drop-nav-backdrop" data-open={isActive && isOverlay || undefined} aria-hidden="true" onClick={onClose} />
    <aside className="drop-navigator" id="drop-navigator" data-placement={placement} data-open={open || undefined}
      role={isOverlay ? 'dialog' : undefined} aria-modal={isOverlay && isActive || undefined}
      aria-label="방울" aria-hidden={!isActive || undefined} inert={!isActive || undefined}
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
        <h2 className="drop-nav-title" data-tauri-drag-region>방울</h2>
        <NewDropAction onClick={onNew} />
        <button type="button" className="drop-nav-close" aria-label={isOverlay ? '방울 패널 닫기' : '방울 패널 접기'}
          title={isOverlay ? '방울 패널 닫기' : '방울 패널 접기'} onClick={onClose}>{isOverlay ? <CloseIcon /> : <BackIcon />}</button>
      </header>
      <label className="drop-nav-search">
        <SearchIcon />
        <input ref={searchRef} type="search" aria-label="방울 이름 검색" placeholder="방울 검색" value={query}
          onChange={e => { scrollAnchor.current = { gap: 0, top: 0 }; if (scroller.current) scroller.current.scrollTop = 0; setQuery(e.target.value); }}
          onKeyDown={e => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229 || !query.trim()) return;
            const first = active[0] ?? recent[0];
            if (first) { e.preventDefault(); onChoose(first.project.id); }
          }} />
      </label>
      <div className="drop-nav-scroll" ref={scroller} onScroll={e => {
        if (open && e.currentTarget.clientHeight) scrollAnchor.current = rememberScroll(e.currentTarget);
      }}>
        {!entries.length && <p role="status">{query.trim() ? '일치하는 방울이 없어요.' : '아직 방울이 없어요.'}</p>}
        {!!active.length && <section aria-labelledby="drop-nav-active">
          <h3 id="drop-nav-active">진행 중</h3><ul>{render(active)}</ul>
        </section>}
        {!!recent.length && <section aria-labelledby="drop-nav-recent">
          <h3 id="drop-nav-recent">{query.trim() ? '검색 결과' : '최근'}</h3><ul>{render(recent)}</ul>
        </section>}
      </div>
      {manage && <footer><button type="button" className="drop-nav-manage" onClick={onManage}>모두 보기<ChevronIcon /></button></footer>}
    </aside>
  </>;
}
