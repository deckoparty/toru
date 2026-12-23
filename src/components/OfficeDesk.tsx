import { mailIntent } from '../lib/mail';
import { createPortal } from 'react-dom';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { OfficeRun, OfficeTurn } from '../lib/officeRuns';
import { GENERAL_SCOPE, officeStatus } from '../lib/officeRuns';
import { pickLiveRun, safeOfficeNote } from '../lib/workPulse';
import type { Project } from '../types';
import { useStore } from '../store';
import { OfficeRoutingCard } from './OfficeRoutingCard';
import { DesignCard, DesignStage } from './DesignReview';
import { designRecord, readDesignComparison, type DesignTarget } from '../lib/designComparison';
import { providerName } from '../lib/providers';
import { EnginePicker } from './EngineSettings';
import { ConversationAnswer, ConversationLatest, ConversationPresence, ConversationUser, atNewest, draftPrompt, welcomePrompt } from './ConversationParts';
import { syncConversationFade } from './conversationScroll';
import { Composer, type Attachment } from './Composer';
import { Popover } from './Popover';
import { Progress } from './Progress';
import { ToolbarIcon } from './ToolbarIcon';
import { BrowserView } from './BrowserView';
import { LeadWorkspace } from './LeadWorkspace';
import { ProjectMark } from './ProjectMark';
import { readSpaceIdentity, type SpaceIdentitySource } from '../lib/spaceIdentity';
import { pulseColors } from '../lib/pulseColor';
import type { AgentMood } from '../lib/persona';
import { BackIcon, ChevronIcon, CloseIcon, FolderLinkIcon, ListIcon, MoreIcon, ResizeIcon, RefreshIcon, ScreenIcon, SearchIcon, ShieldIcon, StopIcon } from './Icons';
import './OfficeDesk.css';

const withoutTurns: OfficeTurn[] = [];

interface Props { jump?: { target?: string }; workspaceHost?: HTMLElement | null; hidden: boolean; overlay: boolean; navigatorPinned?: boolean; onDrops: (source: HTMLElement) => void; onNew: () => void; onPersona: () => void; onEngines: () => void; onMail?: (intent: NonNullable<ReturnType<typeof mailIntent>>) => void }
interface StageFocus { project: string | null; browser?: true; task?: string; direct?: boolean; automatic?: boolean; returnTo?: HTMLElement }

