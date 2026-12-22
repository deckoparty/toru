import { expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { target, execute, endpoint } from '../../src-tauri/resources/toru-browser.cjs';

const id = 'f6331cab-7742-4d86-b178-f32391f2c443';
const page = marker => ({ evaluate: async () => marker, setDefaultTimeout: vi.fn() });
const chromium = pages => ({ connectOverCDP: vi.fn(async () => ({ contexts: () => [{ pages: () => pages }] })) });

it('reads only the local Toru worker pipe and acknowledges a split endpoint response', async () => {
  const socket = Object.assign(new EventEmitter(), { setTimeout: vi.fn(), end: vi.fn() });
  const connect = vi.fn(() => socket);
  await expect(endpoint('other', connect)).rejects.toThrow();
  expect(connect).not.toHaveBeenCalled();
  const response = endpoint(String.raw`\\.\pipe\toru-browser-${id}`, connect);
  socket.emit('data', '8412 ');
  socket.emit('data', id + '\n');
  await expect(response).resolves.toEqual(['8412', id]);
  expect(socket.end).toHaveBeenCalledWith('1');
});

it('connects to the exact tagged page, not the first available CDP target', async () => {
  const selected = page(id);
  const driver = chromium([page('wrong'), selected]);
  expect(await target(driver, '8412', id)).toBe(selected);
  expect(driver.connectOverCDP).toHaveBeenCalledWith('http://127.0.0.1:8412', expect.anything());
  for (const pages of [[], [page('other')], [selected, page(id)]]) {
    await expect(target(chromium(pages), '8412', id)).rejects.toThrow();
  }
  await expect(target(driver, '8412/path', id)).rejects.toThrow();
  expect(driver.connectOverCDP).toHaveBeenCalledTimes(1);
});

it('limits commands to the bound page and rejects non-web navigation', async () => {
  const click = vi.fn();
  const selected = { goto: vi.fn(), title: async () => 'ok', locator: vi.fn(() => ({ click })) };
  await expect(execute(selected, 'open', 'file:///tmp/x')).rejects.toThrow();
  expect(selected.goto).not.toHaveBeenCalled();
  await expect(execute(selected, 'click', '#save')).resolves.toBe('ok');
  expect(selected.locator).toHaveBeenCalledWith('#save');
  expect(click).toHaveBeenCalledTimes(1);
  await expect(execute(selected, 'close')).rejects.toThrow();
});
