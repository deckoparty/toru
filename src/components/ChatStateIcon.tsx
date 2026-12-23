import { officeStatus } from '../lib/officeRuns';
import './ChatStateIcon.css';

function tone(status: string) {
  switch (status) {
    case officeStatus.running: case '답변 중': return 'running';
    case officeStatus.error: return 'error';
    case officeStatus.review: case officeStatus.interrupted:
    case '입력 필요': case '배정 필요': case '확인 필요': return 'attention';
    default: return 'neutral';
  }
}

export function ChatStateIcon({ status }: { status: string }) {
  return <small className="chat-state-icon" data-tone={tone(status)} role="img" aria-label={status} title={status} />;
}
