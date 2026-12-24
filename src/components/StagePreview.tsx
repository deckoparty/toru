import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Project } from '../types';
import { mediaUrl, readDataUrl, readText, type FileEntry } from '../lib/bridge';
import { changedLines, localPage, previewHead, previewKind, previewRevision } from '../lib/preview';
import { DOC_CSS, markdownToHtml } from '../lib/render';
import { docxHtml, xlsxHtml } from '../lib/officeDocs';
import { readHwp, type HwpPages } from '../lib/hwp';
import { changedPage, readDeck, readSlide, type Deck } from '../lib/slides';
import { ChevronIcon } from './Icons';
import { DeviceBar, DeviceScreen } from './DeviceViewport';
import './stagePreview.css';

interface Props {
  project: Project;
  path: string;
  files: FileEntry[];
  busy: boolean;
  pinned?: boolean;
  onReady?: () => void;
}
type Page = { kind: 'document' | 'web'; body: string; revision: number };
type Frame =
  | { kind: 'code'; body: string; changed?: ReturnType<typeof changedLines> }
  | { kind: 'image'; body: string }
  | { kind: 'video'; body: string }
  | Page
  | { kind: 'slides'; deck: Deck; page: number }
  | { kind: 'hwp'; pages: HwpPages; page: number }
  | { kind: 'pdf'; body: string };

const base64Bytes = (url: string) => Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), c => c.charCodeAt(0));

const OFFICE_CSS = 'table{border-collapse:collapse;margin:8px 0}td{border:1px solid #ccc;padding:4px 8px;vertical-align:top;min-width:3em;white-space:pre-wrap}img{max-width:100%}';

async function loadFrame(dir: string, path: string, files: FileEntry[]): Promise<Frame> {
  const kind = previewKind(path);
  if (!files.some(f => f.path === path && !f.is_dir) || kind === 'unsupported') throw new Error();
  if (kind === 'image') {
    const body = await readDataUrl(dir, path);
    const image = new Image();
    image.src = body;
    await image.decode();
    return { kind, body };
  }
  // 같은 이름으로 다시 만든 영상도 새로 읽도록 수정 시각을 붙인다.
  if (kind === 'video') return { kind, body: `${await mediaUrl(dir, path)}?v=${files.find(f => f.path === path)!.modified}` };
  if (kind === 'slides') return { kind, deck: readDeck(await readDataUrl(dir, path)), page: 0 };
  if (kind === 'hwp') return { kind, pages: await readHwp(base64Bytes(await readDataUrl(dir, path))), page: 0 };
  if (kind === 'pdf') return { kind, body: await readDataUrl(dir, path) };
  if (kind === 'office') {
    const bytes = base64Bytes(await readDataUrl(dir, path));
    const html = /\.docx$/i.test(path) ? docxHtml(bytes) : xlsxHtml(bytes);
    return { kind: 'document', revision: 0, body: previewHead + '<style>' + DOC_CSS + OFFICE_CSS + '</style>' + html };
  }
  const text = await readText(dir, path);
  if (kind === 'web') return { kind, revision: 0, body: await localPage(text, path, files, p =>
    previewKind(p) === 'image' ? readDataUrl(dir, p) : readText(dir, p)) };
  if (kind === 'document') return { kind, revision: 0, body: previewHead + '<style>' + DOC_CSS + '</style>' + markdownToHtml(text) };
  return { kind, body: text };
}

function nextFrame(prev: Frame | undefined, next: Frame, pinned: boolean): Frame {
  if ((next.kind === 'web' || next.kind === 'document') && prev?.kind === next.kind) {
    return prev.body === next.body ? prev : { ...next, revision: prev.revision + 1 };
  }
  if (next.kind === 'code' && prev?.kind === 'code') {
    return next.body === prev.body ? prev : { ...next, changed: changedLines(prev.body, next.body) };
  }
  if (next.kind === 'slides' && prev?.kind === 'slides') {
    return { ...next, page: (pinned ? undefined : changedPage(prev.deck, next.deck)) ?? Math.min(prev.page, next.deck.paths.length - 1) };
  }
  if (next.kind === 'hwp' && prev?.kind === 'hwp') return { ...next, page: Math.min(prev.page, next.pages.count - 1) };
  return next;
}

