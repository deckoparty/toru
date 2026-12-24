/** Time the latest save may take before closing asks the user what to do. */
export const SAVE_TIMEOUT_MS = 4000;

export type SaveOutcome = 'saved' | 'failed' | 'timeout';

/** Waits for the latest save attempt. A save that never settles must not hold the window hostage. */
export async function settleSave(save: () => Promise<unknown>, failed: () => boolean, timeoutMs = SAVE_TIMEOUT_MS): Promise<SaveOutcome> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<SaveOutcome>(resolve => { timer = setTimeout(() => resolve('timeout'), timeoutMs); });
  try {
    const attempt: Promise<SaveOutcome> = Promise.resolve().then(save)
      .then(() => failed() ? 'failed' : 'saved', () => 'failed');
    return await Promise.race([attempt, timeout]);
  } finally { clearTimeout(timer); }
}

export interface QuitHandlers {
  /** Starts or joins the pending save. A rejection counts as a failed save. */
  save: () => Promise<unknown>;
  saveFailed: () => boolean;
  /** Closes the window for good. A rejection keeps the app usable so the user can retry or keep working. */
  destroy: () => Promise<void>;
  /** Asks whether to quit without a confirmed save. */
  confirm: (quitAnyway: () => void) => void;
}

/**
 * One close request at a time. While a save, a prompt or the final destroy is in
 * flight, later requests are swallowed instead of stacking dialogs.
 */
export function createQuit(handlers: QuitHandlers) {
  let closing = false;
  let busy = false;
  const release = () => { busy = false; };
  const finish = async () => {
    if (closing) return;
    closing = true;
    try { await handlers.destroy(); }
    catch { closing = false; busy = false; }
  };
  const run = async () => {
    if (closing || busy) return;
    busy = true;
    const outcome = await settleSave(handlers.save, handlers.saveFailed);
    busy = false;
    if (outcome === 'saved') { await finish(); return; }
    // The prompt owns the gate until it is answered or cancelled.
    busy = true;
    handlers.confirm(() => { busy = false; void finish(); });
  };
  return {
    run,
    /** Holds the gate while the app shows one of its own confirmations. */
    hold: () => { busy = true; },
    release,
    get closing() { return closing; },
    get busy() { return busy; },
  };
}
export type Quit = ReturnType<typeof createQuit>;
