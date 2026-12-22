import { useEffect, useRef, useState } from 'react';
import { inTauri } from '../lib/bridge';
import { filterInbox, highlights, mail, needsAction, type Account, type Inbox, type MailFilter } from '../lib/mail';
import { MailIcon } from './Toolbox';
import './MailPanel.css';

const filters = { all: '전체', unread: '안 읽음', action: '요청·기한' } as const;
const date = new Intl.DateTimeFormat('ko-KR', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export function MailPanel({ initial, onClose }: { onClose: () => void; initial?: { filter: MailFilter; query: string } }) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [id, setId] = useState<number>();
  const [adding, setAdding] = useState(false);
  const [inbox, setInbox] = useState<Inbox>();
  const [detail, setDetail] = useState<{ uid: number; body: string }>();
  const [consent, setConsent] = useState(false);
  const [brief, setBrief] = useState('');
  const panel = useRef<HTMLElement>(null);
  const reader = useRef<HTMLElement>(null);
  const origin = useRef<HTMLButtonElement>(null);
  const [query, setQuery] = useState(initial?.query ?? '');
  const [filter, setFilter] = useState<MailFilter>(initial?.filter ?? 'all');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => { panel.current?.focus(); }, []);
  useEffect(() => {
    if (!detail) return;
    reader.current?.scrollTo(0, 0);
    reader.current?.focus({ preventScroll: true });
  }, [detail]);
  const back = () => {
    setDetail(undefined); setError('');
    requestAnimationFrame(() => (origin.current?.isConnected ? origin.current : panel.current)?.focus());
  };

  async function run(action: () => Promise<void>) {
    setError(''); setBusy(true);
    try { await action(); }
    catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }
  async function select(next?: number) {
    setId(next); setDetail(undefined); setInbox(undefined); setAdding(next === undefined);
    if (next !== undefined) setInbox(await mail.inbox(next));
  }
  async function refresh(preferred?: number) {
    const list = await mail.accounts();
    setAccounts(list);
    await select(preferred ?? list[0]?.id);
  }
  useEffect(() => { void run(() => refresh()); }, []);

  const messages = inbox?.messages ?? [];
  const selected = messages.find(m => m.uid === detail?.uid);
  const visible = filterInbox(messages, filter, query);
  const change = () => {
    if (id === undefined || !inbox || !selected) return;
    void run(async () => {
      await mail.mark(id, inbox.validity, selected.uid, !selected.seen);
      setInbox({ ...inbox, messages: messages.map(m => m === selected ? { ...m, seen: !m.seen } : m) });
    });
  };

  return <main ref={panel} className="mail-panel" tabIndex={-1} aria-label="메일함" aria-busy={busy}
    data-reading={!!selected} onKeyDown={event => {
      if (event.key !== 'Escape' || event.nativeEvent.isComposing || event.defaultPrevented) return;
      if (event.target instanceof HTMLInputElement && event.target.type === 'search' && query) return;
      event.preventDefault();
      if (consent && detail) setConsent(false);
      else if (adding && accounts.length) { setError(''); setAdding(false); }
      else if (detail) back();
      else onClose();
    }}>
    <header>
      <h1><MailIcon />받은 메일</h1>
      {!inTauri && <small>예시 메일함 · 실제 계정은 데스크톱 앱에서 연결하세요.</small>}
      {!adding && id !== undefined && inTauri && <div className="mail-bar">
        <select aria-label="메일 계정" value={id} disabled={busy} onChange={e => { const next = Number(e.target.value); void run(() => select(next)); }}>
          {accounts.map(a => <option key={a.id} value={a.id}>{a.email}</option>)}
        </select>
        <button disabled={busy} onClick={() => void run(() => select(id))}>새로고침</button>
        <button disabled={busy} onClick={() => void run(async () => { await mail.disconnect(id); await refresh(); })}>연결 해제</button>
      </div>}
      {inTauri && !adding && <button disabled={busy} onClick={() => { setError(''); setDetail(undefined); setAdding(true); }}>계정 추가</button>}
    </header>
    {error && <p role="alert">{error}</p>}
    {busy && <p role="status">처리 중…</p>}
    {adding ? <form autoComplete="off" onSubmit={event => {
      event.preventDefault();
      const form = event.currentTarget;
      const email = form.elements.namedItem('email') as HTMLInputElement;
      const password = form.elements.namedItem('password') as HTMLInputElement;
      const pending = mail.connect(email.value, password.value);
      password.value = '';
      void run(async () => refresh(await pending));
    }}>
      <p>개인 Gmail 또는 iCloud Mail을 연결하세요. 2단계 인증을 켠 뒤 Google 계정의 ‘앱 비밀번호’ 또는 Apple 계정의 ‘앱 암호’를 발급받으세요.</p>
      <label>메일 주소<input name="email" type="email" required disabled={busy} autoComplete="off" /></label>
      <label>앱 전용 비밀번호<input name="password" type="password" required disabled={busy} autoComplete="new-password" placeholder="계정 비밀번호는 입력하지 마세요" /></label>
      <p>비밀번호는 저장하지 않아요. 연결이 끊기거나 앱을 종료하면 다시 연결해야 합니다. Claude 요약을 직접 승인할 때만 본문을 외부로 보내요.</p>
      <div className="mail-bar">{accounts.length > 0 && <button type="button" disabled={busy} onClick={() => { setAdding(false); setError(''); }}>취소</button>}
        <button type="submit" className="primary" disabled={busy}>연결</button></div>
    </form> : id !== undefined && inbox && <div className="mail-columns">
      <section className="mail-list" aria-label="메일 목록">
        <input aria-label="보낸 사람 또는 제목 검색" type="search" value={query} placeholder="보낸 사람 또는 제목 검색" disabled={busy} onChange={e => { setQuery(e.target.value); setDetail(undefined); setError(''); }} />
        <div className="mail-filters">{(Object.keys(filters) as MailFilter[]).map(f =>
          <button key={f} disabled={busy} aria-pressed={filter === f} onClick={() => { setFilter(f); setDetail(undefined); setError(''); }}>{filters[f]} {filterInbox(messages, f, query).length}</button>)}</div>
        <small>최근 최대 50건 · 요청과 기한은 제목에서 찾아요.</small>
        {!visible.length && <p>{messages.length ? '조건에 맞는 메일이 없어요.' : '받은 메일이 없어요.'}</p>}
        <div className="mail-rows">{visible.map(m => <button className="mail-row" key={m.uid} aria-current={selected === m || undefined} disabled={busy} data-seen={m.seen} onClick={event => {
          origin.current = event.currentTarget;
          void run(async () => {
            const body = await mail.body(id, inbox.validity, m.uid);
            setConsent(false); setBrief(''); setDetail({ uid: m.uid, body });
          });
        }}>
          <span>{!m.seen && <i aria-label="안 읽음" role="img" />}{m.sender}</span><small>{m.date && date.format(m.date * 1000)}</small>
          <strong>{needsAction(m) && <b>요청·기한 · </b>}{m.subject}</strong>
        </button>)}</div>
      </section>
      {selected && detail ? <article ref={reader} tabIndex={-1} aria-label="메일 본문">
        <div className="mail-bar"><button disabled={busy} onClick={back}>목록으로</button>
          <button disabled={busy} onClick={change}>{selected.seen ? '안 읽음으로 표시' : '읽음으로 표시'}</button></div>
        <h2 dir="auto">{selected.subject}</h2>
        <p dir="auto">{selected.sender}</p>
        <small>{selected.date && date.format(selected.date * 1000)} · 받은 계정: {accounts.find(a => a.id === id)?.email}</small>
        <div className="mail-excerpt"><strong>핵심 문장 · 자동 발췌</strong>
          {highlights(detail.body).map((line, i) => <div key={i}>{line}</div>)}
        </div>
        {brief ? <div className="mail-text"><strong>Claude 요약과 답장 초안</strong>{'\n'}{brief}</div>
          : consent ? <div className="mail-consent">
            <p>이 메일 본문 앞 12,000자까지 인용문과 개인정보를 포함해 로그인한 Claude Code로 보냅니다. 사용량이 차감될 수 있어요. 답장은 발송되지 않아요.</p>
            <div className="mail-bar"><button disabled={busy} onClick={() => setConsent(false)}>취소</button>
              <button className="primary" disabled={busy} onClick={() => void run(async () => {
                setConsent(false); setBrief(await mail.brief(detail.body));
              })}>본문 전송 및 요약</button></div>
          </div> : inTauri ? <button disabled={busy} onClick={() => setConsent(true)}>Claude로 요약과 답장 초안 작성</button>
            : <small>Claude 요약과 답장 초안은 데스크톱 앱에서만 사용할 수 있어요.</small>}
        <div className="mail-text" dir="auto">{detail.body}{detail.body.length >= 50000 && '\n[이하 생략]'}</div>
      </article> : <div className="mail-empty">
        <MailIcon /><strong>읽을 메일을 선택하세요</strong>
        <p>열어도 자동으로 읽음 처리하지 않아요.</p>
      </div>}
    </div>}
  </main>;
}
