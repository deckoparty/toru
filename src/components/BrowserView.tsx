import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { inTauri } from '../lib/bridge';
import {
  activeTab, closeTab, createTab, hideTab, navigateTab, officeBrowser, selectTab, showTab,
  tabAction, useBrowsers, type BrowserPage,
} from '../lib/browser';
import { fitViewport, useViewport, viewportSize } from '../lib/viewport';
import { DeviceBar } from './DeviceViewport';
import { consumeBrowserAddressBarEditSession, saveBrowserAddressBarEditSession } from '../lib/orca/addressEdit';
import { BackIcon, ChevronIcon, CloseIcon, IconButton, PlusIcon, RefreshIcon, StopIcon } from './Icons';

// Native child surfaces sit above the React tree. Hide them during overlays and
// update geometry on layout/scroll, including a moving or resizing office pane.
function NativePage({ id }: { id: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [error, setError] = useState(false);
  const view = useViewport();
  useLayoutEffect(() => {
    const el = box.current;
    if (!inTauri || !el || error) return;
    let version = 0, last = '', frame = 0;
    const hide = () => void hideTab(id).catch(() => {});
    function sync() {
      const r = el!.getBoundingClientRect();
      const hidden = !r.width || !r.height || document.hidden || document.querySelector('.overlay, .popover');
      // A device size is the page's CSS viewport: shrink the view and zoom out together.
      const size = viewportSize(view);
      const fit = size && !hidden ? fitViewport(r, size, .25) : undefined;
      const bounds = fit ? [r.x + fit.x, r.y + fit.y, fit.width, fit.height] : [r.x, r.y, r.width, r.height];
      const zoom = fit?.scale ?? 1;
      const key = hidden ? 'hidden' : [...bounds, zoom].join(',');
      if (last === key) return;
      last = key;
      const ticket = ++version;
      if (hidden) return hide();
      const current = () => ticket === version;
      void showTab(id, bounds, zoom, current).catch(() => { if (current()) setError(true); });
    }
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(sync);
    }
    const resize = new ResizeObserver(sync);
    resize.observe(el);
    const changes = new MutationObserver(schedule);
    changes.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
    const events = ['scroll', 'resize', 'transitionend', 'animationend', 'visibilitychange'];
    events.forEach(event => window.addEventListener(event, schedule, true));
    sync();
    return () => {
      version++;
      resize.disconnect(); changes.disconnect(); cancelAnimationFrame(frame);
      events.forEach(event => window.removeEventListener(event, schedule, true));
      hide();
    };
  }, [id, error, view]);
  return <div ref={box} className="browserview">
    {error && <div className="stage-notice" role="status">브라우저를 표시하지 못했어요.
      <button onClick={() => setError(false)}>다시 시도</button></div>}
    {!inTauri && <p className="empty">실제 앱에서는 이 자리에 브라우저가 나옵니다.</p>}
  </div>;
}

function PageBar({ page }: { page: BrowserPage }) {
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const submitted = useRef(false);
  const [error, setError] = useState(false);
  const { id, url, loading } = page;
  useLayoutEffect(() => {
    const el = input.current!;
    const edit = consumeBrowserAddressBarEditSession(id);
    if (edit) {
      setDraft(edit.draft);
      el.value = edit.draft;
      el.focus();
      el.setSelectionRange(edit.selection.start, edit.selection.end, edit.selection.direction);
    }
    return () => {
      if (document.activeElement !== el) return;
      saveBrowserAddressBarEditSession(id, {
        draft: el.value, suggestionsOpen: false, preview: null,
        selection: { start: el.selectionStart ?? 0, end: el.selectionEnd ?? 0, direction: el.selectionDirection ?? 'none' },
      });
    };
  }, [id]);
  useEffect(() => {
    setError(false);
    if (document.activeElement !== input.current) setDraft(null);
  }, [url]);
  const run = (action: Promise<void>) => { setError(false); void action.catch(() => setError(true)); };
  const go = () => {
    const value = (draft ?? url).trim();
    if (!value || !inTauri) return;
    setError(false);
    submitted.current = true;
    void navigateTab(id, value).then(() => {
      if (submitted.current) setDraft(null);
    }, () => { if (submitted.current) setError(true); });
  };
  return <>
    <div className="browserbar">
      <IconButton label="뒤로" onClick={() => run(tabAction(id, 'back'))}><BackIcon /></IconButton>
      <IconButton label="앞으로" onClick={() => run(tabAction(id, 'forward'))}><ChevronIcon /></IconButton>
      <IconButton label={loading ? '로드 중지' : '새로고침'} onClick={() => run(tabAction(id, loading ? 'stop' : 'reload'))}>
        {loading ? <StopIcon /> : <RefreshIcon />}
      </IconButton>
      <input ref={input} className="addr" aria-label="브라우저 주소" autoComplete="off" value={draft ?? url}
        placeholder="주소를 입력하세요" spellCheck={false}
        onChange={e => { submitted.current = false; setDraft(e.target.value); }}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Enter') { go(); e.currentTarget.blur(); }
          if (e.key === 'Escape') { submitted.current = false; setDraft(null); setError(false); e.currentTarget.blur(); }
        }} />
      <button onClick={go} disabled={!(draft ?? url).trim()}>이동</button>
      {loading && <span aria-hidden="true" className="browser-visit" />}
    </div>
    {error && <p role="status" className="browser-error">페이지를 열지 못했어요. 주소를 확인해 주세요.</p>}
  </>;
}

export function BrowserView({ scope = officeBrowser }: { scope?: string }) {
  const workspace = useBrowsers(s => s[scope]);
  const strip = useRef<HTMLDivElement>(null);
  const active = workspace?.pages.find(page => page.id === workspace.activePageId);
  const [closeError, setCloseError] = useState(false);
  useLayoutEffect(() => { activeTab(scope); }, [scope]);
  useLayoutEffect(() => {
    strip.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active?.id]);
  if (!active) return null;
  return <div className="browserpane">
    <div className="browser-tabs" role="group" aria-label="브라우저 탭">
      <div className="browser-strip" ref={strip}>
        {workspace.pages.map(page => {
          const name = page.title || page.url || '새 탭';
          return <div key={page.id} className="browser-tab" data-active={page.id === active.id}>
            <button className="tab-name" aria-current={page.id === active.id ? 'page' : undefined} title={name}
              onClick={() => selectTab(scope, page.id)}>{name}</button>
            {workspace.agentPageId === page.id ? <span>작업 중</span> :
              <IconButton label={`${name} 닫기`} onClick={() => {
                setCloseError(false);
                void closeTab(scope, page.id).catch(() => setCloseError(true));
              }}><CloseIcon /></IconButton>}
          </div>;
        })}
      </div>
      <IconButton label="새 탭 열기" onClick={() => createTab(scope)}><PlusIcon /></IconButton>
    </div>
    {closeError && <p role="status" className="browser-error">탭을 닫지 못했어요.</p>}
    <PageBar key={active.id} page={active} />
    <DeviceBar />
    <NativePage key={`view-${active.id}`} id={active.id} />
  </div>;
}
