import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  activeTab, applyBrowserChange, browserAddress, closeTab, createTab, disposeBrowser,
  hideTab, navigateTab, officeBrowser, prepareAgent, projectBrowser, releaseAgent, selectTab, showTab, useBrowsers,
} from './browser';

const invoke = vi.hoisted(() => vi.fn(async (_cmd: string, _id: string, _args?: unknown) => {}));
vi.mock('./bridge', () => ({ browserCommand: invoke, browserHelper: async () => 'helper', watchBrowser: async () => () => {} }));
const a = projectBrowser('one'), b = projectBrowser('two');
const state = (scope: string) => useBrowsers.getState()[scope];

afterEach(async () => {
  await Promise.all(Object.keys(useBrowsers.getState()).map(disposeBrowser));
  invoke.mockClear();
  vi.useRealTimers();
});

describe('session browser', () => {
  it('keeps the office, session and sibling tab separate, including late events', async () => {
    const first = activeTab(a), other = activeTab(b), home = activeTab(officeBrowser);
    const second = createTab(a);
    applyBrowserChange({ id: first, kind: 'start', value: 'https://a.example' });
    applyBrowserChange({ id: other, kind: 'url', value: 'http://localhost:2222/app' });
    selectTab(a, other);
    expect(activeTab(a)).toBe(second);
    expect(state(a).navigation).toBeNull();
    expect(state(b).navigation?.local).toBe(true);
    expect(state(officeBrowser).pages[0]).toMatchObject({ id: home, url: '' });
    await disposeBrowser(a);
    applyBrowserChange({ id: first, kind: 'popup', value: 'https://a.example' });
    expect(state(a)).toBeUndefined();
    expect(activeTab(b)).toBe(other);
  });

  it('closes to the right, then left, and replaces the last page with a fresh blank', async () => {
    const left = activeTab(a), middle = createTab(a), right = createTab(a);
    selectTab(a, middle);
    await closeTab(a, middle);
    expect(activeTab(a)).toBe(right);
    await closeTab(a, right);
    expect(activeTab(a)).toBe(left);
    await closeTab(a, left);
    expect(activeTab(a)).not.toBe(left);
    expect(state(a).pages).toHaveLength(1);
  });

  it('does not drop the followed browser when switching or closing tabs', async () => {
    const id = activeTab(a);
    applyBrowserChange({ id, kind: 'url', value: 'http://localhost:8080/' });
    const activity = state(a).navigation;
    expect(activity?.local).toBe(true);
    const second = createTab(a);
    expect(state(a).navigation).toEqual(activity);
    selectTab(a, id);
    await closeTab(a, second);
    expect(state(a).navigation).toEqual(activity);
  });

  it('pins the agent page through user tab changes and login continuation', async () => {
    const first = activeTab(a);
    const [one, two] = await Promise.all([prepareAgent(a), prepareAgent(b)]);
    expect(one.id).not.toBe(two.id);
    expect(one.project).toBe(a);
    expect(two.project).toBe(b);
    expect(invoke).not.toHaveBeenCalled();
    const next = createTab(a);
    await closeTab(a, first);
    expect(await prepareAgent(a)).toEqual(one);
    expect(activeTab(a)).toBe(first);
    releaseAgent(a);
    await closeTab(a, first);
    expect(activeTab(a)).toBe(next);
    expect(invoke).toHaveBeenCalledWith('close', first);
    expect(state(b).agentPageId).toBe(two.id);
  });

  it('keeps a failed close reachable for retry', async () => {
    const id = activeTab(a);
    await navigateTab(id, 'example.org');
    invoke.mockRejectedValueOnce(new Error('native close failed'));
    await expect(closeTab(a, id)).rejects.toThrow('native close failed');
    expect(activeTab(a)).toBe(id);
    await closeTab(a, id);
    expect(activeTab(a)).not.toBe(id);
    expect(invoke.mock.calls.filter(([cmd]) => cmd === 'close')).toHaveLength(2);
  });

  it('allows a popup in the visible session without changing the login target', async () => {
    const { id } = await prepareAgent(a);
    applyBrowserChange({ id, kind: 'popup', value: 'https://example.org/login' });
    const popup = activeTab(a);
    expect(popup).not.toBe(id);
    expect(state(a).agentPageId).toBe(id);
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('go', popup, { url: 'https://example.org/login' }));
    await closeTab(a, popup);
    expect(activeTab(a)).toBe(id);
  });

  it('suspends only after the tab stays hidden and any agent handoff ends', async () => {
    vi.useFakeTimers();
    const id = activeTab(a);
    await showTab(id, [0, 0, 400, 300], 1, () => true);
    await hideTab(id);
    await vi.advanceTimersByTimeAsync(89_999);
    await showTab(id, [0, 0, 400, 300], 1, () => true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(invoke).not.toHaveBeenCalledWith('idle', id);
    await prepareAgent(a);
    await hideTab(id);
    await vi.advanceTimersByTimeAsync(100_000);
    expect(invoke).not.toHaveBeenCalledWith('idle', id);
    releaseAgent(a);
    await vi.advanceTimersByTimeAsync(90_000);
    expect(invoke).toHaveBeenCalledWith('idle', id);
  });

  it('creates once, drops stale show requests and forwards only normalized addresses', async () => {
    const id = activeTab(a);
    await Promise.all([showTab(id, [0, 0, 200, 100], 1, () => false), navigateTab(id, 'localhost:5173')]);
    expect(invoke.mock.calls).toEqual([['open', id, { project: a }], ['go', id, { url: 'http://localhost:5173/' }]]);
    applyBrowserChange({ id, kind: 'start', value: 'http://localhost:5173/' });
    applyBrowserChange({ id, kind: 'title', value: '작업' });
    applyBrowserChange({ id, kind: 'finish', value: 'http://localhost:5173/' });
    applyBrowserChange({ id, kind: 'url', value: 'http://localhost:5173/#next' });
    expect(state(a).pages[0]).toMatchObject({ title: '작업', loading: false, url: 'http://localhost:5173/#next' });
  });

  it('tears down a pending native page instead of showing it after deletion', async () => {
    const id = activeTab(a);
    await Promise.all([showTab(id, [0, 0, 100, 100], 1, () => true), disposeBrowser(a)]);
    expect(invoke.mock.calls.map(([cmd]) => cmd)).toEqual(['open', 'close']);
    await expect(navigateTab(id, 'example.org')).rejects.toThrow();
  });

  it('chooses HTTPS except for local development and blocks non-web destinations', () => {
    expect(browserAddress('example.org')).toBe('https://example.org/');
    expect(browserAddress('127.0.0.1:5173/a')).toBe('http://127.0.0.1:5173/a');
    expect(browserAddress('[::1]:3000')).toBe('http://[::1]:3000/');
    expect(browserAddress('https://localhost:3010')).toBe('https://localhost:3010/');
    for (const url of ['file:///tmp/test', 'javascript:alert(1)', 'data:text/plain,x', 'https://tauri.localhost', 'https://u:p@example.org']) {
      expect(() => browserAddress(url)).toThrow();
    }
  });
});