export function OfficeDesk({ jump, workspaceHost, hidden, overlay, navigatorPinned, onDrops, onNew, onPersona, onEngines, onMail }: Props) {
  const data = useStore(s => s.data);
  const turns = data.office ?? withoutTurns;
  const projects = useStore(s => s.data.projects);
  const projectRunning = useStore(s => s.directRunning);
  const byId = useMemo(() => new Map(projects.map(space => [space.id, space])), [projects]);
  const profile = useStore(s => s.settings.persona);
  const [engineOpen, setEngineOpen] = useState(false);
  const { submitOffice, resumeOffice, stopOffice, retrySave, saveError } = useStore();
  const [text, setText] = useState('');
  const [scope, setScope] = useState<string | null>();
  const [error, setError] = useState('');
  const [scopeMenu, setScopeMenu] = useState<HTMLButtonElement | null>(null);
  const [routingMenu,setRoutingMenu] = useState(false);
  const [scopeFilter, setScopeFilter] = useState('');
  const [sending, setSending] = useState(false);
  const [files, setFiles] = useState<Attachment[]>([]);
  const [dragging, setDragging] = useState(false);
  const [stage, setStage] = useState<StageFocus>();
  const [chatOnly, setChatOnly] = useState(false);
  const [designView, setDesignView] = useState<{ target: DesignTarget; trigger: HTMLElement; full?: boolean }>();
  const comparing = designView && designRecord(data,designView.target);
  const [stageList, setStageList] = useState<HTMLButtonElement | null>(null);
  const [taskMenu, setTaskMenu] = useState<{ id: string; anchor: HTMLButtonElement }>();
  const [expanded, setExpanded] = useState(false);
  const [userFollowing, setUserFollowing] = useState(true);
  const field = useRef<HTMLTextAreaElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const stageResize = useRef<HTMLButtonElement>(null);
  const preview = useRef<HTMLElement>(null);
  const thread = useRef<HTMLElement>(null);
  const resizeFrom = useRef<{ panel?: DOMRect; input?: DOMRect } | null>(null);
  const rememberLayout = () => {
    resizeFrom.current = {
      panel: preview.current?.getBoundingClientRect(),
      input: thread.current?.querySelector('.composer')?.getBoundingClientRect(),
    };
  };
  const watchButton = useRef<HTMLButtonElement>(null);
  const moving = useRef(false);
  const suppressed = useRef(new Set<string>());
  const directSuppressed = useRef(new Set<string>());
  const current = stage && projects.find(p => p.id === stage.project);
  const leadStage = stage?.project === null;
  const movingStage = leadStage || !!current;
  const stageVisible = movingStage || !!comparing;
  const empty = !turns.length && !comparing;
  const runs = useMemo(() => turns.flatMap(t => t.runs), [turns]);
  const runningTurns = runs.filter(r => r.state === 'running');
  // A Drop may have been started from its own conversation. Observe that same
  // real execution from home; do not merge its messages into the main thread.
  const directProjects = projectRunning.filter(id => byId.has(id));
  const busy = runningTurns.length > 0 || directProjects.length > 0;
  const hasAttention = turns.some(t => t.runs.some(r => r.state === 'review' || r.state === 'interrupted' || r.state === 'error')
    || t.proposals?.some(p=>p.state==='waiting' || p.state==='reserved'));
  const mood: AgentMood = busy ? 'working' : hasAttention ? 'attention' : 'rest';
  const chosenSpace = scope == null ? undefined : byId.get(scope);
  const chosen = scope === GENERAL_SCOPE ? '일반 대화' : chosenSpace?.name;
  const recent = [...projects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 2);
  const [small, setSmall] = useState(() => matchMedia('(max-width: 855px)').matches);
  const [roomy, setRoomy] = useState(() => matchMedia('(min-width: 960px)').matches);
  useEffect(() => {
    const media = matchMedia('(max-width: 855px)');
    const wide = matchMedia('(min-width: 960px)');
    const update = () => setSmall(media.matches);
    const updateRoom = () => setRoomy(wide.matches);
    update();
    updateRoom();
    media.addEventListener('change', update);
    wide.addEventListener('change', updateRoom);
    return () => { media.removeEventListener('change', update); wide.removeEventListener('change', updateRoom); };
  }, []);

  useEffect(() => {
    if (hidden) {
      setScopeMenu(null);
      setRoutingMenu(false);
      setEngineOpen(false);
      setTaskMenu(undefined);
      setStage(undefined);
      setDesignView(undefined);
      setStageList(null);
      setExpanded(false);
    }
  }, [hidden]);

  useEffect(() => { if (designView && !comparing) setDesignView(undefined); }, [designView, comparing]);

  useEffect(() => {
    if (stage?.automatic && small) { setStage(undefined); setStageList(null); return; }
    for (const id of directSuppressed.current) if (!directProjects.includes(id)) directSuppressed.current.delete(id);
    if (stage || comparing || chatOnly || !roomy || small || hidden || overlay || scopeMenu || engineOpen || taskMenu || routingMenu) return;
    const live = pickLiveRun(turns, new Set(byId.keys()), suppressed.current);
    if (live?.project) setStage({ task: live.id, project: live.project, automatic: true });
    else {
      const drop = directProjects.find(id => !directSuppressed.current.has(id));
      if (drop) setStage({ project:drop, direct:true, automatic:true });
    }
    // Automatic split never focuses or remounts the composer. Only opting in to
    // a stage on a narrow screen changes focus.
  }, [stage, roomy, small, hidden, overlay, scopeMenu, engineOpen, taskMenu, turns, byId, projectRunning, comparing, chatOnly, routingMenu]);
  useEffect(() => {
    if (hidden || !matchMedia('(pointer: fine)').matches) return;
    const frame = requestAnimationFrame(() => {
      if (document.activeElement === document.body && !document.querySelector('.shell-modal')) field.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [hidden]);

  const pip = movingStage && !comparing && !expanded;
  const canvas = leadStage && !stage?.browser && !comparing && !projects.length;
  const focusBrowser = useStore(s => s.browserFocus);
  const previousBrowser = useRef(focusBrowser);
  useLayoutEffect(() => {
    if (previousBrowser.current === focusBrowser) return;
    previousBrowser.current = focusBrowser;
    if (hidden || comparing) return;
    setStageList(null);
    setChatOnly(false);
    setStage({ project: null, browser: true, returnTo: watchButton.current ?? undefined });
    setExpanded(true);
  }, [focusBrowser, hidden, comparing]);
  useLayoutEffect(() => {
    const from = resizeFrom.current;
    resizeFrom.current = null;
    if (!profile.motion || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const animations: Animation[] = [];
    const timing = { duration: expanded ? 420 : 340, easing: 'cubic-bezier(.32, .08, .18, 1)' };
    const panel = preview.current;
    if (panel && movingStage) {
      const to = panel.getBoundingClientRect();
      const box = from?.panel;
      if (box && to.width && to.height) {
        animations.push(panel.animate([
          { transform: `translate(${box.right - to.right}px, ${box.top - to.top}px) scale(${box.width / to.width}, ${box.height / to.height})` },
          { transform: 'none' },
        ], timing));
      } else if (!expanded) {
        animations.push(panel.animate([
          { transform: 'translateY(-6px) scale(.9)', opacity: 0 },
          { transform: 'none', opacity: 1 },
        ], { ...timing, duration: 240 }));
      }
    }
    // Move the clipping viewport with the input, so the composer stays visible throughout.
    const chat = thread.current;
    const input = chat?.querySelector('.composer');
    const box = from?.input;
    if (chat && input && box?.width && box.height) {
      const to = input.getBoundingClientRect();
      if (to.width && to.height) {
        const dx = box.left - to.left + (box.width - to.width) / 2;
        const dy = box.top - to.top + (box.height - to.height) / 2;
        // Include the controls above the field, anchored to the field's center.
        const compose = input.closest('.office-compose')!;
        const bounds = compose.getBoundingClientRect();
        const origin = `${to.left - bounds.left + to.width / 2}px ${to.top - bounds.top + to.height / 2}px`;
        animations.push(chat.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], timing));
        const scale = compose.animate([
          { transformOrigin: origin, transform: `scale(${box.width / to.width}, ${box.height / to.height})` },
          { transformOrigin: origin, transform: 'none' },
        ], timing);
        animations.push(scale);
        chat.classList.add('resizing');
        scale.onfinish = () => chat.classList.remove('resizing');
      }
    }
    return () => {
      chat?.classList.remove('resizing');
      animations.forEach(a => a.cancel());
    };
  }, [expanded, movingStage, profile.motion]);
  useLayoutEffect(() => {
    if (!userFollowing || !scroll.current || !content.current || hidden) return;
    const el = scroll.current;
    const follow = () => { el.scrollTo({ top: el.scrollHeight }); syncConversationFade(el); };
    follow();
    const ro = new ResizeObserver(follow);
    ro.observe(content.current);
    return () => ro.disconnect();
  }, [hidden, userFollowing, empty, stageVisible, pip]);
  const lastJump = useRef(jump);
  useLayoutEffect(() => {
    if (!jump || jump === lastJump.current || hidden) return;
    lastJump.current = jump;
    setDesignView(undefined);
    setStageList(null);
    setExpanded(false);
    setStage(undefined);
    setUserFollowing(!jump.target);
    const frame = requestAnimationFrame(() => {
      const el = scroll.current;
      if (!el || !el.clientHeight) return;
      const target = jump.target && el.querySelector<HTMLElement>('[data-chat-target="' + CSS.escape(jump.target) + '"]');
      if (target) {
        target.scrollIntoView({ block: 'start' });
        target.focus({ preventScroll: true });
        setUserFollowing(atNewest(el));
      } else {
        el.scrollTop = el.scrollHeight;
        setUserFollowing(true);
        field.current?.focus({ preventScroll: true });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [jump, hidden]);

  const closeDesign = () => {
    const trigger = designView?.trigger;
    setDesignView(undefined);
    requestAnimationFrame(() => (trigger?.isConnected && trigger.getClientRects().length
      && !trigger.closest('[hidden],[inert]') ? trigger : field.current)?.focus({ preventScroll:true }));
  };

  const closeStage = () => {
    if (expanded) rememberLayout();
    const old = stage?.returnTo;
    setChatOnly(true);
    suppressed.current = new Set(runningTurns.flatMap(run => run.execution ? [run.execution] : []));
    directSuppressed.current = new Set(directProjects);
    setStageList(null);
    setStage(undefined); setExpanded(false);
    requestAnimationFrame(() => (old?.isConnected && old.getClientRects().length && !old.closest('[hidden],[inert]')
      ? old : watchButton.current || field.current)?.focus({ preventScroll:true }));
  };
  useEffect(() => {
    if (!movingStage) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !e.isComposing && e.keyCode !== 229 && !overlay
        && document.activeElement?.closest('.office-preview') && !document.querySelector('.popover, .overlay')) {
        e.preventDefault(); closeStage();
      }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [stage, overlay, movingStage, runs, projectRunning]);

  const openStage = (r: OfficeRun, source: HTMLElement) => {
    if (r.project === null || !projects.some(p => p.id === r.project)) return;
    setTaskMenu(undefined);
    setStageList(null);
    setDesignView(undefined);
    setChatOnly(false);
    suppressed.current.clear();
    directSuppressed.current.clear();
    setStage({ task: r.id, project: r.project, returnTo: source });
    requestAnimationFrame(() => stageResize.current?.focus({ preventScroll: true }));
  };
  const openDirectStage = (id: string, source: HTMLElement) => {
    if (!byId.has(id)) return;
    setStageList(null);
    setTaskMenu(undefined);
    setDesignView(undefined);
    setChatOnly(false);
    suppressed.current.clear();
    directSuppressed.current.clear();
    setStage({ project:id, direct:true, returnTo:source });
    requestAnimationFrame(() => stageResize.current?.focus({ preventScroll: true }));
  };

  const add = (added: File[]) => {
    if (sending) return;
    const good = added.filter(f => f.size <= 25 * 1024 * 1024);
    setFiles(prev => [...prev, ...good.map(file => ({ file, id: crypto.randomUUID() }))].slice(0, 10));
    if (good.length !== added.length) setError('25MB가 넘는 파일은 첨부하지 않았어요.');
    else if (files.length + added.length > 10) setError('한 요청에 파일 10개까지 첨부할 수 있어요.');
  };

  const submit = async () => {
    if (!text.trim()) { setError('파일과 함께 맡길 일을 적어 주세요.'); return; }
    if (moving.current) return;
    const intent = mailIntent(text);
    if (text.trimStart().startsWith('/메일') && (!intent || !onMail || files.length || (scope !== undefined && scope !== GENERAL_SCOPE))) {
      setError('메일 검색은 자동 배정이나 일반 대화에서 첨부 없이 “/메일 검색어”로 요청하세요.'); return;
    }
    if (intent && onMail && !files.length && (scope === undefined || scope === GENERAL_SCOPE)) {
      setText(''); setError(''); onMail(intent); return;
    }
    moving.current = true;
    setSending(true); setError('');
    try {
      await submitOffice(text, scope, files.map(f => f.file));
      setText(''); setFiles([]); setScope(undefined); setUserFollowing(true);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { moving.current = false; setSending(false); }
  };

  const pick = (id?: string | null) => { setScope(id); setScopeMenu(null); setError(''); field.current?.focus(); };
  const prepareReview = (r: OfficeRun) => {
    if (r.project === null) return;
    setScope(r.project);
    setText('현재 작업 폴더에서 변경한 파일을 검토하고, 확인한 내용과 남은 확인을 정리해 줘.');
    setError('');
    field.current?.focus();
  };
  const canPreview = (r: OfficeRun) => projects.some(p => p.id === r.project);
  const stagedRun = stage?.task ? runs.find(r => r.id === stage.task) : undefined;
  const switchable = runningTurns.filter(r => r.id !== stagedRun?.id && r.project !== null && canPreview(r));
  const runState = stagedRun?.state;
  const mayResumeStage = !!stagedRun && !stagedRun.reviewOnly && !!runState && ['interrupted', 'stopped', 'error'].includes(runState);
  const draft = <div className={'office-compose' + (dragging ? ' dropping' : '') + (empty && !(canvas && expanded) ? ' hero-compose' : '')}
    onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragging(true); } }}
    onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false); }}
    onDrop={e => { e.preventDefault(); setDragging(false); add([...e.dataTransfer.files]); }}>
    {saveError && <div className="office-notice" role="alert"><span>기록을 저장하지 못했어요.</span><button onClick={() => void retrySave()}>저장 다시 시도</button></div>}
    {error && <div className="office-notice" role="alert"><span>{error}</span>
      <button type="button" className="iconbtn" aria-label="알림 닫기" onClick={() => setError('')}><CloseIcon /></button></div>}
    <Composer fieldRef={field} value={text} onChange={s => { setText(s); if (error) setError(''); }} provider="모델"
      providerControl={<EnginePicker project={chosenSpace} onOpen={setEngineOpen} onSettings={onEngines} />}
      active={false} sending={sending} pendingWork={busy} pulseTone={pulseColors(profile)} attachments={files} onFiles={add} onRemove={id => setFiles(prev => prev.filter(f => f.id !== id))}
      onSend={() => void submit()} onStop={() => {}} placeholder={draftPrompt(empty)}
      scopeControl={<button type="button" className="office-scope" data-scoped={!!chosen || undefined} aria-label={chosen ? `작업 방울: ${chosen}` : '작업 방울 자동 배정'}
        title={chosen || '필요할 때 작업할 방울을 직접 고를 수 있어요'} aria-expanded={!!scopeMenu} disabled={sending} onClick={e => { setScopeFilter(''); setScopeMenu(scopeMenu ? null : e.currentTarget); }}>
        {chosenSpace ? <ProjectMark space={chosenSpace} size={17} /> : <span className="office-scope-at" aria-hidden="true">@</span>}<span className="office-scope-label">{chosen || '자동 배정'}</span><ChevronIcon />
      </button>} />

  </div>;

  const activeDrops = new Set([...directProjects, ...runningTurns.flatMap(r => r.project === null ? [] : [r.project])]).size;
  const statusLabel = mood === 'working' ? activeDrops > 1 ? `방울 ${activeDrops}개 작업 중` : activeDrops ? '작업 중' : '답변 중'
    : mood === 'attention' ? '확인할 일 있음' : '';
  const otherDirect = directProjects.filter(id => id !== current?.id);
  const switchCount = switchable.length + otherDirect.length;
  const openLead = (source: HTMLElement) => {
    setStageList(null);
    setChatOnly(false);
    setStage({ project: null, returnTo: source });
    requestAnimationFrame(() => stageResize.current?.focus({ preventScroll: true }));
  };
  const presence = <ConversationPresence profile={profile} mood={mood} hero={empty} status={statusLabel} settings={onPersona} />;
  const workspaceButton = !hidden && !comparing && <button ref={watchButton} type="button" className="iconbtn"
    aria-label="작업 공간" title={movingStage ? '작업 공간 닫기' : '작업 공간'} aria-expanded={movingStage}
    onClick={e => movingStage ? closeStage() : openLead(e.currentTarget)}><ToolbarIcon name="screen" /></button>;
  const previewHidden = hidden || overlay || !!scopeMenu || engineOpen || !!taskMenu || !!stageList || !!comparing || routingMenu;
  const layout = pip ? ' with-pip' : canvas ? ' with-stage with-canvas' : stageVisible ? ' with-stage' : '';
  return <main hidden={hidden} className={'office-desk' + layout + (comparing && designView?.full ? ' wide-stage' : '')}
    data-motion={profile.motion || undefined} aria-label="메인 대화">
    {workspaceHost ? createPortal(workspaceButton, workspaceHost) : workspaceHost === undefined && workspaceButton}
    {designView && comparing && <DesignStage key={designView.target.id} target={designView.target} projectName={comparing.project.name}
      design={comparing.design} onClose={closeDesign}
      expand={small ? undefined : { full: !!designView.full, toggle: () => setDesignView(d => d && ({...d, full: !d.full})) }} />}
    {movingStage && <section ref={preview} hidden={!!comparing} className="office-preview" data-lead={leadStage || undefined}
      aria-label={current ? `${current.name} 작업 화면` : stage?.browser ? '출처 브라우저' : '메인 작업 공간'}>
      {current && <header className="office-preview-title">
        <button type="button" className="office-stage-secondary" aria-label="메인 작업 공간으로 돌아가기"
          title="메인 작업 공간" onClick={e => openLead(e.currentTarget)}><BackIcon /></button>
          <ProjectMark space={current} /><b>{current.name}</b>
        {switchCount > 0 && <button type="button" className="office-stage-secondary" aria-label={`다른 진행 작업 ${switchCount}개`}
          aria-haspopup="dialog" aria-expanded={!!stageList} onClick={e => setStageList(stageList ? null : e.currentTarget)}><ListIcon /><span>다른 작업</span></button>}
        {stagedRun && (runState === 'running' || runState === 'queued') && <button className="office-stage-secondary" type="button"
          aria-label="이 작업 중지" disabled={stagedRun.note === '중지 중…'} onClick={() => stopOffice(stagedRun.id)}><StopIcon /><span>중지</span></button>}
        {stage?.direct && directProjects.includes(current.id) && <button className="office-stage-secondary" type="button"
          aria-label="이 작업 중지" onClick={() => useStore.getState().stop(current.id)}><StopIcon /><span>중지</span></button>}
        {stagedRun && mayResumeStage && <button className="office-stage-secondary" type="button"
          onClick={() => void resumeOffice(stagedRun.id)}><RefreshIcon /><span>{runState === 'error' ? '다시 시도' : '작업 이어가기'}</span></button>}
        <button type="button" className="iconbtn" aria-label="채팅만 보기"
          title="작업 화면 닫기" onClick={closeStage}><CloseIcon /></button>
      </header>}
      <button ref={stageResize} type="button" className="iconbtn stage-resize" onClick={() => {
          rememberLayout();
          setStageList(null);
          setExpanded(v => !v);
        }}
          aria-label={expanded ? '작은 창으로 보기' : '작업 화면 크게 보기'}
          title={expanded ? '작은 창으로 보기' : undefined}>
          <ResizeIcon expanded={expanded} />
      </button>
      {stageList && switchCount > 0 && !overlay && <Popover anchor={stageList} align="right" minWidth={194} adaptive focusWithin
        floating onClose={() => setStageList(null)}>
        <div className="office-task-options" role="dialog" aria-label="다른 진행 작업">
          {switchable.map(r => <button type="button" key={r.id} onClick={() => {
            if (stageList.isConnected) stageList.focus();
            openStage(r, stageList);
            // If the selected job was the only other job, its switch button can
            // disappear as the first completes; keep focus on the stage close.
            requestAnimationFrame(() => { if (!document.activeElement?.closest('.office-preview')) stageResize.current?.focus(); });
          }}><ProjectMark space={identityOf(r,byId)!} size={19} />{r.title}</button>)}
          {otherDirect.map(id => {
            const drop = byId.get(id)!;
            return <button type="button" key={id} onClick={() => { openDirectStage(id, stageList); stageResize.current?.focus(); }}>
              <ProjectMark space={drop} size={19} />{drop.name}</button>;
          })}
        </div>
      </Popover>}
      <div className="office-preview-content" inert={pip}>
        {current ? <Progress project={current} hidden={previewHidden} run={stagedRun} officeScope={!stage?.direct} />
        : stage?.browser ? !previewHidden && <BrowserView />
        : <LeadWorkspace runs={runs} turns={turns} projects={projects} direct={directProjects}
            onOpen={(project, source, run) => {
              if (run) openStage(run, source);
              else openDirectStage(project, source);
              stageResize.current?.focus({ preventScroll: true });
            }} />}
      </div>
    </section>}
    <section ref={thread} className={`chat office-thread${empty ? ' fresh' : ''}`} aria-label="메인 대화와 작업">
      {empty ? <div className="office-start">
        {presence}
        <h1>{welcomePrompt}</h1>
        {draft}
        {!navigatorPinned && recent.length > 0 && <section className="office-recent" aria-label="최근 방울">
          {recent.map(p => <button type="button" className="office-recent-row" key={p.id} onClick={() => useStore.getState().openSession(p.id)}>
            <ProjectMark space={p} size={18} /><span>{p.name}</span>
          </button>)}
          <button type="button" className="office-recent-all" onClick={e => onDrops(e.currentTarget)}>모든 방울 <ChevronIcon /></button>
        </section>}
      </div> : <>
        {presence}
        <div className="conversation-viewport">
        <div ref={scroll} className="office-scroll conversation-reading" onScroll={e => {
          const el = e.currentTarget;
          if (el.clientHeight) { syncConversationFade(el); setUserFollowing(atNewest(el)); }
        }}>
          <div ref={content} className="office-messages" role="log" aria-label="대화 기록" aria-live="polite" aria-relevant="additions">
            {turns.map(turn => <article key={turn.id} className="office-turn" tabIndex={-1} data-chat-target={'turn:' + turn.id}>
              <ConversationUser at={turn.at} files={turn.runs.flatMap(run => run.files ?? [])}><TurnText turn={turn} spaces={byId} /></ConversationUser>
              {turn.summary && <p className="office-summary">{turn.summary}</p>}
              <ul className="office-tasks">{turn.runs.map(r => <OfficeTask key={r.id} run={r} space={identityOf(r, byId)}
                picked={stage?.task === r.id} canPreview={canPreview(r)} onPreview={openStage}
                menu={taskMenu?.id === r.id && !overlay ? taskMenu?.anchor : undefined}
                onMenu={anchor => setTaskMenu(anchor ? { id: r.id, anchor } : undefined)}
                onCompare={(target,trigger) => { setTaskMenu(undefined); setStageList(null); setDesignView({target,trigger}); }}
                onStop={stopOffice} onResume={resumeOffice} onPrepare={prepareReview} />)}</ul>
              {turn.proposals?.map(item=><OfficeRoutingCard key={item.id} turn={turn.id} item={item} projects={projects}
                onMenu={setRoutingMenu} blockMenu={hidden || overlay || !!scopeMenu || engineOpen || !!taskMenu}
                onComplete={byKeyboard => { if (byKeyboard) requestAnimationFrame(() => field.current?.focus({preventScroll:true})); }} />)}
            </article>)}
            {!turns.length && <p className="office-detached-empty">현재 작업 화면을 보면서 새 일을 맡길 수 있어요.</p>}
          </div>
        </div>
        {!userFollowing && <ConversationLatest onClick={byKeyboard => {
          if (scroll.current) { scroll.current.scrollTop = scroll.current.scrollHeight; syncConversationFade(scroll.current); }
          setUserFollowing(true);
          if (byKeyboard) field.current?.focus({ preventScroll: true });
        }} />}
        </div>
        {draft}
      </>}
    </section>
    {scopeMenu && !hidden && <Popover anchor={scopeMenu} onClose={() => setScopeMenu(null)} minWidth={246} focusWithin>
      <div className="office-project-picker">
        <label><SearchIcon /><input type="search" aria-label="방울 찾기" value={scopeFilter} onChange={e => setScopeFilter(e.target.value)}
          placeholder="방울 찾기" /></label>
        {!scopeFilter && <>
          <button onClick={() => pick(undefined)} aria-current={scope === undefined}>자동으로 방울 배정</button>
          <button onClick={() => pick(GENERAL_SCOPE)} aria-current={scope === GENERAL_SCOPE}>일반 대화</button>
        </>}
        {projects.filter(p => p.name.toLocaleLowerCase().includes(scopeFilter.trim().toLocaleLowerCase())).map(p =>
          <button type="button" key={p.id} aria-current={scope === p.id} onClick={() => pick(p.id)}><ProjectMark space={p} />{p.name}</button>)}
        {!scopeFilter && <div className="office-scope-utilities">
          <button type="button" onClick={() => { scopeMenu?.focus(); setScopeMenu(null); onNew(); }}><FolderLinkIcon />기존 폴더 연결<ChevronIcon /></button>
        </div>}
        {!!scopeFilter && !projects.some(p => p.name.toLocaleLowerCase().includes(scopeFilter.trim().toLocaleLowerCase())) && <p>이 이름의 방울이 없어요.</p>}
      </div>
    </Popover>}
  </main>;
}

function identityOf(run: OfficeRun, spaces: ReadonlyMap<string, Project>): SpaceIdentitySource | undefined {
  if (run.project === null) return undefined;
  return { id: run.project, name: run.title, identity: readSpaceIdentity(run.identity) ?? spaces.get(run.project)?.identity };
}

function TurnText({ turn, spaces }: { turn: OfficeTurn; spaces: ReadonlyMap<string, Project> }) {
  const targets = new Map<string, SpaceIdentitySource | null>();
  for (const run of turn.runs) {
    const space = identityOf(run, spaces);
    if (!space?.name) continue;
    if (targets.has(space.name) && targets.get(space.name)?.id !== space.id) targets.set(space.name, null);
    else targets.set(space.name, space);
  }
  const matches = [...targets.entries()].filter(([, space]) => space !== null).map(([name]) => name)
    .sort((a, b) => b.length - a.length);
  if (!matches.length) return turn.text;
  const rx = new RegExp('(@?(?:' + matches.map(n => n.replace(/[|\\{}()[\]^$+*?.-]/g, '\\$&')).join('|') + '))', 'gu');
  return turn.text.split(rx).map((part, i) => {
    const name = part.replace(/^@/, '');
    const space = targets.get(name);
    return space
      ? <span className="office-mention" key={i}><ProjectMark space={space} size={15} /><span>{name}</span></span>
      : part;
  });
}

interface TaskProps {
  run: OfficeRun; space?: SpaceIdentitySource; canPreview: boolean; picked: boolean;
  menu?: HTMLButtonElement;
  onMenu: (anchor?: HTMLButtonElement) => void;
  onPreview: (r: OfficeRun, source: HTMLElement) => void;
  onCompare: (target: DesignTarget, trigger: HTMLElement) => void;
  onStop: (id: string) => void;
  onResume: (id: string) => Promise<void>;
  onPrepare: (r: OfficeRun) => void;
}
function OfficeTask({ run, space, picked, canPreview, menu, onMenu, onPreview, onCompare, onStop, onResume, onPrepare }: TaskProps) {
  const [review, setReview] = useState(false);
  const reviewButton = useRef<HTMLButtonElement>(null);
  const reviewPanel = useRef<HTMLDivElement>(null);
  const scoped = run.project !== null;
  const isStopping = run.note === '중지 중…';
  const state = isStopping ? run.note : !scoped && run.state === 'running' ? '답변 중' : officeStatus[run.state];
  const pending = run.state === 'queued' || run.state === 'running';
  const directOnly = run.state==='error' && run.engineIssue && run.provider==='gemini' && !!run.project && canPreview;
  const canResume = !run.webSearch && !run.reviewOnly && !directOnly && (!scoped || canPreview) && ['interrupted', 'error', 'stopped'].includes(run.state);
  const canStage = canPreview && run.state !== 'review' && !run.engineIssue;
  const canStop = pending && !isStopping;
  const resumeLabel = run.state === 'error' ? '다시 시도' : scoped ? '작업 이어가기' : '답변 이어가기';
  const needsReview = run.state === 'review';
  const hasMenu = (canStage && (canResume || canStop)) || !!run.provider;
  const closeMenu = (restore = false) => { if (restore) menu?.focus(); onMenu(); };
  const toggleReview = () => {
    if (review) { setReview(false); reviewButton.current?.focus(); }
    else { setReview(true); requestAnimationFrame(() => reviewPanel.current?.focus()); }
  };
  const design = run.state === 'done' && canPreview ? readDesignComparison(run.design) : undefined;
  const showRow = scoped || run.state !== 'done' || !run.answer;
  return <li className="office-task" tabIndex={-1} data-chat-target={'run:' + run.id} data-state={run.state} data-scope={scoped ? 'space' : 'general'}>
    {showRow && <div className="office-task-row" data-picked={picked || undefined}>
      {space && <span className="office-space-tag" aria-label={`방울: ${run.title}`} title={run.title}>
        <ProjectMark space={space} size={16} /><b>{run.title}</b>
      </span>}
      {!(run.state === 'done' && run.answer) && <span className="office-task-state">{run.state === 'running' && !isStopping && <i />}{state}</span>}
      <div className="office-task-actions">
        {needsReview ? <button ref={reviewButton} type="button" className="office-task-action" aria-expanded={review} onClick={toggleReview}>
          <ShieldIcon />{review ? '검토 닫기' : '검토하기'}
        </button> : directOnly ? <button type="button" className="office-task-action" onClick={() => useStore.getState().openSession(run.project!)}>
          <FolderLinkIcon />방울 열기
        </button> : canResume ? <button type="button" className="office-task-action" onClick={() => void onResume(run.id)}>
          <RefreshIcon />{resumeLabel}
        </button> : canStage && !design ? <button type="button" className="office-task-action" aria-label={`${run.title} 작업 화면 보기`}
          aria-pressed={picked} onClick={e => onPreview(run, e.currentTarget)}><ScreenIcon />{run.state === 'done' ? '결과 보기' : '작업 보기'}</button>
          : canStop ? <button type="button" className="office-task-action" aria-label={scoped ? `${run.title} 작업 중지` : '응답 중지'} onClick={() => onStop(run.id)}>
            <StopIcon />중지</button> : null}
        {hasMenu && <button type="button" className="iconbtn office-task-more" aria-label={scoped ? `${run.title} 작업 옵션` : '응답 옵션'}
          title="작업 옵션" aria-haspopup="dialog" aria-expanded={!!menu} onClick={e => onMenu(menu ? undefined : e.currentTarget)}><MoreIcon /></button>}
      </div>
    </div>}
    {run.searchSteps?.length ? <small className="office-search-result" role="status">
      {run.searchSteps.at(-1) === '웹 검색 중' && run.state !== 'running' ? '웹 검색 시도' : run.searchSteps.at(-1)}
    </small> : run.webSearch && <small className="office-search-result">웹 검색 요청 · {run.provider && providerName(run.provider)}</small>}
    {(run.answer || design) && <ConversationAnswer text={run.answer ?? ''} streaming={run.state === 'running'}
      after={design && run.project && <DesignCard design={design}
        onOpen={trigger => onCompare({source:'main',project:run.project!,id:run.id},trigger)} />} />}
    {!needsReview && !isStopping && safeOfficeNote(run.state, run.note) && <p className="office-run-note"
      role={run.state === 'error' ? 'alert' : undefined}>{safeOfficeNote(run.state, run.note)}</p>}
    {needsReview && review && <div ref={reviewPanel} tabIndex={-1} className="office-review">
        <b><ShieldIcon />외부 작업은 실행하지 않았어요</b>
        <p>{run.request}</p>
        <div className="office-detail-actions"><button onClick={toggleReview}>보류</button>
          <button onClick={() => onStop(run.id)}>요청 취소</button>
          {canPreview && <button className="office-primary" onClick={() => onPrepare(run)}>로컬 점검 요청 작성</button>}</div>
      </div>}
    {menu && hasMenu && <Popover anchor={menu} onClose={() => closeMenu()} align="right" minWidth={198} focusWithin adaptive floating>
      <section className="office-task-options" role="dialog" aria-label={scoped ? `${run.title} 작업 옵션` : '응답 옵션'}>
        {run.provider && <p><ListIcon /><span>사용한 모델</span><b>{providerName(run.provider)}</b></p>}
        {canStage && (canResume || design) && <button type="button" onClick={() => onPreview(run, menu)}><ScreenIcon />작업 화면 보기</button>}
        {canStage && canStop && <button type="button" className="danger" onClick={() => { closeMenu(true); onStop(run.id); }}><StopIcon />이 작업만 중지</button>}
      </section>
    </Popover>}
  </li>;
}
