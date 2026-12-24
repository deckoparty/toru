import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useStore } from './store';
import { Chat } from './components/Chat';
import { DesignStage } from './components/DesignReview';
import { designRecord, type DesignTarget } from './lib/designComparison';
import { Progress } from './components/Progress';
import { OfficeDesk } from './components/OfficeDesk';
import { DropNavigator } from './components/DropNavigator';
import { DROP_NAV_DOCK_WIDTH, sidePanelPresentation, loadSidePanel, saveSidePanel, type SidePanelId } from './lib/dropNavigator';
import { listNotices, unreadNotices } from './lib/notices';
import { SpaceBrandRuntime } from './components/SpaceIcon';
import { ProjectMark } from './components/ProjectMark';
import type { OfficeTurn } from './lib/officeRuns';
import { APP_NAME } from './lib/brand';
import { toruThemeStyle } from './lib/toruTheme';
import { SideRail } from './components/SideRail';
import { pages, type PageId } from './components/pages';
import { AlertCenter } from './components/AlertCenter';
import { Automations, AutomationDialog } from './components/Automations';
import { Skills } from './components/Skills';
import { BreakRoom } from './components/BreakRoom';
import { MailPanel } from './components/MailPanel';
import type { mailIntent } from './lib/mail';
import { Settings, type ColorMode, type SettingsTab } from './components/Settings';
import { NewSessionDialog } from './components/NewSession';
import { SectionWorkspace } from './components/SectionWorkspace';
import { NewDropAction } from './components/NewDropAction';
import { Confirm, type Ask } from './components/Confirm';
import { AskDialog } from './components/AskDialog';
import { EditableText } from './components/EditableText';
import { BackIcon, FolderIcon, PanelIcon, StopIcon, TrashIcon } from './components/Icons';
import { Popover } from './components/Popover';
import { TitleBar } from './components/TitleBar';
import { UpdateChip } from './components/UpdateControls';
import { useAutoUpdate } from './lib/updater';
import { UsageBar } from './components/UsageBar';
import { inTauri, openPath } from './lib/bridge';
import { createQuit } from './lib/shutdown';
import './officeShell.css';

function useNarrow(query: string) {
  const media = useMemo(() => window.matchMedia(query), [query]);
  const [matches, setMatches] = useState(media.matches);
  useEffect(() => {
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [media]);
  return matches;
}

const NO_TURNS: OfficeTurn[] = [];
const themeKey = 'co-theme-v2';
function restoreTheme(): ColorMode {
  try {
    const saved = localStorage.getItem(themeKey);
    if (saved === 'dark' || saved === 'light' || saved === 'system') return saved;
  } catch { /* Appearance is still usable when storage is unavailable. */ }
  return 'dark';
}

const focusables = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

function ModalScope({ children, close, restore }: { children: ReactNode; close: () => void; restore: HTMLElement | null }) {
  const box = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const root = box.current;
    const dialog = root?.querySelector<HTMLElement>('[role="dialog"], [role="alertdialog"], .modal');
    if (!root || !dialog) return;
    // Keep the existing per-dialog role and autofocus. The rest of the shell is inert.
    dialog.setAttribute('aria-modal', 'true');
    if (!dialog.hasAttribute('role')) dialog.setAttribute('role', 'dialog');
    if (!dialog.hasAttribute('aria-label') && !dialog.hasAttribute('aria-labelledby')) {
      dialog.setAttribute('aria-label', dialog.querySelector('h3')?.textContent || '대화 상자');
    }
    dialog.tabIndex = -1;
    if (!root.contains(document.activeElement)) (root.querySelector<HTMLElement>('[data-modal-focus]') ?? dialog).focus();
    return () => {
      // The old trigger can disappear if creating or switching a session.
      queueMicrotask(() => {
        if (document.querySelector('.shell-modal')) return;
        if (restore?.isConnected && restore.getClientRects().length) restore.focus();
        else (document.querySelector<HTMLElement>('.tb-title h1') ?? document.querySelector<HTMLElement>('.titlebar button'))?.focus();
      });
    };
  }, [restore]);

  return <div className="shell-modal" ref={box} onKeyDown={event => {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (event.key !== 'Tab') return;
    const controls = Array.from(box.current?.querySelectorAll<HTMLElement>(focusables) ?? []).filter(el =>
      el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[inert], [hidden]') &&
      el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
    const active = document.activeElement;
    if (!controls.length) { event.preventDefault(); return; }
    const edge = event.shiftKey ? controls.at(-1)! : controls[0];
    const limit = event.shiftKey ? controls[0] : controls.at(-1);
    if (active === limit || !controls.some(el => el === active)) { event.preventDefault(); edge.focus(); }
  }}>{children}</div>;
}

