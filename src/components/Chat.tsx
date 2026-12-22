import { pulseColors } from '../lib/pulseColor';
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { projectBrowser, selectTab, useBrowsers } from '../lib/browser';
import { useStore } from '../store';
import type { Project, SavedChat } from '../types';
import { conversationEngine, providerName } from '../lib/providers';
import { EnginePicker } from './EngineSettings';
import { inTauri, saveAttachment } from '../lib/bridge';
import { ChevronIcon, CloseIcon, HistoryIcon, PlusIcon, ScreenIcon, TrashIcon } from './Icons';
import { Composer, type Attachment } from './Composer';
import { ConversationAnswer, ConversationLatest, ConversationPresence, ConversationScope, ConversationUser, atNewest, draftPrompt, welcomePrompt } from './ConversationParts';
import { getConversationPosition, rememberConversationPosition, syncConversationFade } from './conversationScroll';
import { Confirm } from './Confirm';
import { DesignCard } from './DesignReview';
import { readDesignComparison, type DesignTarget } from '../lib/designComparison';
import { Popover } from './Popover';
import { clearDraft, currentDraftId, draftId, readDraft, updateDraft, useDraft } from './chatDrafts';
import { failureReply, lastInterruption } from './chatStatus';
import './Chat.css';

const when = (iso: string) => new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const MAX_FILES = 10;
const MAX_BYTES = 25 * 1024 * 1024;

