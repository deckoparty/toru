import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { OfficeTurn } from '../lib/officeRuns';
import type { Project } from '../types';
import { listConversations, listDropRows, type DropNavPlacement } from '../lib/dropNavigator';
import { agentName, type AgentProfile } from '../lib/persona';
import { PersonalAgent } from './PersonalAgent';
import { ProjectMark } from './ProjectMark';
import { BackIcon, ChevronIcon, MessageIcon, PlusIcon, CloseIcon, SearchIcon } from './Icons';
import { shortWhen } from '../lib/when';
import './SidePane.css';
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
  profile: AgentProfile;
  home: boolean;
  onChoose: (id: string | null) => void;
  onNew: () => void;
  onClose: () => void;
  onManage: () => void;
  /** 전체 관리 화면 안에서는 같은 곳으로 돌아가는 걸 감춘다. */
  manage?: boolean;
}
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
export function DropNavigator({ profile, home, open, blocked, placement, projects, turns, running, current, searchRef, focusRequest, onChoose, onNew, onClose, onManage, manage = true }: Props) {
  const [query, setQuery] = useState('');
  const scroller = useRef<HTMLDivElement>(null);
  const scrollAnchor = useRef<ScrollAnchor>({ gap: 0, top: 0 });
  const lastFocusRequest = useRef(0);
  const entries = useMemo(() => listDropRows(projects, turns, running, query), [projects, turns, running, query]);
  const chats = useMemo(() => listConversations(projects, turns, running, query), [projects, turns, running, query]);
  const name = agentName(profile);
  const showAgent = name.normalize().toLowerCase().includes(query.trim().normalize().toLowerCase());
  const latest = turns.at(-1);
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
        : <time dateTime={project.updatedAt}>{shortWhen(project.updatedAt)}</time>}
    </button>
  </li>);
  return <>
    <div className="side-pane-backdrop" data-open={isActive && isOverlay || undefined} aria-hidden="true" onClick={onClose} />
    <aside className="side-pane drop-navigator" id="drop-navigator" data-placement={placement} data-open={open || undefined}
      role={isOverlay ? 'dialog' : undefined} aria-modal={isOverlay && isActive || undefined}
      aria-label="탐색" aria-hidden={!isActive || undefined} inert={!isActive || undefined}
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
        <label className="drop-nav-search">
          <SearchIcon />
          <input ref={searchRef} type="search" aria-label="에이전트, 방울, 대화 검색" placeholder="검색" value={query}
            onChange={e => { scrollAnchor.current = { gap: 0, top: 0 }; if (scroller.current) scroller.current.scrollTop = 0; setQuery(e.target.value); }}
            onKeyDown={e => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229 || !query.trim()) return;
              const first = entries[0]?.project.id ?? chats[0]?.id;
              if (first !== undefined || showAgent) { e.preventDefault(); onChoose(first ?? null); }
            }} />
        </label>
        <button type="button" className="side-pane-close" aria-label="탐색 접기" title="탐색 접기" onClick={onClose}>
          {isOverlay ? <CloseIcon /> : <BackIcon />}
        </button>
      </header>
      {showAgent && <section aria-label="에이전트">
        <h3>에이전트</h3>
        <button type="button" className="drop-nav-row nav-agent" aria-current={(home && !latest) || undefined} onClick={() => onChoose(null)}>
          <PersonalAgent profile={profile} size="inline" />
          <span className="nav-copy"><strong>{name}</strong><span>{latest?.runs.some(run => run.state === 'running') ? '작업 중' : '메인 에이전트'}</span></span>
          {latest && <time dateTime={latest.at}>{shortWhen(latest.at)}</time>}
        </button>
      </section>}
      <section className="nav-projects" aria-label="방울">
        <h3>방울
          {manage && <button type="button" title="모두 보기" aria-label="모든 방울 보기" onClick={onManage}><ChevronIcon /></button>}
          <button type="button" aria-label="새 방울" title="새 방울" aria-haspopup="dialog" onClick={onNew}><PlusIcon /></button>
        </h3>
        <div className="drop-nav-scroll" ref={scroller} onScroll={e => {
          if (open && e.currentTarget.clientHeight) scrollAnchor.current = rememberScroll(e.currentTarget);
        }}>
          {entries.length ? <ul>{render(entries)}</ul> : <p role="status">{query.trim() ? '일치하는 방울이 없어요.' : '아직 방울이 없어요.'}</p>}
        </div>
      </section>
      <section className="nav-chats" aria-label="대화">
        <h3>대화</h3>
        <div className="drop-nav-scroll">
          {!chats.length && <p>{query.trim() ? '일치하는 대화가 없어요.' : '아직 대화가 없어요.'}</p>}
          {chats.map(chat => <button key={chat.id ?? 'main-chat'} type="button" className="drop-nav-row nav-chat"
            aria-current={(chat.id === null ? home : chat.id === current) || undefined} onClick={() => onChoose(chat.id)}>
            <MessageIcon />
            <span className="nav-copy"><strong>{chat.name}</strong><span>{chat.preview}</span></span>
            <time dateTime={chat.at}>{shortWhen(chat.at)}</time>
          </button>)}
        </div>
      </section>
    </aside>
  </>;
}
