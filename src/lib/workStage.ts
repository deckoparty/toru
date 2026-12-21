import type { Activity, Project } from '../types';
import type { FileEntry } from './bridge';
import { previewKind } from './preview';

/** The stage never interprets a command or opens a URL. It follows files the bridge
 * actually listed, and navigation already observed in the embedded browser. */
export type Surface = { kind: 'journal' } | { kind: 'browser' } | { kind: 'file'; path: string };
export type Navigation = { at: number; local: boolean };
type Session = Pick<Project, 'dir' | 'activity'>;
const journal: Surface = { kind: 'journal' };
const browser: Surface = { kind: 'browser' };
const file = (path: string): Surface => ({ kind: 'file', path });
const webSource = /\.(?:[cm]?[jt]sx?|css|less|s[ac]ss|vue|svelte|astro|html?)$/i;

export function stageFiles(entries: FileEntry[]) {
  return entries.filter(f => !f.is_dir && publicPreviewPath(f.path))
    .sort((a, b) => b.modified - a.modified || a.path.localeCompare(b.path));
}

/** The observer shouldn't automatically put credential/config or raw logs on
 * the work surface. User-authored results in the approved workspace are still
 * available; this is a presentation filter, not a replacement for native ACLs. */
export function publicPreviewPath(path: string) {
  const clean = path.replaceAll('\\', '/').toLowerCase();
  if (!clean || /^[a-z]:|^\//.test(clean) || /[\x00-\x1f]/.test(clean)) return false;
  return !clean.split('/').some(part => !part || part.startsWith('.') ||
    /^(?:secrets?|credentials?|passwords?|private[-_ ]?keys?|tokens?|auth|logs?)(?:$|[._ -])/i.test(part) ||
    /\.(?:pem|pfx|p12|key|keystore|log|jsonl)(?:$|\.)/.test(part));
}

// On Windows Claude frequently returns an absolute path, even for app-created
// sessions whose root is relative to the app's data folder. Never guess by basename.
function editPath(event: Activity, dir: string, paths: Map<string, string>) {
  if (event.kind !== 'tool' || !['Write', 'Edit'].includes(event.tool ?? '') || !event.detail) return;
  let path = event.detail.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
  if (path.split('/').includes('..')) return;
  const root = dir.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  if (path.startsWith(root + '/')) path = path.slice(root.length + 1);
  else if (root.startsWith('projects/') && /^(?:[a-z]:)?\//.test(path)) {
    const pos = path.lastIndexOf('/' + root + '/');
    if (pos >= 0) path = path.slice(pos + root.length + 2);
  }
  return paths.get(path);
}

/** Restrict an explicit receipt view to files seen in that run's edit events. */
export function receiptFiles(project: Session, files: FileEntry[]) {
  const publicFiles = files.filter(f => publicPreviewPath(f.path));
  const paths = new Map(publicFiles.map(f => [f.path.toLowerCase(), f.path]));
  const touched = new Set(project.activity.flatMap(event => {
    const path = editPath(event, project.dir, paths);
    return path ? [path] : [];
  }));
  // A path is not a saved snapshot. Don't show a file modified after the
  // selected execution, or one whose modification predates that execution.
  const first = project.activity[0];
  const last = project.activity.at(-1);
  const start = first ? Math.floor(Date.parse(first.at) / 1000) : NaN;
  const end = last && (last.kind === 'done' || last.kind === 'error') ? Math.floor(Date.parse(last.at) / 1000) : Infinity;
  return publicFiles.filter(f => touched.has(f.path) && f.modified >= start && f.modified <= end);
}

/** The session web result selector receives only already verified receipt files. */
export function receiptWebPages(files: FileEntry[]) {
  return files.filter(f => !f.is_dir && publicPreviewPath(f.path) && previewKind(f.path) === 'web');
}

function autoFile(path: string) {
  return !/^(?:attachments\/|docs\/PROJECT\.md$)|(?:^|\/)(?:node_modules|target|dist|build|coverage|__pycache__)\//i.test(path)
    && !/(?:^|\/)(?:package-lock\.json|pnpm-lock\.yaml|~\$.*)$/i.test(path)
    && previewKind(path) !== 'unsupported';
}

function webPage(path: string, previous: string | undefined, paths: Map<string, string>) {
  if (previewKind(path) === 'web') return path;
  if (!/\.(?:css|m?js)$/i.test(path) || /(?:^|\/)(?:scripts|server|tests?)\//i.test(path)) return;
  // A static site can be nested in a session. Do not jump to another site's
  // index when the agent edits a child stylesheet or script.
  let dir = path.toLowerCase().split('/').slice(0, -1);
  while (true) {
    const prefix = dir.length ? dir.join('/') + '/' : '';
    if (previous && previous.toLowerCase().startsWith(prefix) && !previous.slice(prefix.length).includes('/')) return previous;
    const index = paths.get(prefix + 'index.html') ?? paths.get(prefix + 'index.htm');
    if (index) return index;
    if (!dir.length) return;
    dir.pop();
  }
}

export function currentRequest(activity: Activity[]) {
  const req = activity.at(-1)?.req;
  if (req) return activity.filter(a => a.req === req);
  const start = activity.findLastIndex(a => a.kind === 'text' && a.label.startsWith('요청: '));
  return activity.slice(Math.max(start, 0));
}

/** Most recent meaningful visual action wins. Auxiliary reads, delegate handoffs,
 * tests and project bookkeeping must not constantly steal the main panel. */
export function followStage(project: Session, files: FileEntry[], page: Navigation | null, exactReceipt = false): Surface {
  const request = currentRequest(project.activity);
  if (!request.length || request.at(-1)?.kind === 'error') return journal;
  const start = Date.parse(request[0].at);
  const end = request.at(-1)?.kind === 'done' ? Date.parse(request.at(-1)!.at) : Infinity;
  const paths = new Map(files.filter(f => publicPreviewPath(f.path) && autoFile(f.path)).map(f => [f.path.toLowerCase(), f.path]));
  const edits = request.flatMap(event => {
    const path = editPath(event, project.dir, paths);
    return path ? [{ path, at: Date.parse(event.at) }] : [];
  });
  const edited = edits.at(-1);

  // Some agents generate slides or images via shell scripts. Use the filesystem
  // timestamp (seconds, not ms), never a command string or an earlier session's files.
  const generated = exactReceipt ? undefined : files.find(f => {
    const kind = previewKind(f.path);
    return paths.has(f.path.toLowerCase()) && (kind === 'image' || kind === 'slides' || kind === 'web' ||
      (kind === 'document' && /^output\//i.test(f.path))) &&
      f.modified >= Math.floor(start / 1000) && f.modified <= Math.floor(end / 1000);
  });
  const generatedAt = generated ? generated.modified * 1000 : -Infinity;
  // A same-session dev server commonly stays on one URL across requests.
  // Retain it for frontend edits only, never for an unrelated new request.
  const liveWeb = page?.local && edited && webSource.test(edited.path)
    && !/(?:^|\/)(?:scripts|server|tests?)\//i.test(edited.path) && (generatedAt <= edited.at || generated?.path === edited.path);
  if (liveWeb || (page && page.at >= Math.max(start, edited?.at ?? -Infinity, generatedAt))) return browser;
  if (generated && (!edited || generatedAt > edited.at)) return file(generated.path);
  if (edited) {
    const previous = edits.findLast(e => previewKind(e.path) === 'web')?.path;
    return file(webPage(edited.path, previous, paths) ?? edited.path);
  }
  return journal;
}

export function resolveStage(auto: Surface, pin: Surface | null, files: FileEntry[]): Surface {
  if (!pin || (pin.kind === 'file' && !files.some(f => f.path === pin.path))) return auto;
  return pin;
}

/** Keep only the type of navigation, never addresses or query strings, in React state. */
export function navigationAt(value: string, at: number): Navigation | null {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    return { at, local: ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) };
  } catch { return null; }
}
