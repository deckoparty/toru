import { describe, expect, it, vi } from 'vitest';
import { createQuit, settleSave } from './shutdown';

const deferred = <T = void>() => {
  let resolve!: (value: T) => void, reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};
const tick = () => new Promise<void>(resolve => setTimeout(resolve, 0));

function harness() {
  const destroy = vi.fn(async () => {});
  const confirm = vi.fn((_quitAnyway: () => void) => {});
  let failed = false;
  const save = vi.fn(async () => {});
  const quit = createQuit({ save, saveFailed: () => failed, destroy, confirm });
  return { quit, destroy, confirm, save, fail: () => { failed = true; } };
}

describe('closing the app', () => {
  it('reports a settled save as saved, a flagged or rejected save as failed', async () => {
    await expect(settleSave(async () => {}, () => false)).resolves.toBe('saved');
    await expect(settleSave(async () => {}, () => true)).resolves.toBe('failed');
    await expect(settleSave(async () => { throw new Error('disk'); }, () => false)).resolves.toBe('failed');
  });

  it('stops waiting for a save that never settles', async () => {
    const pending = deferred();
    await expect(settleSave(() => pending.promise, () => false, 5)).resolves.toBe('timeout');
    pending.resolve();
    await tick();
  });

  it('closes the window once the record is saved, and only once', async () => {
    const { quit, destroy, save } = harness();
    await quit.run();
    await quit.run();
    expect(save).toHaveBeenCalledTimes(1);
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(quit.closing).toBe(true);
  });

  it('asks before quitting when the record could not be saved', async () => {
    const { quit, destroy, confirm, fail } = harness();
    fail();
    await quit.run();
    expect(destroy).not.toHaveBeenCalled();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(quit.busy).toBe(true);
    await quit.run(); // A second close request must not stack another prompt.
    expect(confirm).toHaveBeenCalledTimes(1);
    confirm.mock.calls[0][0]();
    await tick();
    expect(quit.busy).toBe(false);
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it('lets the user cancel the prompt and keep working', async () => {
    const { quit, destroy, confirm, fail } = harness();
    fail();
    await quit.run();
    quit.release();
    expect(quit.busy).toBe(false);
    expect(destroy).not.toHaveBeenCalled();
  });

  it('keeps the app usable when the window refuses to close', async () => {
    const destroy = vi.fn(async () => { throw new Error('denied'); });
    const quit = createQuit({ save: async () => {}, saveFailed: () => false, destroy, confirm: () => {} });
    await quit.run();
    expect(quit.closing).toBe(false);
    expect(quit.busy).toBe(false);
    await quit.run();
    expect(destroy).toHaveBeenCalledTimes(2);
  });

  it('swallows close requests while the app shows its own confirmation', async () => {
    const { quit, destroy, save } = harness();
    quit.hold();
    await quit.run();
    expect(save).not.toHaveBeenCalled();
    quit.release();
    await quit.run();
    expect(destroy).toHaveBeenCalledTimes(1);
  });
});