function OfficeRecovery({ retry }: { retry: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [folderFailed, setFolderFailed] = useState(false);
  return (
    <main className="office-recovery" aria-labelledby="recovery-title">
      <section>
        <p className="recovery-brand">{APP_NAME}</p>
        <h1 id="recovery-title">저장된 방울을 열지 못했어요.</h1>
        <p>기존 데이터는 그대로 두었습니다. 저장소가 다시 연결되면 재시도해 주세요.</p>
        <div className="actions">
          <button className="primary" disabled={busy} onClick={async () => {
            setBusy(true);
            try { await retry(); } finally { setBusy(false); }
          }}>{busy ? '확인하는 중…' : '다시 시도'}</button>
          {inTauri && <button onClick={async () => {
            setFolderFailed(false);
            try { await openPath(); } catch { setFolderFailed(true); }
          }}>저장 폴더 열기</button>}
        </div>
        {folderFailed && <p role="status">저장 폴더를 열 수 없어요.</p>}
      </section>
    </main>
  );
}

export default function App() {
  const { ready, loadError, init, data, running, view, activeId, settings: preferences, goHome, openSession, openOfficeSection, deleteSession, renameSession, browserFocus, dismissAsk, addAutomation, removeAutomation, noticeMarks, markNotice, markAllNoticesRead, clearReadNotices } = useStore();
  const [workspaceHost, setWorkspaceHost] = useState<HTMLSpanElement | null>(null);
  const [usageOverlay, setUsageOverlay] = useState(false);
  const [engineOverlay, setEngineOverlay] = useState(false);
  const [newSpace, setNewSpace] = useState<{ section?: string; target?: 'folder' } | null>(null);
  const [freshDrop, setFreshDrop] = useState<string | null>(null);
  const startNew = (section?: string, target?: 'folder') => setNewSpace({ section, target });
  const dropToggle = useRef<HTMLButtonElement>(null);
  const dropSearch = useRef<HTMLInputElement>(null);
  const dropReturn = useRef<HTMLElement | null>(null);
  const [dropFocusRequest, requestDropFocus] = useState(0);
  const [panelDock, setPanelDock] = useState<SidePanelId | null>(loadSidePanel);
  const [panelOverlay, setPanelOverlay] = useState<SidePanelId | null>(null);
  const [newAutomation, setNewAutomation] = useState(false);
  const [settings, setSettings] = useState<SettingsTab | null>(null);
  const [chatJump, setChatJump] = useState<{ target?: string }>();
  const [page, setPage] = useState<{ id: PageId; query?: ReturnType<typeof mailIntent> }>();
  const openPage = (id: PageId, query?: ReturnType<typeof mailIntent>) => {
    setMenu(null); setSessions(null); setSettings(null);
    setPanelOverlay(null);
    setPage({ id, query });
  };
  const closePage = () => {
    setPage(undefined);
    requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(`.activity-item[data-page="${page?.id}"]`)?.focus());
  };
  const [ask, setAsk] = useState<Ask | null>(null);
  const quit = useMemo(() => createQuit({
    save: () => useStore.getState().retrySave(),
    saveFailed: () => useStore.getState().saveError,
    destroy: async () => {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      // Destroy skips the close request that already brought us here. A second close() would only re-enter this flow.
      await getCurrentWindow().destroy();
    },
    confirm: quitAnyway => setAsk({
      message: '기록을 저장하지 못했어요. 그래도 종료하면 마지막 변경 내용이 남지 않을 수 있어요.',
      yes: '그래도 종료', no: '돌아가기', onYes: quitAnyway }),
  }), []);
  const [theme, setTheme] = useState<ColorMode>(restoreTheme);
  const lastShellFocus = useRef<HTMLElement | null>(null);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [sessions, setSessions] = useState<HTMLElement | null>(null);
  const [rail, setRail] = useState<boolean | null>(null);
  const [workIntent, setWorkIntent] = useState<{ project: string; open: boolean; explicit: boolean }>();
  const [chatOnlyDrops, setChatOnlyDrops] = useState(() => new Set<string>());
  const [dropDesign, setDropDesign] = useState<{ target: DesignTarget; trigger: HTMLElement; full?: boolean }>();
  const dropStageToggle = useRef<HTMLButtonElement>(null);
  const dropStageReturn = useRef<HTMLButtonElement>(null);
  const compact = useNarrow('(width < 1120px)');
  const wideDrop = useNarrow(`(width >= ${DROP_NAV_DOCK_WIDTH}px)`);
  const prevWideDrop = useRef(wideDrop);
  // The section workspace already has its own navigation.
  const contextual = view === 'office-section';
  const [localPanel, setLocalPanel] = useState<SidePanelId | null>(null);
  useEffect(() => {
    setLocalPanel(null);
    if (view !== 'home') setChatJump(undefined);
  }, [view]);
  const side = sidePanelPresentation(wideDrop, contextual ? localPanel : panelDock, panelOverlay, !!page);
  const sidePinned = side.placement === 'dock' && side.panel !== null;
  const stageNarrow = useNarrow(sidePinned ? '(max-width: 1133px)' : '(max-width: 855px)');
  const stageRoomy = useNarrow(sidePinned ? '(min-width: 1238px)' : '(min-width: 960px)');
  const sideDrawer = side.placement === 'overlay' && side.panel !== null;
  const dropsOpen = side.panel === 'drops';
  const panelButton = (id: SidePanelId) => id === 'drops' ? dropToggle.current
    : document.querySelector<HTMLButtonElement>('.activity-item[aria-controls="alert-center"]');
  const notices = useMemo(() => listNotices(data, noticeMarks), [data, noticeMarks]);
  const unread = unreadNotices(notices);
  const setPreferredPanel = (id: SidePanelId | null) => {
    if (contextual) { setLocalPanel(id); return; }
    setPanelDock(id);
    saveSidePanel(id);
  };
  const closePanel = (id: SidePanelId) => {
    if (wideDrop) setPreferredPanel(null);
    else setPanelOverlay(null);
    requestAnimationFrame(() => {
      const previous = dropReturn.current;
      dropReturn.current = null;
      if (id === 'drops' && previous?.isConnected && previous.getClientRects().length && !previous.closest('[hidden],[inert],.side-pane')) {
        previous.focus({ preventScroll: true });
      } else panelButton(id)?.focus({ preventScroll: true });
    });
  };
  const showPanel = (id: SidePanelId, restore?: HTMLElement | null) => {
    if (page) setPage(undefined);
    if (id === 'drops' && restore && !restore.closest('#drop-navigator')) dropReturn.current = restore;
    setMenu(null); setSessions(null);
    if (wideDrop) setPreferredPanel(id);
    else setPanelOverlay(id);
    if (id === 'drops') requestDropFocus(n => n + 1);
  };
  const togglePanel = (id: SidePanelId) => side.panel === id ? closePanel(id) : showPanel(id);
  const focusFreshChat = view === 'work' && !!freshDrop && freshDrop === activeId;
  const selectedWork = view === 'work' ? data.projects.find(p => p.id === activeId) : undefined;
  const workingDrop = selectedWork && running.includes(selectedWork.id);
  const workReceipt = workingDrop ? selectedWork.activity.at(-1)?.req ?? 'active' : '';
  const currentDesign = dropDesign && dropDesign.target.project === selectedWork?.id && designRecord(data,dropDesign.target);
  const compareOpen = !!currentDesign;
  const stageOpen = !!selectedWork && workIntent?.project === selectedWork.id && workIntent.open && (!stageNarrow || workIntent.explicit);
  const closeDropDesign = () => {
    const trigger = dropDesign?.trigger;
    setDropDesign(undefined);
    requestAnimationFrame(() => {
      if (trigger?.isConnected && trigger.getClientRects().length && !trigger.closest('[hidden],[inert]')) trigger.focus({ preventScroll:true });
    });
  };
  const closeDropStage = () => {
    if (!selectedWork) return;
    setChatOnlyDrops(previous => new Set([...previous,selectedWork.id]));
    setWorkIntent({ project: selectedWork.id, open: false, explicit: true });
    requestAnimationFrame(() => dropStageToggle.current?.focus({ preventScroll:true }));
  };
  const openDropStage = () => {
    if (!selectedWork) return;
    setDropDesign(undefined);
    setFreshDrop(null);
    setChatOnlyDrops(previous => {
      if (!previous.has(selectedWork.id)) return previous;
      const next = new Set(previous); next.delete(selectedWork.id); return next;
    });
    setWorkIntent({ project:selectedWork.id, open:true, explicit:true });
    if (stageNarrow) requestAnimationFrame(() => dropStageReturn.current?.focus({ preventScroll:true }));
  };

  const systemDark = useNarrow('(prefers-color-scheme: dark)');
  const mode = theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = mode;
    document.documentElement.style.colorScheme = mode;
  }, [mode]);
  useEffect(() => {
    try { localStorage.setItem(themeKey, theme); } catch { /* Optional persistence. */ }
  }, [theme]);
  useEffect(() => { void init(); }, [init]);
  useAutoUpdate(ready);
  useEffect(() => {
    if (!inTauri || !ready) return;
    const tick = () => useStore.getState().tickAutomations();
    tick();
    const timer = window.setInterval(tick, 20_000);
    return () => window.clearInterval(timer);
  }, [ready]);
  useEffect(() => {
    if (!inTauri) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void import('@tauri-apps/api/window').then(async ({ getCurrentWindow }) => {
      if (disposed) return;
      const window = getCurrentWindow();
      const off = await window.onCloseRequested(event => {
        const state = useStore.getState();
        // Before the record loads, or while the window is already going away, let this close request through.
        if (quit.closing || !state.ready) return;
        event.preventDefault();
        if (quit.busy) return;
        const general = state.data.office?.some(t => t.runs.some(r => r.project === null && r.state === 'running'));
        const activeCount = state.running.length + (general ? 1 : 0);
        if (!activeCount) { void quit.run(); return; }
        quit.hold();
        setAsk({ message: `실행 중인 요청 ${activeCount}개가 있어요. 닫으면 멈추고, 다시 열었을 때 이어갈 수 있어요. 계속 실행하려면 이 창을 최소화하세요.`,
          yes: '기록 저장 후 종료', no: '계속 작업', onYes: () => { quit.release(); void quit.run(); } });
      });
      if (disposed) off(); else unlisten = off;
    }).catch(() => {});
    return () => { disposed = true; unlisten?.(); };
  }, [quit]);

  useEffect(() => { if (dropDesign && !currentDesign) setDropDesign(undefined); }, [dropDesign, currentDesign]);
  useEffect(() => { setSessions(null); setMenu(null); setEngineOverlay(false); }, [activeId, view, compact]);
  useEffect(() => { if (view !== 'work' || activeId !== freshDrop) setFreshDrop(null); }, [activeId, view, freshDrop]);
  useEffect(() => {
    if (!stageRoomy || !selectedWork || !workingDrop || chatOnlyDrops.has(selectedWork.id)) return;
    setWorkIntent(prev => prev?.project === selectedWork.id && prev.open
      ? prev : { project:selectedWork.id, open:true, explicit:false });
  }, [stageRoomy, selectedWork?.id, workingDrop, workReceipt, chatOnlyDrops]);
  const previousBrowserFocus = useRef(browserFocus);
  useEffect(() => {
    if (previousBrowserFocus.current !== browserFocus && view === 'work' && activeId) {
      setChatOnlyDrops(previous => {
        if (!previous.has(activeId)) return previous;
        const next = new Set(previous); next.delete(activeId); return next;
      });
      setWorkIntent({ project:activeId, open:true, explicit:true });
    }
    previousBrowserFocus.current = browserFocus;
  }, [browserFocus, activeId, view]);
  useEffect(() => {
    if (!stageOpen) return;
    const closeStageOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229 ||
          document.querySelector('.popover, .overlay') || !document.activeElement?.closest('.app > .center')) return;
      event.preventDefault();
      closeDropStage();
    };
    document.addEventListener('keydown', closeStageOnEscape);
    return () => document.removeEventListener('keydown', closeStageOnEscape);
  }, [stageOpen, activeId, workReceipt]);
  useLayoutEffect(() => {
    if (prevWideDrop.current === wideDrop) return;
    prevWideDrop.current = wideDrop;
    setPanelOverlay(null); // A temporary drawer is not a change to the wide-window preference.
    const closed = lastShellFocus.current?.closest('#drop-navigator, #alert-center');
    if (!side.panel && closed) {
      const id: SidePanelId = closed.id === 'alert-center' ? 'alerts' : 'drops';
      requestAnimationFrame(() => panelButton(id)?.focus({ preventScroll: true }));
    }
  }, [wideDrop, side.panel]);
  useEffect(() => {
    const search = (e: KeyboardEvent) => {
      if (page || !ready || e.defaultPrevented || e.isComposing || e.keyCode === 229 || e.altKey || e.shiftKey
        || (!e.metaKey && !e.ctrlKey) || e.key.toLowerCase() !== 'k' || document.querySelector('.shell-modal')) return;
      if (!dropToggle.current) return;
      e.preventDefault();
      setMenu(null); setSessions(null);
      if (dropsOpen && dropSearch.current) dropSearch.current.focus({ preventScroll: true });
      else showPanel('drops', document.activeElement instanceof HTMLElement ? document.activeElement : dropToggle.current);
    };
    document.addEventListener('keydown', search);
    return () => document.removeEventListener('keydown', search);
  }, [ready, wideDrop, dropsOpen, page]);

  if (loadError) return <OfficeRecovery retry={init} />;
  if (!ready) return <div className="boot" role="status">{APP_NAME} 여는 중…</div>;

  const today = data.today.map((id) => data.projects.find((p) => p.id === id)).filter((p) => !!p);
  const project = data.projects.find((p) => p.id === activeId);
  const sectionName = (id: string) => data.sections.find((s) => s.id === id)?.name ?? '';
  const inWork = view === 'work' && !!project;
  const stageVisible = stageOpen || compareOpen;
  const stacked = stageVisible && stageNarrow;
  const wideDesign = compareOpen && !!dropDesign?.full;
  const docked = !compact && !sidePinned && !stacked && !wideDesign && stageVisible && (rail ?? (!focusFreshChat && today.length > 1));
  const panelOpen = docked || !!sessions;
  // Do not interrupt a user dialog with an agent's information prompt.
  const modal = ask ? 'confirm' : newSpace !== null ? 'new' : settings ? 'settings' : newAutomation ? 'automation' : inWork && project.ask?.length ? 'information' : null;
  // A page is itself an overlay for the screens below it; only what covers the page pauses the break game.
  const overPage = !!(modal || menu || sessions || sideDrawer || usageOverlay || engineOverlay);
  const overlay = !!page || overPage;
  const closeModal = () => {
    if (modal === 'confirm') { setAsk(null); quit.release(); }
    if (modal === 'new') setNewSpace(null);
    if (modal === 'settings') setSettings(null);
    if (modal === 'automation') setNewAutomation(false);
    if (modal === 'information' && project) dismissAsk(project.id);
  };
  const sessionList = inWork && (
    <aside className="sidebar" id="work-sessions" aria-label="오늘 작업">
      <div className="grouphead"><span>오늘 작업</span>
        <NewDropAction iconOnly onClick={() => { setSessions(null); startNew(); }} />
      </div>
      <div className="groups">
        {today.map((p) => (
          <button key={p.id} className="proj" aria-current={p.id === project.id} onClick={() => { sessions?.focus(); setSessions(null); openSession(p.id); }}>
            <ProjectMark space={p} size={21} /><span>{p.name}</span>
            <small>{sectionName(p.sectionId)}{running.includes(p.id) && <span className="proj-running">작업 중</span>}</small>
          </button>
        ))}
      </div>
    </aside>
  );

  return (
    <div className="shell" data-view={view} data-side-panel={sidePinned || undefined} style={toruThemeStyle(preferences.persona, mode)} onFocusCapture={e => {
      if (e.target instanceof HTMLElement && !e.target.closest('.shell-modal')) lastShellFocus.current = e.target;
    }}>
      <SpaceBrandRuntime />
      <div className="side-track">
      <DropNavigator open={dropsOpen} blocked={!!modal} placement={side.placement}
        projects={data.projects} turns={data.office ?? NO_TURNS} running={running} current={!page && inWork ? project.id : null}
        profile={preferences.persona} home={view === 'home'} target={chatJump?.target}
        searchRef={dropSearch} focusRequest={dropFocusRequest} onNew={() => startNew()}
        onClose={() => closePanel('drops')} onAsk={setAsk}
        onChoose={(id, target) => {
          setPanelOverlay(null);
          setPage(undefined);
          setChatJump(id === null ? { target } : undefined);
          if (id === null) goHome(); else openSession(id);
          if (sideDrawer) requestAnimationFrame(() => document.querySelector<HTMLElement>('.tb-title h1')?.focus({ preventScroll: true }));
        }} />
      </div>
      <div className="side-track">
      <AlertCenter open={side.panel === 'alerts'} blocked={!!modal} placement={side.placement} rows={notices} projects={data.projects}
        onClose={() => closePanel('alerts')} onMark={markNotice} onMarkAll={markAllNoticesRead} onClearRead={clearReadNotices}
        onOpen={row => {
          if (!row.todo && !row.read) markNotice(row.id, 'read');
          setPage(undefined);
          setChatJump(undefined);
          if (row.project) openSession(row.project); else goHome();
          if (sideDrawer) setPanelOverlay(null);
          else if (!contextual) setPreferredPanel('drops');
        }} />
      </div>
      <div className="shell-context" inert={!!modal || sideDrawer || undefined}>
        <SideRail panel={side.panel} placement={side.placement} unread={unread} dropsRef={dropToggle} onPanel={togglePanel}
          home={view === 'home'} onHome={() => {
            // Like the agent row in the navigator: return to the main conversation and follow its latest turn.
            setMenu(null); setSessions(null); setPanelOverlay(null); setPage(undefined); setChatJump(view === 'home' ? {} : undefined); goHome();
          }}
          page={page?.id} onPage={id => page?.id === id ? closePage() : openPage(id)}
          onSettings={() => { setSessions(null); setMenu(null); setSettings('general'); }} />
        <TitleBar workspaceRef={setWorkspaceHost}
          tools={<><UpdateChip /><button className="iconbtn tb-panel" type="button" title="탐색" aria-label={dropsOpen ? '탐색 패널 닫기' : '탐색 패널 열기'}
            aria-expanded={dropsOpen} aria-controls="drop-navigator" onClick={() => togglePanel('drops')}><PanelIcon /></button></>}
          onBack={page ? closePage : view !== 'home' ? goHome : undefined}
          backTo={page ? '이전 화면' : '대화'}
          navigation={<>
            {!page && inWork && <>
              <button className="iconbtn" type="button" title="오늘 작업 목록" aria-label="오늘 작업 목록" aria-expanded={panelOpen}
                aria-controls={panelOpen ? 'work-sessions' : undefined}
                onClick={e => { setMenu(null); if (compact || sidePinned) setSessions(sessions ? null : e.currentTarget); else setRail(!docked); }}>
                <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                  <rect x="2" y="3" width="16" height="14" rx="2.5" /><path d="M8 3v14" />
                </svg>
              </button>
              {sessions && <Popover anchor={sessions} focusWithin adaptive onClose={() => setSessions(null)}>{sessionList}</Popover>}
            </>}
          </>}
          title={page ? <strong>{pages.find(p => p.id === page.id)?.label}</strong> : inWork && <>
            {sectionName(project.sectionId) && <button type="button" className="tb-nav tb-section" aria-label="이 섹션의 대화 세션 보기" onClick={() => openOfficeSection(project.sectionId, project.id)}>{sectionName(project.sectionId)}</button>}
            <ProjectMark space={project} size={19} />
            <EditableText key={project.id} as="h1" value={project.name} onSave={(v) => renameSession(project.id, v)} />
            <button type="button" className="iconbtn" title="방울 관리" aria-label="방울 관리" aria-expanded={!!menu}
              onClick={e => { setSessions(null); setMenu(menu ? null : e.currentTarget); }}>
              <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                <circle cx="2.5" cy="8" r="1.3"/><circle cx="8" cy="8" r="1.3"/><circle cx="13.5" cy="8" r="1.3"/>
              </svg>
            </button>
            {menu && <Popover anchor={menu} focusWithin onClose={() => setMenu(null)} align="right">
              <div className="session-options">
                {project.imported && <p className="path">{project.dir}</p>}
                {inTauri && <button onClick={() => { menu.focus(); setMenu(null); void openPath(project.dir); }}><FolderIcon />폴더 열기</button>}
                <button className="danger" onClick={() => {
                  menu.focus(); setMenu(null);
                  setAsk({ message: `'${project.name}' 방울을 목록에서 지울까요? 폴더의 파일은 남습니다.`, yes: '삭제', onYes: () => deleteSession(project.id) });
                }}><TrashIcon />방울 삭제</button>
              </div>
            </Popover>}
          </>}
        />

        <div className="shell-stage">
        {page?.id === 'mail' && <MailPanel initial={page.query} onClose={closePage} />}
        {page?.id === 'automations' && <Automations onClose={closePage} onNew={() => setNewAutomation(true)}
          onDelete={a => setAsk({ message: `'${a.name}' 자동화를 지울까요?`, yes: '삭제', onYes: () => removeAutomation(a.id) })} />}
        {page?.id === 'skills' && <Skills onClose={closePage} />}
        {page?.id === 'break' && <BreakRoom paused={overPage} unread={unread} onClose={closePage} />}
        <OfficeDesk jump={chatJump} workspaceHost={workspaceHost} hidden={!!page || view !== 'home'} overlay={overlay} navigatorPinned={dropsOpen && side.placement === 'dock'} onDrops={source => showPanel('drops', source)} onPersona={() => setSettings('agent')} onEngines={() => setSettings('engines')} onMail={query => openPage('mail', query)} onNew={() => startNew(undefined, 'folder')} />
        <SectionWorkspace hidden={!!page || view !== 'office-section'} overlay={overlay} />
        {inWork ? (
          <div hidden={!!page} className={`app${docked ? ' with-rail' : ''}${!stageVisible ? ' chat-expanded' : stacked ? ' drop-stacked' : wideDesign ? ' wide-stage' : ''}`}>
            {docked && sessionList}
            <main className="center" hidden={!stageVisible} aria-label={`${project.name} 작업 화면`}>
              {currentDesign && dropDesign && <DesignStage key={dropDesign.target.id} target={dropDesign.target} projectName={project.name}
                design={currentDesign.design} onClose={closeDropDesign}
                expand={stageNarrow ? undefined : { full: !!dropDesign.full, toggle: () => setDropDesign(d => d && ({...d,full: !d.full})) }} />}
              {stageOpen && !compareOpen && stageNarrow && <header className="drop-stage-navigation">
                <button ref={dropStageReturn} className="office-stage-secondary stage-back" type="button" aria-label="채팅만 보기" onClick={closeDropStage}><BackIcon />채팅만 보기</button>
                {workingDrop && <button className="office-stage-secondary" type="button" onClick={() => useStore.getState().stop(project.id)}><StopIcon />이 작업 중지</button>}
              </header>}
              <div className="drop-stage-live" hidden={compareOpen}>
                <Progress key={project.id} project={project} hidden={!stageOpen || overlay || compareOpen} />
              </div>
            </main>
            <Chat project={project} onEngineOverlay={setEngineOverlay} onEngineSettings={() => setSettings('engines')}
              onCompare={(target,trigger) => { setFreshDrop(null); setDropDesign({target,trigger}); }}
              stageOpen={stageVisible} focusOnOpen={focusFreshChat && !modal && !page}
              stageToggleRef={dropStageToggle} onStageToggle={compareOpen ? closeDropDesign : stageOpen ? closeDropStage : openDropStage} />
          </div>
        ) : null}
        </div>

        <UsageBar onOpenChange={setUsageOverlay} />
        <div className="shell-floats" />
      </div>
      {modal && <ModalScope key={modal} close={closeModal} restore={lastShellFocus.current}>
        {modal === 'settings' && settings && <Settings close={closeModal} theme={theme} setTheme={setTheme} initial={settings} onMail={() => openPage('mail')} />}
        {modal === 'information' && project && <AskDialog key={`${project.id}:${project.ask?.map(f => f.label).join('|')}`} project={project} />}
        {modal === 'confirm' && ask && <Confirm ask={ask} close={closeModal} />}
        {modal === 'new' && newSpace && <NewSessionDialog sectionId={newSpace.section} focusTarget={newSpace.target}
          close={closeModal} onCreated={id => { setPanelOverlay(null); setFreshDrop(id); closeModal(); }} />}
        {modal === 'automation' && <AutomationDialog close={closeModal} onCreate={input => { addAutomation(input); closeModal(); }} />}
      </ModalScope>}
    </div>
  );
}
