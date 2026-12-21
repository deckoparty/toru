import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { browserUrl, inTauri, listFiles, type FileEntry } from '../lib/bridge';
import { previewKind } from '../lib/preview';
import { followStage, navigationAt, receiptFiles, resolveStage, stageFiles, type Navigation, type Surface } from '../lib/workStage';
import { useStore } from '../store';
import type { Project } from '../types';
import { ChevronIcon, ListIcon, ScreenIcon } from './Icons';
import { Popover } from './Popover';
import { StageCanvas } from './StageCanvas';
import { SectionWebPreview } from './SectionWebPreview';
import './workStage.css';

const label = {
  browser: '브라우저', journal: '작업 기록', web: '웹 미리보기', slides: '프레젠테이션',
  image: '이미지', document: '문서', code: '코드', unsupported: '파일',
};

function useStageFiles(project: Project, busy: boolean, inspecting: boolean, hidden?: boolean) {
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [failed, setFailed] = useState(false);
  const edit = project.activity.findLast(a => a.tool === 'Write' || a.tool === 'Edit')?.id;
  useEffect(() => {
    if (hidden) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const entries = await listFiles(project.dir);
        if (stopped) return;
        setFiles(stageFiles(entries));
        setFailed(false);
      } catch {
        if (!stopped) setFailed(true); // Keep the last successful frame if the directory is briefly busy.
      }
      if (busy && !stopped) timer = setTimeout(refresh, 1300);
    }
    void refresh();
    return () => { stopped = true; clearTimeout(timer); };
  }, [project.dir, busy, edit, inspecting, hidden]);
  return { files, failed };
}

/** The native WebView is shared. Existing pages are not activity in a newly
 * opened session. Never follow ambiguous navigation from concurrent sessions. */
function useNavigation(projectId: string, busy: boolean, disabled?: boolean) {
  const shared = useStore(s => s.running.some(id => id !== projectId));
  const last = useRef<string | undefined>(undefined);
  const [page, setPage] = useState<Navigation | null>(null);
  useEffect(() => {
    if (!inTauri) return;
    if (shared || disabled) {
      // Require a fresh observed navigation after another session uses the app.
      last.current = undefined;
      setPage(null);
      return;
    }
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function observe() {
      try {
        const next = await browserUrl();
        if (stopped) return;
        if (last.current !== undefined && next !== last.current) setPage(navigationAt(next, Date.now()));
        last.current = next;
      } catch { /* Retry when the native view becomes available. */ }
      if (!stopped && busy) timer = setTimeout(observe, 850);
    }
    // Sample once on mount and once at completion so a short run is observable.
    void observe();
    return () => { stopped = true; clearTimeout(timer); };
  }, [busy, shared, disabled]);
  return shared || disabled ? null : page;
}