function paintLine(line: string) {
  if (line.length > 600) return line;
  const tokens = /(\/\/.*|^\s*#.*|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\b(?:const|let|var|function|def|async|await|return|export|import|from|type|interface|if|else|for|of|in|class|new|fn|pub|use|true|false|null|None|\d+)\b)/g;
  return line.split(tokens).map((chunk, i) => {
    if (i % 2 === 0) return chunk;
    const tone = /^\s*(\/\/|#)/.test(chunk) ? 'comment' : /^["']/.test(chunk) ? 'string' : 'keyword';
    return <span className={'line-' + tone} key={i}>{chunk}</span>;
  });
}

const Code = memo(function Code({ frame, pinned }: { frame: Extract<Frame, { kind: 'code' }>; pinned: boolean }) {
  const scroll = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLDivElement>(null);
  const lines = frame.body.split('\n');
  const { start = -1, end = -1 } = frame.changed ?? {};
  useLayoutEffect(() => {
    const line = first.current, box = scroll.current;
    if (pinned || !line || !box) return;
    // Do not move the whole workspace, or jump while the user is reading.
    const delta = line.getBoundingClientRect().top - box.getBoundingClientRect().top;
    if (delta < 0 || delta + line.clientHeight > box.clientHeight) {
      box.scrollTop += delta - (box.clientHeight - line.clientHeight) / 2;
    }
  }, [frame, pinned]);
  if (lines.length > 3000 || frame.body.length > 90000) return <pre className="stage-code">{frame.body}</pre>;
  return <div ref={scroll} className="stage-code" tabIndex={0} role="region" aria-label="코드 미리보기">
    {lines.map((line, i) => <div className="code-line" key={i} ref={i === start ? first : null} data-changed={i >= start && i < end}>
      <span className="line-no" aria-hidden="true">{i + 1}</span>
      {i === start && <span className="stage-edit-mark" role="img" aria-label={`${i + 1}행부터 변경됨`} title="최근 변경 위치" />}
      <code>{paintLine(line)}</code>
    </div>)}
  </div>;
});

const Slide = memo(function Slide({ deck, page, move }: { deck: Deck; page: number; move: (i: number) => void }) {
  const slide = useMemo(() => {
    try { return readSlide(deck, page); } catch { return null; }
  }, [deck, page]);
  const k = 960 / deck.width;
  return <div className="stage-deck" role="region" tabIndex={0} aria-label="슬라이드 미리보기"
    onKeyDown={e => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (step) { e.preventDefault(); move(Math.min(deck.paths.length - 1, Math.max(0, page + step))); }
    }}>
    {slide?.layers.length ? <svg role="img" aria-label={`슬라이드 ${page + 1}`} viewBox={`0 0 960 ${deck.height * k}`}>
      <rect width="100%" height="100%" fill={slide.background} />
      {slide.layers.map((layer,i) => {
        const w = layer.w * k, h = layer.h * k;
        const align = layer.align === 'ctr' ? 'center' : layer.align === 'r' ? 'right' : 'left';
        const anchor = layer.anchor === 'ctr' ? 'center' : layer.anchor === 'b' ? 'flex-end' : 'flex-start';
        const ink = layer.ink || '#242424';
        return <g key={i} transform={`translate(${layer.x*k},${layer.y*k}) rotate(${layer.angle} ${w/2} ${h/2})`}
          fill={layer.fill || 'none'} stroke={layer.stroke || 'none'}>
          {layer.image ? <image href={layer.image} width={w} height={h} preserveAspectRatio="xMidYMid meet" />
            : layer.geometry === 'ellipse' ? <ellipse cx={w/2} cy={h/2} rx={w/2} ry={h/2} />
            : layer.geometry === 'line' ? <line x2={w} y2={h} />
            : <rect width={w} height={h} rx={layer.geometry === 'roundRect' ? Math.min(w,h)*.14 : 0} />}
          {layer.text && <foreignObject width={w} height={h}>
            <div className="stage-slide-text" style={{ color: ink, fontSize: layer.font*k, fontWeight: layer.bold ? 700 : 400, textAlign: align, justifyContent: anchor }}>
              {layer.text}
            </div>
          </foreignObject>}
        </g>;
      })}
    </svg> : <div className="stage-notice">이 슬라이드는 원본에서 확인해 주세요.</div>}
    <div className="stage-pages">
      <button aria-label="이전 슬라이드" disabled={page === 0} onClick={() => move(page - 1)}><ChevronIcon /></button>
      <span aria-live="polite">{page + 1} / {deck.paths.length}</span>
      <button aria-label="다음 슬라이드" disabled={page + 1 >= deck.paths.length} onClick={() => move(page + 1)}><ChevronIcon /></button>
    </div>
  </div>;
});

function Pager({ page, count, move }: { page: number; count: number; move: (i: number) => void }) {
  return <div className="stage-pages">
    <button aria-label="이전 쪽" disabled={page === 0} onClick={() => move(page - 1)}><ChevronIcon /></button>
    <span aria-live="polite">{page + 1} / {count}</span>
    <button aria-label="다음 쪽" disabled={page + 1 >= count} onClick={() => move(page + 1)}><ChevronIcon /></button>
  </div>;
}

/** A scriptless preview cannot communicate its load state or scroll position
 * across the sandbox. Keep the previous document painted until its successor
 * fires load, then exchange them atomically, without a second stage animation. */
function PageView({ page, path, onReady }: { page: Page; path: string; onReady?: () => void }) {
  const [painted, setPainted] = useState<Page>();
  useLayoutEffect(() => { if (painted) onReady?.(); }, [painted, onReady]);
  const frames = <div className="stage-pages-buffer">
    {(painted && painted !== page ? [painted, page] : [page]).map(item =>
      <iframe key={item.revision} className="stage-page" sandbox="" referrerPolicy="no-referrer"
        srcDoc={item.body} title={path} inert={item !== painted} aria-hidden={item !== painted}
        onLoad={() => { if (item === page) setPainted(item); }} />)}
  </div>;
  // 문서는 창 폭에 맞춰 읽고, 웹 화면만 기종 크기를 고른다.
  return page.kind === 'web' ? <><DeviceBar /><DeviceScreen>{frames}</DeviceScreen></> : frames;
}

function Preview({ project, path, files, busy, pinned = false, onReady }: Props) {
  const kind = previewKind(path);
  const revision = previewRevision(path, files);
  const [frame, setFrame] = useState<Frame>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const { dir } = project;
  const keepPosition = useRef(pinned);
  useLayoutEffect(() => { keepPosition.current = pinned; }, [pinned]);
  useLayoutEffect(() => {
    if (kind === 'unsupported' || (!frame && failed) || (frame && frame.kind !== 'web' && frame.kind !== 'document')) {
      onReady?.();
    }
  }, [kind, frame, failed, onReady]);
  useEffect(() => {
    if (kind === 'unsupported') return;
    let dead = false;
    let timer: ReturnType<typeof setTimeout>;
    let attempts = 0;
    async function load() {
      try {
        const next = await loadFrame(dir, path, files);
        if (!dead) {
          setFrame(current => nextFrame(current, next, keepPosition.current));
          setFailed(false);
        }
      } catch {
        if (dead) return;
        // Replacing a short-lived output file may briefly expose a partial ZIP / missing image.
        if (busy && attempts++ < 2) timer = setTimeout(load, 450);
        else setFailed(true);
      }
    }
    void load();
    return () => { dead = true; clearTimeout(timer); };
  }, [dir, path, kind, revision, busy, retry]);

  if (kind === 'unsupported') {
    const size = files.find(f => f.path === path)?.size;
    return <div className="stage-notice"><strong>{path.split('/').pop()}</strong>
      {size !== undefined && <small>{Math.ceil(size / 1024).toLocaleString()} KB</small>}이 파일은 미리볼 수 없어요.</div>;
  }
  const retryButton = <button onClick={() => { setRetry(r => r + 1); setFailed(false); }}>다시 시도</button>;
  if (!frame) return failed
    ? <div className="stage-notice" role="status">미리보기를 불러오지 못했어요.{retryButton}</div>
    : null;
  return <>
    {frame.kind === 'code' ? <Code frame={frame} pinned={pinned} />
      : frame.kind === 'image' ? <div className="stage-image"><img alt={path} src={frame.body} /></div>
      : frame.kind === 'video' ? <div className="stage-image"><video key={frame.body} src={frame.body} controls preload="metadata"
        aria-label={path} onError={() => setFailed(true)} /></div>
      : frame.kind === 'slides' ? <Slide deck={frame.deck} page={frame.page}
        move={page => setFrame({ ...frame, page })} />
      : frame.kind === 'hwp' ? <div className="stage-deck stage-hwp">
        <div className="stage-hwp-page" tabIndex={0}><img alt={`${path} ${frame.page + 1}쪽`} src={frame.pages.render(frame.page)} /></div>
        <Pager page={frame.page} count={frame.pages.count} move={page => setFrame({ ...frame, page })} />
      </div>
      // PDF 는 WebView 의 내장 뷰어가 그린다. sandbox 를 걸면 뷰어가 열리지 않는다.
      : frame.kind === 'pdf' ? <iframe className="stage-page" src={frame.body} title={path} />
      : <PageView page={frame} path={path} onReady={onReady} />}
    {failed && <div className="stage-stale" role="status">갱신 실패 · 이전 화면{retryButton}</div>}
  </>;
}

/** Reset synchronously on session/file switches. Same-file refreshes retain the last good frame. */
export function StagePreview(props: Props) {
  return <Preview key={JSON.stringify([props.project.id, props.project.dir, props.path])} {...props} />;
}
