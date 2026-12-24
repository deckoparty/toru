import { create } from 'zustand';
import { browserCommand, browserHelper, watchBrowser, type BrowserChange } from './bridge';
import { clearBrowserAddressBarEditSession } from './orca/addressEdit';
import { classifySchemeLessLocalDevAddress, isHttpDefaultLocalHostname } from './orca/localAddress';
import { navigationAt, type Navigation } from './workStage';

// Orca BrowserBackend and browser-page-create-actions, adapted for one profile per
// Toru session. See orca/NOTICE.txt. Never persist page URLs in the conversation.
export const officeBrowser = 'office';
export const projectBrowser = (id: string) => `project:${id}`;
export interface BrowserPage { id: string; title: string; url: string; loading: boolean }
export interface Workspace { pages: BrowserPage[]; activePageId: string; navigation: Navigation | null; agentPageId?: string }
export const useBrowsers = create<Record<string, Workspace>>(() => ({}));
const get = (scope: string) => useBrowsers.getState()[scope];
const put = (scope: string, state: Workspace) => useBrowsers.setState({ [scope]: state });
const owners = new Map<string, string>();
const native = new Map<string, Promise<void>>();
const closing = new Map<string, Promise<void>>();
const idle = new Map<string, ReturnType<typeof setTimeout>>();
const reserved = new Set<string>();
function cancelIdle(id: string) {
  clearTimeout(idle.get(id));
  idle.delete(id);
}
function scheduleIdle(id: string) {
  cancelIdle(id);
  const scope = owners.get(id);
  if (!scope || get(scope)?.agentPageId === id) return;
  idle.set(id, setTimeout(() => {
    idle.delete(id);
    if (owners.has(id) && get(scope)?.agentPageId !== id) void browserCommand('idle', id).catch(() => {});
  }, 90_000));
}
let watching: ReturnType<typeof watchBrowser> | undefined;

