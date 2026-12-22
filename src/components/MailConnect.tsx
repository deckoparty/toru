import { useEffect, useRef, useState } from 'react';
import { inTauri } from '../lib/bridge';
import { connectGoogle, googleMode, type GoogleMode, mail } from '../lib/mail';

type Props = {
  busy: boolean;
  back: () => void;
  connect: (request: () => Promise<number>) => void;
};

export function MailConnect({ busy, back, connect }: Props) {
  const [provider, setProvider] = useState<'google' | 'icloud'>();
  const [address, setAddress] = useState('');
  const [copied, setCopied] = useState(false);
  const attempt = useRef<AbortController | null>(null);
  const url = useRef<HTMLInputElement>(null);
  useEffect(() => () => attempt.current?.abort(), []);

  const [mode, setMode] = useState<GoogleMode>();
  const [configError, setConfigError] = useState('');
  useEffect(() => {
    if (!inTauri) return;
    let active = true;
    googleMode().then(value => { if (active) setMode(value); }, reason => {
      if (active) { setConfigError(String(reason)); setMode('file'); }
    });
    return () => { active = false; };
  }, []);

  const google = (source: GoogleMode) => {
    setProvider('google'); setCopied(false);
    const controller = new AbortController();
    attempt.current = controller;
    connect(async () => {
      try {
        return await connectGoogle(controller.signal, setAddress, source);
      } finally {
        attempt.current = null;
        setAddress(''); setProvider(undefined);
      }
    });
  };

  if (provider === 'google') return <section className="mail-connect">
    <h2>Google 로그인 대기 중</h2>
    {address && <>
      <p>아래 버튼을 이 PC의 브라우저 주소창으로 끌어 놓거나, 클릭해서 주소를 복사한 뒤 붙여 넣으세요. Google에서 권한을 허용하면 또루로 돌아옵니다.</p>
      <label>일회용 로그인 주소 · 10분간 유효<input ref={url} readOnly value={address} onFocus={event => event.target.select()} /></label>
      <button className="primary mail-login-link" draggable onDragStart={event => {
        event.dataTransfer.effectAllowed = 'copyLink';
        event.dataTransfer.setData('text/uri-list', address);
        event.dataTransfer.setData('text/plain', address);
      }} onClick={async () => {
        try { await navigator.clipboard.writeText(address); setCopied(true); }
        catch { url.current?.focus(); url.current?.select(); }
      }}>{copied ? '주소 복사됨' : '로그인 주소 복사 또는 끌기'}</button>
    </>}
    <button onClick={() => attempt.current?.abort()}>로그인 취소</button>
  </section>;

  if (provider === 'icloud') return <form className="mail-connect" autoComplete="off" onSubmit={event => {
    event.preventDefault();
    const form = event.currentTarget;
    const email = form.elements.namedItem('email') as HTMLInputElement;
    const password = form.elements.namedItem('password') as HTMLInputElement;
    connect(() => mail.connectICloud(email.value, password.value));
    password.value = '';
  }}>
    <h2>iCloud Mail 연결</h2>
    <p>Apple 계정의 2단계 인증을 켜고 ‘앱 암호’를 발급받으세요. 계정 비밀번호는 입력하지 마세요.</p>
    <label>iCloud Mail 주소<input name="email" type="email" required disabled={busy} autoComplete="off" /></label>
    <label>Apple 앱 암호<input name="password" type="password" required disabled={busy} autoComplete="new-password" /></label>
    <div className="mail-bar"><button type="button" disabled={busy} onClick={() => setProvider(undefined)}>뒤로</button>
      <button type="submit" className="primary" disabled={busy}>연결</button></div>
  </form>;

  return <section className="mail-connect">
    <h2>메일 계정 추가</h2>
    <p>Gmail은 Google에서 직접 로그인하세요. 또루는 메일을 조회하고 읽음 상태를 변경합니다. 발송하거나 삭제하지 않아요.</p>
    {configError && <p role="alert">{configError}</p>}
    {mode === 'file' && <p>Google Cloud에서 받은 데스크톱 앱용 OAuth JSON 파일을 선택하세요. 파일은 이 연결에만 사용하고 복사하지 않습니다.</p>}
    {mode !== 'file' && <button disabled={busy || !mode} className="primary" onClick={() => mode && google(mode)}>Google로 로그인</button>}
    {mode === 'file' && <button disabled={busy} className="primary"
      onClick={() => google('file')}>설정 파일로 Google에 직접 연결</button>}
    <button disabled={busy || !inTauri} onClick={() => setProvider('icloud')}>iCloud Mail 연결</button>
    <p>{inTauri ? '연결 정보는 앱을 종료하면 사라집니다. 메일 본문은 Claude 요약을 직접 승인할 때만 Claude에 보냅니다.' : '브라우저 미리보기에서는 실제 계정에 로그인할 수 없어요. 데스크톱 앱에서 연결하세요.'}</p>
    <button disabled={busy} onClick={back}>취소</button>
  </section>;
}
