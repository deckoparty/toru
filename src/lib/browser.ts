import { create } from 'zustand';
import { browserCommand, watchBrowser, type BrowserChange } from './bridge';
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
type Endpoint = { port: number; helper: string };
const native = new Map<string, Promise<Endpoint>>();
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
  owners.delete(id);
  clearBrowserAddressBarEditSession(id);
  const ready = native.get(id);
  native.delete(id);
  return ready?.then(() => browserCommand('close', id), () => {});
}
export function closeTab(scope: string, id: string) {
  const workspace = get(scope);
  if (!workspace || owners.get(id) !== scope || workspace.agentPageId === id) return;
  const currentPages = workspace.pages;
  const nextPages = currentPages.filter(entry => entry.id !== id);
  const closedIdx = currentPages.findIndex(entry => entry.id === id);
  const nextActivePageId = workspace.activePageId === id
    ? (nextPages[closedIdx] ?? nextPages[closedIdx - 1])?.id
    : workspace.activePageId;
  put(scope, { ...workspace, pages: nextPages, activePageId: nextActivePageId });
  if (!nextActivePageId) createTab(scope);
  return release(id);
}
export function disposeBrowser(scope: string) {
  const { [scope]: workspace, ...rest } = useBrowsers.getState();
  useBrowsers.setState(rest, true);
  return Promise.all(workspace?.pages.map(page => release(page.id)) ?? []);
}

export function applyBrowserChange({ id, kind, value }: BrowserChange) {
  const scope = owners.get(id);
  if (!scope) return;
  const workspace = get(scope);
  if (kind === 'popup') {
    if (workspace.activePageId === id && !workspace.agentPageId) {
      const tab = createTab(scope);
      void navigateTab(tab, value).catch(() => closeTab(scope, tab));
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

function ensurePage(id: string): Promise<Endpoint> {
  const project = owners.get(id);
  if (!project) return Promise.reject(new Error('이미 닫힌 탭입니다.'));
  const existing = native.get(id);
  if (existing) return existing;
  watching ??= watchBrowser(applyBrowserChange).catch(error => { watching = undefined; throw error; });
  const ready = watching.then(() => browserCommand<Endpoint>('open', id, { project })).catch(error => {
    native.delete(id);
    throw error;
  });
  native.set(id, ready);
  return ready;
}
export async function showTab(id: string, bounds: number[], current: () => boolean) {
  await ensurePage(id);
  if (current() && owners.has(id)) await browserCommand('show', id, { bounds });
}
export function hideTab(id: string) { return browserCommand('hide', id); }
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
  if (get(scope)) put(scope, { ...get(scope), agentPageId: undefined });
}
export async function prepareAgent(scope: string) {
  const id = get(scope)?.agentPageId ?? activeTab(scope);
  selectTab(scope, id);
  put(scope, { ...get(scope), agentPageId: id });
  const endpoint = await ensurePage(id);
  if (!owners.has(id)) throw new Error('이미 닫힌 세션입니다.');
  return { ...endpoint, id };
}
