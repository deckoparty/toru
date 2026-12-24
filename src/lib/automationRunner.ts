import type { Automation } from '../types';
import { previousRun } from './schedule';

/** 정해진 시각에서 이만큼 지나면 뒤늦게 실행하지 않고 놓친 것으로 남긴다. */
export const GRACE_MS = 5 * 60_000;
export const UNATTENDED = '(자동화로 실행 중이라 지켜보는 사람이 없다. 배포 · 전송 · 구매 · 삭제처럼 되돌리기 어렵거나 바깥에 영향을 주는 일은 하지 말고, 필요한 것을 보고한다.)';

export type Outcome = { state: 'done' | 'error'; note?: string };
interface Io {
  list: () => Automation[];
  now: () => Date;
  update: (id: string, patch: Partial<Automation>) => void;
  /** 실행 전에 처리한 시각을 저장해 다시 켠 앱이 같은 일을 또 하지 않게 한다. */
  persist: () => Promise<void>;
  /** 대상이 다른 일을 하는 중이면 끝날 때까지 기다린다. */
  busy: (automation: Automation) => boolean;
  run: (automation: Automation) => Promise<Outcome>;
}

export function createAutomationRunner(io: Io) {
  const waiting = new Set<string>(), running = new Set<string>();
  async function start(automation: Automation) {
    let outcome: Outcome;
    try {
      await io.persist();
      outcome = await io.run(automation);
    } catch (error) {
      outcome = { state: 'error', note: error instanceof Error ? error.message : String(error) };
    }
    running.delete(automation.id);
    io.update(automation.id, { lastRun: { at: io.now().toISOString(), ...outcome } });
  }
  return function tick() {
    const now = io.now();
    for (const automation of io.list()) {
      const { id, enabled, schedule } = automation;
      if (!enabled) { waiting.delete(id); continue; }
      const due = previousRun(schedule, now);
      if (due && due.getTime() > Date.parse(automation.handledAt ?? automation.createdAt)) {
        io.update(id, { handledAt: due.toISOString() });
        if (now.getTime() - due.getTime() <= GRACE_MS) waiting.add(id);
        else io.update(id, { lastRun: { at: due.toISOString(), state: 'missed', note: 'Toru가 꺼져 있어 실행하지 못했어요.' } });
      }
      if (waiting.has(id) && !running.has(id) && !io.busy(automation)) {
        waiting.delete(id);
        running.add(id);
        void start(automation);
      }
    }
  };
}
