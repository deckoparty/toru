import { useCallback, useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import type { FileEntry } from '../lib/bridge';
import type { Surface } from '../lib/workStage';
import type { Project } from '../types';
import { projectBrowser } from '../lib/browser';
import { BrowserView } from './BrowserView';
import { StagePreview } from './StagePreview';

// NUL cannot occur in a session file path.
const journalKey = '\0journal';
const browserKey = '\0browser';

interface CanvasProps {
  project: Project;
  files: FileEntry[];
  busy: boolean;
  hidden?: boolean;
  path: string;
  web: string;
  browser: boolean;
  officeScope?: boolean;
  journal: ReactNode;
  pinned: boolean;
  onPresented: (surface: Surface) => void;
}

/** Wait for decoded content, not just a filename. The old surface remains
 * behind a single incoming fade and never takes focus while it is retiring.
 * Same-file changes update in place without restarting the reveal. */
export function StageCanvas({ project, files, busy, hidden, path, web, browser, officeScope, journal, pinned, onPresented }: CanvasProps) {
  const target = path || (browser ? browserKey : journalKey);
  const [scene, setScene] = useState({ front: journalKey, back: '', arriving: false });
  const reveal = useCallback(() => {
    const animate = !hidden && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setScene(prev => prev.front === target ? prev : {
      front: target,
      arriving: animate && !browser,
      back: animate && prev.front !== browserKey && !browser ? prev.front : '',
    });
  }, [target, hidden, browser]);

  useLayoutEffect(() => { if (!path) reveal(); }, [path, reveal]);
  useLayoutEffect(() => {
    onPresented(scene.front === browserKey ? { kind: 'browser' }
      : scene.front === journalKey ? { kind: 'journal' }
      : { kind: 'file', path: scene.front });
  }, [scene.front, onPresented]);
  useEffect(() => {
    if (!scene.arriving) return;
    // Also release the retiring DOM if the window is hidden or animations are off.
    const timer = window.setTimeout(() => setScene(s => s === scene ? { ...s, back: '', arriving: false } : s), 280);
    return () => window.clearTimeout(timer);
  }, [scene]);

  const pending = scene.front !== target;
  const vacant = pending && scene.front !== journalKey && !files.some(f => f.path === scene.front);
  // Keep DOM order stable: moving a parked iframe resets its browsing context
  // (including scroll) even when its React key is unchanged.
  const layers = [...new Set([scene.back, scene.front, target, web])].sort();
  // WebView2 is a separate native window, not a CSS layer. Mount/hide it
  // immediately and never let an outgoing page cover the next session.
  return (
    <>
      {browser && !hidden && <BrowserView scope={officeScope ? undefined : projectBrowser(project.id)} />}
      <div className="stage-canvas" hidden={browser} aria-busy={pending}>
        {layers.map(source => {
          if (!source || source === browserKey || (source !== journalKey && !files.some(f => f.path === source))) return null;
          const front = source === scene.front;
          const next = source === target;
          const part = front ? (scene.arriving ? (scene.back ? 'reveal' : 'arriving') : 'front')
            : source === scene.back ? 'back' : next ? 'preparing' : 'parked';
          return (
            <div className="stage-frame" key={source} data-part={part}
              hidden={part === 'parked'} inert={!front || !next} aria-hidden={!front || !next}>
              {source === journalKey ? journal :
                <StagePreview project={project} path={source} files={files} busy={busy}
                  pinned={pinned && next} onReady={next && pending ? reveal : undefined} />}
            </div>
          );
        })}
        {pending && <Opening immediate={vacant} />}
      </div>
    </>
  );
}

function Opening({ immediate }: { immediate: boolean }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 300);
    return () => window.clearTimeout(timer);
  }, []);
  return (immediate || slow) ? <span role="status" className="stage-opening">파일 여는 중…</span> : null;
}
