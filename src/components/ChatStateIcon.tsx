import { officeStatus } from '../lib/officeRuns';
import './ChatStateIcon.css';

const symbols = {
  running: <><path d="M10 2a8 8 0 1 1-6.9 4" /><path d="m8 6.5 5 3.5-5 3.5z" fill="currentColor" stroke="none" /></>,
  queued: <><circle cx="10" cy="10" r="7.5" /><path d="M10 5.5V10l3 2" /></>,
  done: <path d="m4 10 4 4 8-9" />,
  error: <><circle cx="10" cy="10" r="7.5" /><path d="m7.5 7.5 5 5m0-5-5 5" /></>,
  stopping: <><circle cx="10" cy="10" r="7.5" /><rect x="7" y="7" width="6" height="6" rx="1" fill="currentColor" stroke="none" /></>,
  stopped: <rect x="5" y="5" width="10" height="10" rx="1" />,
  interrupted: <><path d="M3 8a7 7 0 1 1 .5 5M3 3v5h5" /><path d="M10 7v3l2 1" /></>,
  review: <><path d="M10 2 18 10 10 18 2 10Z" /><path d="M10 6.5v4m0 3h.01" /></>,
  input: <path d="M3 3.5h14v10H9l-5 3.5v-3.5H3zM7 8.5h6" />,
  route: <path d="M4 16v-3q0-3 3-3h6q3 0 3-3V3m-3 3 3-3 3 3M4 13V3L1 6m3-3 3 3" />,
};
type SymbolName = keyof typeof symbols;
const states: Record<string, SymbolName> = {
  '답변 중': 'running', '중지 중…': 'stopping',
  [officeStatus.running]: 'running', [officeStatus.queued]: 'queued', [officeStatus.done]: 'done',
  [officeStatus.error]: 'error', [officeStatus.stopped]: 'stopped', [officeStatus.interrupted]: 'interrupted',
  [officeStatus.review]: 'review', '입력 필요': 'input', '배정 필요': 'route', '확인 필요': 'review', '대기': 'queued',
};

export function ChatStateIcon({ status }: { status: string }) {
  const state = states[status] ?? 'review';
  return <small className="chat-state-icon" data-state={state} role="img" aria-label={status} title={status}>
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{symbols[state]}</svg>
  </small>;
}