function Sources({ files, current, failed, select, officeScope, receiptOnly }: {
  files: FileEntry[]; current: Surface; failed: boolean; select: (s: Surface) => void; officeScope?: boolean; receiptOnly?: boolean;
}) {
  const [query, setQuery] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const visible = files.filter(f => f.path.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <div className="stage-sources" ref={list} role="group" aria-label="작업 화면"
      onKeyDown={e => {
        if (e.nativeEvent.isComposing || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
        const items = Array.from(list.current?.querySelectorAll<HTMLElement>('input, button') ?? []);
        const index = items.indexOf(e.target as HTMLElement);
        if (index < 0) return;
        e.preventDefault();
        items[(index + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
      }}>
      <input type="search" autoFocus aria-label="파일 검색" placeholder="파일 검색" value={query}
        onChange={e => setQuery(e.target.value)}
        onKeyDown={e => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
          e.preventDefault();
          if (query.trim() && visible[0]) select({ kind: 'file', path: visible[0].path });
        }} />
      {!query && <>
        <button aria-current={current.kind === 'journal'} onClick={() => select({ kind: 'journal' })}>작업 기록</button>
        {inTauri && !receiptOnly && <button aria-current={current.kind === 'browser'} onClick={() => select({ kind: 'browser' })}>{officeScope ? '공유 브라우저' : '브라우저'}</button>}
      </>}
      {failed && <p role="status">파일 목록을 갱신하지 못했어요.</p>}
      {visible.length ? (
        <div className="stage-choices">
          {visible.map(({ path }) => (
            <button key={path} title={path} aria-current={current.kind === 'file' && current.path === path}
              onClick={() => select({ kind: 'file', path })}>
              <span className="stage-choice-name">{path.split('/').pop()}
                {path.includes('/') && <small>{path.slice(0, path.lastIndexOf('/'))}</small>}
              </span><small>{label[previewKind(path)]}</small>
            </button>
          ))}
        </div>
      ) : !failed && <p>{query ? '일치하는 파일이 없어요.' : '아직 파일이 없어요.'}</p>}
    </div>
  );
}

// A file can take time to decode. Keep the caption, source selection and pin
// attached to the frame on screen. Native views and deleted files never linger.
export function displayedSurface(target: Surface, presented: Surface, files: FileEntry[]): Surface {
  if (target.kind === 'browser' || presented.kind === 'browser') return target;
  return resolveStage(target, presented, files);
}

interface Props {
  project: Project;
  busy: boolean;
  hidden?: boolean;
  journal: ReactNode;
  officeScope?: boolean;
  observation: string;
  receiptOnly?: boolean;
  receiptMayShowFiles?: boolean;
}

export function WorkStage({ project, busy, hidden, journal, officeScope, observation, receiptOnly, receiptMayShowFiles }: Props) {
  const [menu, setMenu] = useState<HTMLButtonElement | null>(null);
  const [pin, setPin] = useState<Surface | null>(null);
  const [showJournal, setShowJournal] = useState(false);
  const [webResults, setWebResults] = useState(false);
  const filesAllowed = !receiptOnly || !!receiptMayShowFiles;
  const { files: projectFiles, failed } = useStageFiles(project, busy, !!menu, hidden || !filesAllowed);
  const files = useMemo(() => !filesAllowed ? [] : receiptOnly ? receiptFiles(project, projectFiles) : projectFiles,
    [project, projectFiles, receiptOnly, filesAllowed]);
  const navigation = useNavigation(project.id, busy, officeScope);
  const focus = useStore(s => s.browserFocus);
  const previousFocus = useRef(focus);
  useEffect(() => {
    if (inTauri && !officeScope && previousFocus.current !== focus) {
      setPin({ kind: 'browser' }); // Explicit link click from a chat or journal.
      setMenu(null);
      setShowJournal(false);
    }
    previousFocus.current = focus;
  }, [focus, officeScope]);
  useEffect(() => { if (hidden) setMenu(null); }, [hidden]);

  const auto = useMemo(() => followStage(project, files, navigation, officeScope), [project, files, navigation, officeScope]);
  const followed = resolveStage(auto, pin, files);
  useEffect(() => { if (pin && pin !== followed) setPin(null); }, [pin, followed]);
  const current: Surface = showJournal ? { kind: 'journal' } : followed;

  const path = current.kind === 'file' ? current.path : '';
  const [shown, setShown] = useState<{ project: string; surface: Surface }>();
  const onPresented = useCallback((surface: Surface) => {
    setShown({ project: project.dir, surface });
  }, [project.dir]);
  const displayed = displayedSurface(current, shown?.project === project.dir ? shown.surface : { kind: 'journal' }, files);
  const displayedPath = displayed.kind === 'file' ? displayed.path : '';
  const displayedKind = displayed.kind === 'file' ? previewKind(displayed.path) : displayed.kind;
  const status = !showJournal && pin?.kind === 'browser' && officeScope ? '공유 브라우저 · 이 작업과 별도' : observation;
  const resume = pin ? '작업 따라가기' : '이 화면 고정';
  const web = auto.kind === 'file' && previewKind(auto.path) === 'web' ? auto.path : '';
  const closeMenu = () => { setMenu(null); menu?.focus(); };
  return (
    <section className="progress work-stage" aria-label="현재 작업" data-surface={webResults ? 'web' : displayedKind}>
      {receiptOnly && <div className="section-web-switch" role="group" aria-label="현재 실행 보기">
        <button type="button" aria-pressed={!webResults} onClick={() => setWebResults(false)}>진행·파일</button>
        <button type="button" aria-pressed={webResults} onClick={() => { setWebResults(true); closeMenu(); }}>웹 결과</button>
      </div>}
      {webResults ? !hidden && <SectionWebPreview project={project} files={files} busy={busy} /> : <>
      <header className="stage-bar">
        <button className="stage-title" aria-label="작업 화면 선택" aria-expanded={!!menu} title={displayedPath || label[displayedKind]}
          onClick={e => setMenu(menu ? null : e.currentTarget)}>
          <span className="stage-kind">{label[displayedKind]}</span>
          {displayedPath && <span className="stage-file">{displayedPath.split('/').pop()}</span>}
          <ChevronIcon />
        </button>
        <span className="stage-status" role="status" aria-atomic="true" data-following={busy && !pin && !showJournal}>
          {busy && !pin && !showJournal && <i />}<span>{displayedKind === 'journal' ? '' : status}</span>
        </span>
        {(showJournal || followed.kind !== 'journal') && <button className="stage-action stage-narrative" type="button"
          title={showJournal ? '미리보기로 돌아가기' : '진행 보기'} aria-label={showJournal ? '미리보기로 돌아가기' : '진행 보기'}
          onClick={() => setShowJournal(open => !open)}>{showJournal ? <ScreenIcon /> : <ListIcon />}
          <span>{showJournal ? '미리보기' : '진행 보기'}</span></button>}
        {!showJournal && followed.kind !== 'journal' && <button className="stage-action stage-pin" title={resume} aria-label={resume} aria-pressed={!!pin}
          onClick={() => setPin(pin ? null : displayed)}>
          {pin ? <>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
              strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 12a8 8 0 1 0 2.35-5.65L4 8.7M4 4v4.7h4.7" /><circle cx="12" cy="12" r="2" />
            </svg><span>작업 따라가기</span>
          </> : (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M14 3l7 7-2 1-2-1-4 5-1 4-7-7 4-1 5-4-1-2 1-2ZM8.5 15.5 3 21" />
            </svg>
          )}
        </button>}
        {menu && !hidden && (
          <Popover anchor={menu} onClose={closeMenu}>
            <Sources files={files} current={displayed} failed={filesAllowed && failed} officeScope={officeScope} receiptOnly={receiptOnly}
              select={s => { setShowJournal(s.kind === 'journal'); if (s.kind !== 'journal') setPin(s); closeMenu(); }} />
          </Popover>
        )}
      </header>
      <StageCanvas key={project.dir} project={project} files={files} busy={busy} hidden={hidden}
        path={path} web={web} browser={current.kind === 'browser'} journal={journal} pinned={!!pin} onPresented={onPresented} />
      </>}
    </section>
  );
}
