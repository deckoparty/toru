import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { OfficeTurn } from '../lib/officeRuns';
import type { Project } from '../types';
import { listConversations, listDropRows, loadChatOrder, saveChatOrder, type ChatRow, type DropNavPlacement } from '../lib/dropNavigator';
import { agentName, type AgentProfile } from '../lib/persona';
import type { Ask } from './Confirm';
import { DropSettings } from './DropSettings';
import { PersonalAgent } from './PersonalAgent';
import { ChatStateIcon } from './ChatStateIcon';
import { SnowLine } from './SnowLine';
import { ProjectMark } from './ProjectMark';
import { BackIcon, MessageIcon, PlusIcon, CloseIcon, SearchIcon } from './Icons';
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
  target?: string;
  onChoose: (id: string | null, target?: string) => void;
  onNew: () => void;
  onClose: () => void;
  onAsk: (ask: Ask) => void;
}
const controls = 'button:not([disabled]), input:not([disabled]), select:not([disabled])';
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
export function DropNavigator({ profile, home, target, open, blocked, placement, projects, turns, running, current, searchRef, focusRequest, onChoose, onNew, onClose, onAsk }: Props) {
  const [query, setQuery] = useState('');
  const scroller = useRef<HTMLDivElement>(null);
  const scrollAnchor = useRef<ScrollAnchor>({ gap: 0, top: 0 });
  const lastFocusRequest = useRef(0);
  const entries = useMemo(() => listDropRows(projects, turns, running, query), [projects, turns, running, query]);
  const [order, setOrder] = useState(loadChatOrder);
  const chatScroll = useRef<HTMLDivElement>(null);
  const groups = useMemo(() => listConversations(projects, turns, running, query, order), [projects, turns, running, query, order]);
  const chooseChat = (chat: ChatRow) => onChoose(chat.target ? null : chat.project?.id ?? null, chat.target);
  const name = agentName(profile);
  const showAgent = name.normalize().toLowerCase().includes(query.trim().normalize().toLowerCase());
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
  const render = (batch: typeof entries) => batch.map(({project,status}) => <li key={project.id} className="drop-nav-item"
    data-current={project.id === current || undefined}>
    <button type="button" className="drop-nav-row" aria-current={project.id === current || undefined}
      data-drop-id={project.id} title={project.name} onClick={() => onChoose(project.id)}>
      <ProjectMark space={project} size={23} />
      <span className="drop-nav-name">{project.name}</span>
      {status ? <ChatStateIcon status={status} />
        : <time dateTime={project.updatedAt}>{shortWhen(project.updatedAt)}</time>}
    </button>
    <DropSettings project={project} active={isActive} onAsk={onAsk} />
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
          <input ref={searchRef} type="search" aria-label="이름, 방울, 대화 검색" placeholder="검색" value={query}
            onChange={e => {
              scrollAnchor.current = { gap: 0, top: 0 };
              if (scroller.current) scroller.current.scrollTop = 0;
              if (chatScroll.current) chatScroll.current.scrollTop = 0;
              setQuery(e.target.value);
            }}
            onKeyDown={e => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229 || !query.trim()) return;
              e.preventDefault();
              const chat = groups[0]?.rows[0];
              if (entries.length) onChoose(entries[0].project.id);
              else if (showAgent) onChoose(null);
              else if (chat) chooseChat(chat);
            }} />
        </label>
        <button type="button" className="side-pane-close" aria-label="탐색 접기" title="탐색 접기" onClick={onClose}>
          {isOverlay ? <CloseIcon /> : <BackIcon />}
        </button>
      </header>
      {showAgent && <button type="button" className="drop-nav-row nav-agent" aria-current={(home && !target) || undefined} onClick={() => onChoose(null)}>
        <PersonalAgent profile={profile} size="inline" />
        <span className="drop-nav-name">{name}</span>
      </button>}
      <section className="nav-projects" aria-label="방울">
        <h3>방울
          <button type="button" aria-label="새 방울" title="새 방울" aria-haspopup="dialog" onClick={onNew}><PlusIcon /></button>
        </h3>
        <div className="drop-nav-scroll" ref={scroller} onScroll={e => {
          if (open && e.currentTarget.clientHeight) scrollAnchor.current = rememberScroll(e.currentTarget);
        }}>
          {entries.length ? <ul>{render(entries)}</ul> : <p role="status">{query.trim() ? '일치하는 방울이 없어요.' : '아직 방울이 없어요.'}</p>}
        </div>
      </section>
      <section className="nav-chats" aria-label="대화">
        <SnowLine />
        <h3>대화
          <select aria-label="대화 정렬" value={order} onChange={e => {
            const next = e.target.value === 'spaces' ? 'spaces' : 'priority';
            setOrder(next);
            saveChatOrder(next);
            if (chatScroll.current) chatScroll.current.scrollTop = 0;
          }}>
            <option value="priority">우선순위순</option>
            <option value="spaces">방울별</option>
          </select>
        </h3>
        <div ref={chatScroll} className="drop-nav-scroll">
          {!groups[0]?.rows.length && <p>{query.trim() ? '일치하는 대화가 없어요.' : '아직 대화가 없어요.'}</p>}
          {groups.map(group => <div key={group.key}>
            {group.name && <h4>{group.name}</h4>}
            {group.rows.map(chat => <button key={chat.key} type="button" className="drop-nav-row nav-chat"
              aria-current={(chat.target ? home && target === chat.target : current === chat.project?.id) || undefined}
              title={chat.name + ' · ' + chat.preview} onClick={() => chooseChat(chat)}>
              {chat.project ? <ProjectMark space={chat.project} size={18} /> : <MessageIcon />}
              <strong>{order === 'priority' ? chat.name : chat.preview}</strong>
              <ChatStateIcon status={chat.status} />
              <span>{order === 'priority' ? chat.preview : chat.target ? '메인 대화' : '방울 대화'}</span>
              <time dateTime={chat.at}>{shortWhen(chat.at)}</time>
            </button>)}
          </div>)}
        </div>
      </section>
    </aside>
  </>;
}