export function browserAddress(input: string) {
  const text = input.trim();
  if (!text || /[\r\n\\]/.test(text)) throw new Error('주소를 확인해 주세요.');
  const explicit = /^https?:\/\//i.test(text);
  if (!explicit && /^[a-z][\w+.-]*:(?!\d+(?:[/?#]|$))/i.test(text)) throw new Error('지원하지 않는 주소입니다.');
  const local = classifySchemeLessLocalDevAddress(text);
  const url = local ?? new URL(explicit ? text : `https://${text}`);
  if (!explicit && !local && isHttpDefaultLocalHostname(url.hostname) && !/^[^/]+:443(?:[/?#]|$)/.test(text)) {
    url.protocol = 'http:';
  }
  if (url.username || url.password || url.hostname === 'tauri.localhost') throw new Error('열 수 없는 주소입니다.');
  return url.href;
}

export function createTab(scope: string) {
  const current = get(scope);
  const page: BrowserPage = { id: crypto.randomUUID(), url: '', title: '', loading: false };
  owners.set(page.id, scope);
  // Navigation timestamps describe session activity. Clearing one on tab switch
  // would make an auto-following work stage unmount the browser mid-click.
  put(scope, { ...current, pages: [...(current?.pages ?? []), page], activePageId: page.id, navigation: current?.navigation ?? null });
  return page.id;
}
export function activeTab(scope: string) { return get(scope)?.activePageId ?? createTab(scope); }
export function selectTab(scope: string, id: string) {
  if (owners.get(id) === scope && get(scope).activePageId !== id) {
    put(scope, { ...get(scope), activePageId: id });
  }
}
function release(id: string) {
  const pending = closing.get(id);
  if (pending) return pending;
  const ready = native.get(id);
  const done = (async () => {
    // Pipe-activated pages can exist before the user opens the preview.
    if (ready) await ready.catch(() => {});
    if (ready || reserved.has(id)) await browserCommand('close', id);
    cancelIdle(id);
    owners.delete(id);
    clearBrowserAddressBarEditSession(id);
    native.delete(id);
    reserved.delete(id);
  })().finally(() => closing.delete(id));
  closing.set(id, done);
  return done;
}
export async function closeTab(scope: string, id: string) {
  if (owners.get(id) !== scope || get(scope)?.agentPageId === id || closing.has(id)) return;
  // Keep the tab and its native handle reachable if WebView2 rejects close.
  await release(id);
  const workspace = get(scope);
  if (!workspace) return;
  const currentPages = workspace.pages;
  const nextPages = currentPages.filter(entry => entry.id !== id);
  const closedIdx = currentPages.findIndex(entry => entry.id === id);
  const nextActivePageId = workspace.activePageId === id
    ? (nextPages[closedIdx] ?? nextPages[closedIdx - 1])?.id
    : workspace.activePageId;
  put(scope, { ...workspace, pages: nextPages, activePageId: nextActivePageId });
  if (!nextActivePageId) createTab(scope);
}
export async function disposeBrowser(scope: string) {
  const workspace = get(scope);
  if (!workspace) return;
  const results = await Promise.allSettled(workspace.pages.map(page => release(page.id)));
  const remaining = workspace.pages.filter((_, i) => results[i].status === 'rejected');
  if (remaining.length) {
    put(scope, { ...workspace, pages: remaining, activePageId: remaining[0].id, agentPageId: undefined });
    throw new Error('세션 탭을 닫지 못했습니다.');
  }
  const { [scope]: _, ...rest } = useBrowsers.getState();
  useBrowsers.setState(rest, true);
}

export function applyBrowserChange({ id, kind, value }: BrowserChange) {
  const scope = owners.get(id);
  if (!scope || closing.has(id)) return;
  const workspace = get(scope);
  if (kind === 'popup') {
    if (workspace.activePageId === id) {
      const tab = createTab(scope);
      void navigateTab(tab, value).catch(() => closeTab(scope, tab)).catch(() => {});
    }
    return;
  }
  let navigation = workspace.navigation;
  const pages = workspace.pages.map(page => {
    if (page.id !== id) return page;
    if (kind === 'title') return { ...page, title: value.slice(0, 180) };
    const url = value === 'about:blank' ? '' : value;
    if (url !== page.url && id === workspace.activePageId) navigation = navigationAt(url, Date.now());
    return { ...page, url, loading: kind === 'url' ? page.loading : kind === 'start', title: kind === 'start' ? '' : page.title };
  });
  put(scope, { ...workspace, pages, navigation });
}

function observe() {
  watching ??= watchBrowser(applyBrowserChange).catch(error => { watching = undefined; throw error; });
  return watching;
}
function ensurePage(id: string): Promise<void> {
  const project = owners.get(id);
  if (!project || closing.has(id)) return Promise.reject(new Error('이미 닫힌 탭입니다.'));
  const existing = native.get(id);
  if (existing) return existing;
  const ready = observe().then(() => browserCommand('open', id, { project })).catch(error => {
    native.delete(id);
    throw error;
  });
  native.set(id, ready);
  return ready;
}
export async function showTab(id: string, bounds: number[], zoom: number, current: () => boolean) {
  await ensurePage(id);
  if (!current() || !owners.has(id) || closing.has(id)) return;
  cancelIdle(id);
  await browserCommand('show', id, { bounds, zoom });
}
export function hideTab(id: string) {
  scheduleIdle(id);
  return browserCommand('hide', id);
}
export async function navigateTab(id: string, input: string) {
  const url = browserAddress(input);
  await ensurePage(id);
  if (owners.has(id)) await browserCommand('go', id, { url });
}
export async function tabAction(id: string, action: 'back' | 'forward' | 'reload' | 'stop') {
  await ensurePage(id);
  if (owners.has(id)) await browserCommand('action', id, { action });
}
export function releaseAgent(scope: string) {
  const workspace = get(scope);
  if (!workspace?.agentPageId) return;
  put(scope, { ...workspace, agentPageId: undefined });
  scheduleIdle(workspace.agentPageId);
}
export async function prepareAgent(scope: string) {
  const id = get(scope)?.agentPageId ?? activeTab(scope);
  if (closing.has(id)) throw new Error('닫는 중인 탭입니다.');
  cancelIdle(id);
  selectTab(scope, id);
  put(scope, { ...get(scope), agentPageId: id });
  // Reserve only a logical target. The first helper invocation opens WebView2.
  const [helper] = await Promise.all([browserHelper(), observe()]);
  if (!owners.has(id) || closing.has(id)) throw new Error('이미 닫힌 세션입니다.');
  reserved.add(id);
  return { helper, project: scope, id };
}
