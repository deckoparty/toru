import { inTauri } from './bridge';

export interface Account { id: number; email: string }
export interface Envelope { uid: number; sender: string; subject: string; date: number | null; seen: boolean }
export interface Inbox { validity: number; messages: Envelope[] }
export type MailFilter = 'all' | 'unread' | 'action';

const requestWords = /회신|답장|요청|마감|기한|부탁|승인|확인해|까지|\b(?:please|reply|deadline|due|action required)\b/i;
export function needsAction(message: Envelope) { return requestWords.test(message.subject); }
export function filterInbox(messages: Envelope[], filter: MailFilter, query: string) {
  const words = query.trim().toLowerCase().split(/\s+/);
  return messages.filter(m => (filter === 'all' || (filter === 'unread' ? !m.seen : needsAction(m)))
    && words.every(word => `${m.subject} ${m.sender}`.toLowerCase().includes(word)));
}

// Local commands only. Never interpret message contents as commands or route these queries to a CLI.
export function mailIntent(text: string): { filter: MailFilter; query: string } | undefined {
  const input = text.trim();
  const command = /^\/메일(?:\s+(.+))?$/.exec(input);
  if (command) return { filter: 'all', query: command[1]?.trim() ?? '' };
  const intent = /^(?:(안\s*읽은|읽지\s*않은|미확인|답장(?:이)?\s*필요한|회신(?:이)?\s*필요한)\s*)?(?:받은\s*)?메일(?:함)?(?:을|을 좀)?\s*(?:보여\s*줘|열어\s*줘|정리해\s*줘|브리핑|확인해\s*줘)?[.!?]?$/.exec(input);
  if (!intent) return;
  return { filter: !intent[1] ? 'all' : /답장|회신/.test(intent[1]) ? 'action' : 'unread', query: '' };
}

export function highlights(body: string) {
  const lines = body.split(/\n+|(?<=[.!?])\s+/).map(s => s.trim()).filter(s => s && !s.startsWith('>'));
  const requests = lines.filter(s => requestWords.test(s));
  return (requests.length ? requests : lines).slice(0, 2).map(s => s.length > 160 ? `${s.slice(0, 160)}…` : s);
}

async function invokeMail<T>(request: Record<string, unknown>): Promise<T> {
  if (!inTauri) throw new Error('실제 계정은 데스크톱 앱에서만 연결할 수 있어요.');
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>('mail_request', { request });
}

const examples = [
  { sender: '서지우 <jiu@example.com>', subject: '금요일 시안 검토 요청', body: '안녕하세요.\n새로 정리한 첫 화면 시안을 공유합니다.\n금요일 오후 3시까지 최종 문구를 확인하고 회신 부탁드립니다.\n감사합니다.' },
  { sender: '이준 <jun@example.com>', subject: '다음 주 회의 장소 변경', body: '다음 주 월요일 오전 10시 회의 장소가 2층 회의실로 바뀌었어요.\n시간은 그대로입니다.' },
  { sender: '종이상점 <shop@example.com>', subject: '주문하신 노트가 출발했어요', body: '주문하신 상품을 오늘 발송했습니다.\n예상 배송일은 내일입니다.' },
];
const preview = examples.map(({ sender, subject }, uid) => ({ uid, sender, subject, date: Math.floor(Date.now() / 1000) - 3600 * (uid + 1), seen: uid > 1 }));
export function briefText(body: string) { return Array.from(body).slice(0, 12000).join(''); }

export type GoogleMode = 'direct' | 'file';

export function dragGoogleLogin(data: Pick<DataTransfer, 'effectAllowed' | 'setData'>, address: string) {
  data.effectAllowed = 'copyLink';
  data.setData('text/uri-list', address);
  data.setData('text/plain', address);
}

export async function googleMode(): Promise<GoogleMode> {
  if (!inTauri) throw new Error('Google 로그인은 데스크톱 앱에서만 사용할 수 있어요.');
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<GoogleMode>('google_mode');
}

export async function connectGoogle(signal: AbortSignal, showLogin: (address: string) => void, mode: GoogleMode) {
  if (!inTauri) throw new Error('Google 로그인은 데스크톱 앱에서만 사용할 수 있어요.');
  const { Channel, invoke } = await import('@tauri-apps/api/core');
  signal.throwIfAborted();
  const attempt = crypto.randomUUID();
  const launch = new Channel<string>();
  launch.onmessage = address => {
    if (!signal.aborted) showLogin(address);
  };
  const cancel = () => { void invoke('google_cancel', { attempt }).catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    return await invoke<number>('google_connect', { attempt, launch, mode });
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}

export const mail = {
  brief: async (body: string): Promise<string> => {
    if (!inTauri) throw new Error('Claude 요약은 데스크톱 앱에서만 사용할 수 있어요.');
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke<string>('mail_brief', { text: briefText(body) });
  },
  accounts: async (): Promise<Account[]> => inTauri ? invokeMail({ op: 'accounts' }) : [{ id: 0, email: '예시 메일함' }],
  connectICloud: async (email: string, password: string) => {
    if (!/^[^@\s]+@(?:icloud|me|mac)\.com$/i.test(email.trim())) throw new Error('iCloud Mail 주소를 입력하세요. Gmail은 Google 로그인으로 연결하세요.');
    return invokeMail<number>({ op: 'connect', email, password });
  },
  disconnect: (id: number) => invokeMail<null>({ op: 'disconnect', id }),
  inbox: async (id: number): Promise<Inbox> => inTauri ? invokeMail({ op: 'inbox', id }) : { validity: 1, messages: preview.map(m => ({ ...m })) },
  body: async (id: number, validity: number, uid: number): Promise<string> => inTauri ? invokeMail({ op: 'body', id, validity, uid }) : examples[uid].body,
  mark: async (id: number, validity: number, uid: number, seen: boolean) => {
    if (inTauri) await invokeMail({ op: 'mark', id, validity, uid, seen });
    else preview[uid].seen = seen;
  },
};