function ChatList({ project, anchor, close, remove, select, busy }: {
  project: Project; anchor: HTMLElement; close: () => void; remove: (chat: SavedChat) => void; select: (id: string) => void; busy: boolean;
}) {
  const [query, setQuery] = useState('');
  const current = project.messages[0]?.text;
  const past = project.history ?? [];
  const matches = past.filter(c => c.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const title = (busy ? '작업이 끝나면 바꿀 수 있어요' : undefined);
  return (
    <Popover anchor={anchor} onClose={close} align="right">
      <div className="chatlist" aria-label="대화 목록" role="group">
        {past.length > 4 && <input type="search" aria-label="대화 제목 검색" placeholder="대화 제목 검색" autoFocus
          value={query} onChange={e => setQuery(e.target.value)} />}
        {current && !query.trim() && (
          <div className="chatrow cur" aria-current="true">
            <span className="ct">{current.slice(0, 60)}</span>
            <small>현재 대화 · 메시지 {project.messages.length}개</small>
          </div>
        )}
        {matches.map(c => {
          const draft = readDraft(draftId(project.id, c.messages[0]?.id));
          return (
            <div key={c.id} className="chatrow">
              <button className="pick" disabled={busy} title={title} onClick={() => select(c.id)}>
                <span className="ct">{c.title}</span>
                <small>{when(c.messages.at(-1)?.at || c.updatedAt)} · {draft.text || draft.pending.length ? '초안 있음' : '메시지 ' + c.messages.length + '개'}</small>
              </button>
              <button className="iconbtn danger" aria-label={c.title + ' 대화 삭제'} disabled={busy} title={title ?? '대화 삭제'}
                onClick={() => remove(c)}><TrashIcon /></button>
            </div>
          );
        })}
        {!current && !past.length && <p className="none">아직 대화가 없습니다.</p>}
        {query.trim() && !matches.length && <p className="none">검색 결과가 없습니다.</p>}
        {busy && !!past.length && <p className="none">{title}</p>}
      </div>
    </Popover>
  );
}

interface ChatProps {
  project: Project;
  stageOpen: boolean;
  focusOnOpen?: boolean;
  stageToggleRef: RefObject<HTMLButtonElement | null>;
  onStageToggle: () => void;
  onCompare: (target: DesignTarget, trigger: HTMLElement) => void;
  onPersona: () => void;
  onEngineOverlay?: (open: boolean) => void;
  onEngineSettings?: () => void;
}

export function Chat(props: ChatProps) {
  return <Conversation key={props.project.id} {...props} />;
}

function Conversation({ project, stageOpen, focusOnOpen, stageToggleRef, onStageToggle, onPersona, onEngineOverlay, onEngineSettings, onCompare }: ChatProps) {
  const { send, stop, running, settings, newChat, openChat, deleteChat, browserLogins, focusBrowser, cancelBrowserLogin } = useStore();
  const id = currentDraftId(project);
  const { text, pending, sending, notice } = useDraft(id);
  const [list, setList] = useState(false);
  const [removing, setRemoving] = useState<SavedChat | null>(null);
  const [over, setOver] = useState(false);
  const [stopping, setStopping] = useState(false);
  const listBtn = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const focusedOnCreate = useRef(false);
  useEffect(() => {
    if (!focusOnOpen || focusedOnCreate.current) return;
    // Wait until the creation modal has restored its trigger/removed inert.
    const raf = requestAnimationFrame(() => {
      if (!field.current || field.current.closest('[inert], [hidden]')) return;
      field.current.focus({ preventScroll: true });
      focusedOnCreate.current = document.activeElement === field.current;
    });
    return () => cancelAnimationFrame(raf);
  }, [focusOnOpen]);
  const active = running.includes(project.id);
  const busy = active || sending;
  const viewport = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const lastUserSeen = useRef<string | undefined>(undefined);
  const [away, setAway] = useState(false);
  const last = project.messages.at(-1);
  const latest = () => {
    following.current = true;
    setAway(false);
    const el = viewport.current!;
    el.scrollTop = el.scrollHeight;
    syncConversationFade(el);
  };
  const lastUser = project.messages.findLast(m => m.role === 'user');
  useLayoutEffect(() => {
    if (!viewport.current) return;
    const prior = getConversationPosition(id);
    following.current = prior?.follow ?? true;
    setAway(!following.current);
    viewport.current.scrollTop = following.current ? viewport.current.scrollHeight : prior?.top ?? 0;
    syncConversationFade(viewport.current);
    lastUserSeen.current = lastUser?.id;
  }, [id]);
  useLayoutEffect(() => {
    if (lastUserSeen.current !== lastUser?.id) latest();
    lastUserSeen.current = lastUser?.id;
  }, [id, lastUser?.id]);
  useLayoutEffect(() => { if (!active) setStopping(false); }, [active]);
  useLayoutEffect(() => {
    const el = viewport.current!;
    const observer = new ResizeObserver(() => {
      if (following.current && el.clientHeight) el.scrollTop = el.scrollHeight;
      if (el.clientHeight) syncConversationFade(el);
    });
    observer.observe(el);
    observer.observe(el.firstElementChild!);
    return () => observer.disconnect();
  }, []);

  const add = (files: File[]) => {
    const draft = readDraft(id);
    if (draft.sending) return;
    const ok: Attachment[] = [];
    let skipped = '';
    for (const f of files) {
      if (draft.pending.length + ok.length >= MAX_FILES) { skipped = '한 번에 10개까지 첨부할 수 있어요.'; break; }
      if (f.size > MAX_BYTES) { skipped = f.name + ': 25MB를 초과해 제외했어요.'; continue; }
      ok.push({ id: crypto.randomUUID(), file: f });
    }
    updateDraft(id, { notice: skipped, pending: [...draft.pending, ...ok] });
  };
  const submit = async () => {
    const draft = readDraft(id);
    if ((!draft.text.trim() && !draft.pending.length) || active || draft.sending) return;
    const snapshot = useStore.getState();
    const engine = conversationEngine(snapshot.settings.engine, project);
    if (!engine || inTauri && !snapshot.agents[engine]?.installed) {
      updateDraft(id, { notice: engine ? providerName(engine) + ' 설치를 확인해 주세요.' : '입력창에서 모델을 먼저 골라 주세요.' });
      return;
    }
    updateDraft(id, { sending: true, notice: '' });
    try {
      const files: { name: string; path: string }[] = [];
      for (const p of draft.pending) files.push({ name: p.file.name, path: await saveAttachment(project.dir, p.file) });
      const state = useStore.getState();
      const target = state.data.projects.find(p => p.id === project.id);
      if (!target || currentDraftId(target) !== id || state.running.includes(project.id) || conversationEngine(state.settings.engine, target) !== engine) {
        if (readDraft(id).sending) updateDraft(id, { sending: false, notice: '대화나 모델이 바뀌어 전송하지 않았어요. 초안을 확인해 주세요.' });
        return;
      }
      clearDraft(id);
      void send(project.id, draft.text.trim(), { files }).catch(() => updateDraft(id, { text: draft.text, pending: draft.pending, notice: '모델을 확인해 주세요. 초안은 남겨 두었어요.' }));
    } catch (e) {
      if (readDraft(id).sending) updateDraft(id, { sending: false, notice: '파일을 저장하지 못했어요: ' + (e instanceof Error ? e.message : String(e)) });
    }
  };
  const empty = project.messages.length === 0;
  const hero = empty && !stageOpen;
  const count = (project.history?.length ?? 0) + (empty ? 0 : 1);
  const interruption = busy ? undefined : lastInterruption(project);
  const closeList = () => { setList(false); listBtn.current?.focus(); };
  useEffect(() => {
    if (!removing) return;
    const cancel = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setRemoving(null);
      listBtn.current?.focus();
    };
    document.addEventListener('keydown', cancel, true);
    return () => document.removeEventListener('keydown', cancel, true);
  }, [removing]);
  const draftEmpty = !text && !pending.length;
  const recover = () => {
    if (!draftEmpty || !lastUser) return;
    updateDraft(id, { text: interruption === 'stopped' ? '중단한 작업을 이어서 진행해줘.' : lastUser.text });
    field.current?.focus();
  };
  return (
    <section className={`chat office-thread direct-chat${hero ? ' direct-welcome' : ''}${over ? ' dropping' : ''}`} aria-label="대화"
      onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(!sending); } }}
      onDragLeave={e => { if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setOver(false); }}
      onDrop={e => { e.preventDefault(); setOver(false); add([...e.dataTransfer.files]); }}
    >
      <header className="direct-chat-head">
        <button ref={stageToggleRef} type="button" className="office-task-action direct-stage-toggle" aria-expanded={stageOpen}
          aria-label={stageOpen ? '채팅만 보기' : '작업 보기'} onClick={onStageToggle}>
          <ScreenIcon /><span>{stageOpen ? '채팅만 보기' : '작업 보기'}</span>
        </button>
        <span className="panetools">
          <button ref={listBtn} className="iconbtn" aria-label={`대화 목록 (${count})`} aria-expanded={list} title="대화 목록"
            disabled={sending} onClick={() => setList(v => !v)}><HistoryIcon /></button>
          <button className="iconbtn" aria-label="새 대화" title={busy ? '작업이 끝나면 새 대화를 열 수 있어요' : '새 대화'}
            disabled={empty || busy} onClick={() => { newChat(project.id); field.current?.focus(); }}><PlusIcon /></button>
        </span>
      </header>
      {list && listBtn.current && <ChatList project={project} busy={busy} anchor={listBtn.current} close={closeList}
        select={chatId => { openChat(project.id, chatId); closeList(); }}
        remove={chat => { closeList(); setRemoving(chat); }} />}
      {removing && <Confirm ask={{
        message: `‘${removing.title}’ 대화와 작성 중인 초안을 삭제할까요? 이 작업은 되돌릴 수 없어요.`,
        yes: '대화 삭제',
        onYes: () => { if (!busy) deleteChat(project.id, removing.id); },
      }} close={() => { setRemoving(null); listBtn.current?.focus(); }} />}
      <div className="direct-conversation">
      <ConversationPresence profile={settings.persona} mood={active ? 'working' : interruption ? 'attention' : 'rest'}
        hero={hero} status={active ? '작업 중' : interruption ? '확인할 일 있음' : undefined} settings={onPersona} />
      {empty && <h2 className="direct-welcome-title">{welcomePrompt}</h2>}
      <div className="conversation-viewport" hidden={empty}>
      <div id="transcript" className="msgs conversation-reading" ref={viewport} role="log" aria-label="대화 기록" aria-live="polite" aria-relevant="additions"
        onScroll={({ currentTarget: el }) => {
          if (!el.clientHeight) return;
          syncConversationFade(el);
          following.current = atNewest(el);
          rememberConversationPosition(id, el.scrollTop, following.current);
          setAway(!following.current);
        }}>
        <div className="thread">
          {project.messages.map(m => {
            const failure = failureReply(project, m);
            if (m.role === 'user') return <ConversationUser key={m.id} at={m.at} files={m.files}>{m.text}</ConversationUser>;
            const design = !failure && !(active && m === last) ? readDesignComparison(m.design) : undefined;
            return (
              failure ? <p key={m.id} className="office-run-note" role={m === last ? 'alert' : undefined}>{failure}</p>
                : <ConversationAnswer key={m.id} text={m.text} streaming={active && m === last} direct
                  after={design && <DesignCard design={design} onOpen={trigger => onCompare({source:'drop', project:project.id, id:m.id},trigger)} />} />
          ); })}
          {interruption && <div className="chat-interrupted" role="status">
            <span>{interruption === 'stopped' ? '작업을 중지했어요.' : '요청을 완료하지 못했어요.'}</span>
            {draftEmpty && (interruption === 'stopped' || (lastUser && !lastUser.files?.length && !lastUser.text.includes('••••'))) &&
              <button className="office-task-action" onClick={recover}>{interruption === 'stopped' ? '이어서 요청 작성' : '요청 다시 작성'}</button>}
          </div>}
          {!busy && !interruption && last && browserLogins[project.id] === last.id && (
            <div className="suggest" role="group" aria-label="브라우저 로그인">
              <button type="button" className="chip" onClick={() => {
                const scope = projectBrowser(project.id);
                const id = useBrowsers.getState()[scope]?.agentPageId;
                if (id) selectTab(scope, id);
                focusBrowser();
              }}>로그인 화면 보기</button>
              <button type="button" className="chip" onClick={() => cancelBrowserLogin(project.id)}>인계 취소</button>
              <button type="button" className="chip" onClick={() => void send(project.id, '로그인을 마쳤어요. 앱 브라우저의 같은 탭에서 이어서 진행해 주세요.')}>로그인 완료 · 계속</button>
            </div>
          )}
          {!busy && !interruption && project.suggestions.length > 0 && (
            <div className="suggest" role="group" aria-label="추천 요청">
              {project.suggestions.map((s, i) => (
                <button key={i} className="chip" title="이 요청 보내기" onClick={() => void send(project.id, s)}>{s}<ChevronIcon /></button>
              ))}
            </div>
          )}
        </div>
      </div>
      {!empty && away && <ConversationLatest onClick={byKeyboard => {
        latest();
        if (byKeyboard) field.current?.focus({ preventScroll: true });
      }} />}
      </div>
      <div className={'office-compose' + (hero ? ' hero-compose' : '')}>
      {notice && <div className="office-notice" role="alert"><span>{notice}</span>
        <button className="iconbtn" aria-label="알림 닫기" onClick={() => updateDraft(id, { notice: '' })}><CloseIcon /></button></div>}
      <Composer
        fieldRef={field}
        value={text}
        onChange={value => updateDraft(id, { text: value })}
        active={active}
        pulseTone={pulseColors(settings.persona)}
        progress={active ? '응답 작성 중' : undefined}
        stopping={stopping}
        sending={sending}
        placeholder={draftPrompt(empty)}
        scopeControl={<ConversationScope project={project} />}
        provider="모델" providerControl={<EnginePicker project={project} direct onOpen={onEngineOverlay} onSettings={onEngineSettings} />}
        attachments={pending}
        onFiles={add}
        onRemove={fileId => updateDraft(id, { pending: pending.filter(item => item.id !== fileId) })}
        onSend={submit}
        onStop={() => { setStopping(true); stop(project.id); }}
      />
      </div>
      </div>
    </section>
  );
}
