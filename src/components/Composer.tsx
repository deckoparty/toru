import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { CloseIcon, PlusIcon } from './Icons';
import './Composer.css';

export interface Attachment { id: string; file: File }

interface ComposerProps {
  stopping?: boolean;
  /** In the main conversation other workers may run while you assign a new task. */
  pendingWork?: boolean;
  pulseTone?: { light: string; dark: string };
  placeholder?: string;
  scopeControl?: ReactNode;
  providerControl?: ReactNode;
  progress?: string;
  fieldRef?: RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChange: (value: string) => void;
  provider: string;
  active: boolean;
  sending: boolean;
  attachments: Attachment[];
  onFiles: (files: File[]) => void;
  onRemove: (id: string) => void;
  onSend: () => void;
  onStop: () => void;
}

// Nested rounded arcs are centered on the same point as they travel. Their
// width and opacity build toward the middle, fading both ends along the path
// (including around corners), without a bright edge over the entire field.
const EDGE_STROKES = [
  [27, .62, .10], [25, .71, .10], [22, .79, .13], [19, .89, .16],
  [16, 1, .20], [13, 1.11, .25], [10, 1.23, .28], [6.5, 1.33, .32],
] as const;

function ReplyPulse() {
  return <svg className="composer-edge" aria-hidden="true" fill="none" focusable="false">
    {EDGE_STROKES.map(([length, width, alpha]) => (
      <rect key={length} width="100%" height="100%" pathLength="100" strokeWidth={width} strokeOpacity={alpha}
        strokeDasharray={`${length} ${100 - length}`} style={{ '--edge-phase': -19 + length / 2 } as CSSProperties} />
    ))}
  </svg>;
}

// A thumbnail exists only while its file is in this draft.
function Thumbnail({ file }: { file: File }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const thumbnail = URL.createObjectURL(file);
    setUrl(thumbnail);
    return () => URL.revokeObjectURL(thumbnail);
  }, [file]);
  return <img src={url} alt="" />;
}

export function Composer({
  value, onChange, provider, active, stopping, progress, fieldRef, sending, attachments, onFiles, onRemove, onSend, onStop, pendingWork, pulseTone, placeholder, scopeControl, providerControl,
}: ComposerProps) {
  const picker = useRef<HTMLInputElement>(null);
  const ownField = useRef<HTMLTextAreaElement>(null);
  const field = fieldRef ?? ownField;
  const busy = active || sending;
  const awaiting = active || !!pendingWork;
  const canSend = !busy && (!!value.trim() || !!attachments.length);
  return <>
    <div className="composer" data-running={awaiting || undefined}
      style={pulseTone ? { '--pulse-on-light': pulseTone.light, '--pulse-on-dark': pulseTone.dark } as CSSProperties : undefined}>
      {awaiting && <ReplyPulse />}
      {attachments.length > 0 && (
        <div className="pending">
          {attachments.map(({ id, file }) => (
            <span key={id} className="pfile">
              {file.type.startsWith('image/') && <Thumbnail file={file} />}
              <span className="pname" title={file.name}>{file.name}</span>
              <button type="button" aria-label={file.name + ' 빼기'} disabled={sending} onClick={() => onRemove(id)}><CloseIcon /></button>
            </span>
          ))}
        </div>
      )}
      <textarea
        ref={field}
        rows={1}
        aria-label="메시지"
        readOnly={sending}
        value={value}
        placeholder={placeholder ?? (active ? '다음 요청을 적어 두세요' : '어떤 작업을 맡길까요?')}
        onChange={(e) => onChange(e.target.value)}
        onPaste={(e) => {
          const files = [...e.clipboardData.files];
          if (files.length) { e.preventDefault(); onFiles(files); }
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
          if (matchMedia('(pointer: coarse)').matches) return;
          e.preventDefault();
          if (canSend && !e.repeat) onSend();
        }}
      />
      <div className="composer-actions">
        <input ref={picker} type="file" multiple hidden disabled={sending} onChange={(e) => {
          onFiles([...(e.target.files ?? [])]);
          e.target.value = '';
        }} />
        <button type="button" className="iconbtn composer-add" title="파일이나 그림 올리기" aria-label="파일이나 그림 올리기" disabled={sending} onClick={() => picker.current?.click()}>
          <PlusIcon />
        </button>
        <span className="composer-state">{providerControl ?? provider}<span role="status">{sending ? ' · 첨부 중' : stopping ? ' · 중지 중' : active ? ' · ' + (progress ?? '작업 중') : ''}</span></span>
        {!busy && <span className="composer-hint">Shift + Enter 줄바꿈</span>}
        {active ? (
          <button type="button" className="send stop" aria-label="중지" title="중지" disabled={stopping} onClick={onStop}>
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><rect x="3" y="3" width="12" height="12" rx="2" fill="currentColor" /></svg>
          </button>
        ) : (
          <button type="button" className="send" aria-label="보내기" title="보내기" disabled={!canSend} onClick={() => {
            if (!matchMedia('(pointer: coarse)').matches) field.current?.focus();
            onSend();
          }}>
            <svg width="20" height="20" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.9" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M10 16V4m-5.5 5.5L10 4l5.5 5.5" />
            </svg>
          </button>
        )}
      </div>
    </div>
    {scopeControl && <div className="composer-context">{scopeControl}</div>}
  </>;
}
