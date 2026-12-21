import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { readDesignImage } from '../lib/bridge';
import { isDesignPng, type DesignComparison, type DesignTarget, type VerifiedIdea } from '../lib/designComparison';
import { useStore } from '../store';
import { BackIcon, ChevronIcon, RefreshIcon, ScreenIcon } from './Icons';
import './DesignReview.css';

function DesignIcon() {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <rect x="1.8" y="4.5" width="9" height="15" rx="2.4" fill="currentColor" fillOpacity=".19" stroke="currentColor" strokeWidth="1.45" />
    <rect x="13.2" y="4.5" width="9" height="15" rx="2.4" fill="currentColor" fillOpacity=".08" stroke="currentColor" strokeWidth="1.45" />
    <path d="M4.5 13.5l1.9-2.7 1.8 2.7m8.2 2 1.9-3 1.4 1.6" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.45" />
  </svg>;
}
function Check() {
  return <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="m3.4 8.2 3.1 3 6.2-6.4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>;
}

export function DesignCard({ design, onOpen }: { design: DesignComparison; onOpen: (trigger: HTMLElement) => void }) {
  const chosen = design.options.find(o => o.path === design.choice?.path && o.sha256 === design.choice?.sha256);
  return <button type="button" className="design-card"
    aria-label={chosen ? `${design.title} 시안 다시 보기. 선택: ${chosen.label}` : `${design.title}, 시안 ${design.options.length}개 비교`}
    onClick={e => onOpen(e.currentTarget)}>
    <DesignIcon />
    <span className="design-card-caption"><b>{design.title}</b>
      <small>{chosen ? <>선택 · {chosen.label}</> : `${design.options.length}개 비교하기`}</small>
    </span>
    <ChevronIcon />
  </button>;
}

type Frame = { phase: 'loading' | 'unavailable' } | { phase: 'decoding' | 'ready'; url: string };
const loading: Frame = { phase: 'loading' };
const failed: Frame = { phase: 'unavailable' };
const stamp = (idea: VerifiedIdea) => idea.path + '\0' + idea.sha256;

export function DesignStage({ target, projectName, design, onClose, expand }: {
  target: DesignTarget; projectName: string; design: DesignComparison; onClose: () => void;
  expand?: { full: boolean; toggle: () => void };
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const groupName = useId();
  const [reload, retry] = useState(0);
  const [frames, setFrames] = useState<Record<string, Frame>>({});
  const [selected, setSelected] = useState(() => design.options.find(o => o.path === design.choice?.path && o.sha256 === design.choice?.sha256)?.path);
  const [saving, setSaving] = useState(false);
  const [note, notice] = useState('');
  const work = useRef(false);
  const known = JSON.stringify(design.options.map(o => [o.path,o.sha256]));

  useLayoutEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    let stopped = false;
    const items = JSON.parse(known) as [string,string][];
    setFrames({});
    for (const [path,sha256] of items) {
      const key = path + '\0' + sha256;
      const show = (frame: Frame) => { if (!stopped) setFrames(old => ({ ...old, [key]: frame })); };
      void readDesignImage(target.project,path,{sha256}).then(result => show(isDesignPng(result,sha256)
        ? { phase: 'decoding', url: result.data } : failed), () => show(failed));
    }
    return () => { stopped = true; };
  }, [target.project, known, reload]);

  const choice = design.options.find(o => o.path === selected);
  const allReady = design.options.every(o => frames[stamp(o)]?.phase === 'ready');
  const unavailable = design.options.some(o => frames[stamp(o)]?.phase === 'unavailable');
  const confirmed = !!choice && design.choice?.path === choice.path && design.choice.sha256 === choice.sha256;
  const save = async () => {
    if (!choice || confirmed || work.current || !allReady) return;
    work.current = true; notice(''); setSaving(true);
    try { await useStore.getState().saveDesignChoice(target,choice.path,choice.sha256); }
    catch { notice('선택을 저장하지 못했어요. 다시 시도해 주세요.'); }
    finally { work.current = false; setSaving(false); }
  };
  return <section className="design-stage" aria-labelledby={titleId} onKeyDown={e => {
    if (e.key !== 'Escape' || e.nativeEvent.isComposing || e.keyCode === 229 || work.current) return;
    e.preventDefault(); e.stopPropagation(); onClose();
  }}>
    <header className="design-stage-head">
      <button type="button" className="design-back" onClick={onClose} disabled={saving}><BackIcon />비교 닫기</button>
      <div className="design-head-actions">
        <span className="design-source" title={projectName}>{projectName}</span>
        {expand && <button type="button" className="design-secondary design-expand" aria-pressed={expand.full}
          onClick={expand.toggle}><ScreenIcon />{expand.full ? '기본 크기' : '크게 보기'}</button>}
      </div>
    </header>
    <div className="design-stage-scroll">
      <div className="design-stage-intro">
        <span className="design-stage-kind">시안 비교</span>
        <h2 id={titleId} ref={heading} tabIndex={-1}>{design.title}</h2>
      </div>
      <fieldset className="design-grid" aria-label="시안 선택" data-cols={design.options.length}>
        {design.options.map((idea, i) => {
          const key = stamp(idea);
          const frame = frames[key] ?? loading;
          const active = selected === idea.path;
          const saved = design.choice?.path === idea.path && design.choice.sha256 === idea.sha256;
          return <label className="design-option" key={key} data-selected={active || undefined} data-state={frame.phase}>
            <input type="radio" name={groupName} aria-label={idea.label} checked={active}
              disabled={saving || frame.phase !== 'ready'} onChange={() => { setSelected(idea.path); notice(''); }} />
            <span className="design-image" aria-busy={frame.phase === 'loading' || frame.phase === 'decoding'}>
              {'url' in frame ? <img src={frame.url} alt={idea.caption ? `${idea.label} — ${idea.caption}` : idea.label}
                onLoad={() => setFrames(old => ({ ...old, [key]: {phase: 'ready',url:frame.url} }))}
                onError={() => setFrames(old => ({ ...old, [key]: failed }))} />
                : <span>{frame.phase === 'loading' ? '시안 불러오는 중…' : '원본 파일을 확인할 수 없어요.'}</span>}
            </span>
            <span className="design-option-meta">
              <span className="design-option-number">{String(i + 1).padStart(2,'0')}</span>
              <span className="design-option-name"><b>{idea.label}</b>{idea.caption && <small>{idea.caption}</small>}</span>
              <span className="design-decision-mark" aria-hidden="true">{active && <Check />}</span>
              {saved && <span className="design-saved-chic"><Check />기록됨</span>}
            </span>
          </label>;
        })}
      </fieldset>
    </div>
    <footer className="design-stage-tail">
      <div>
        {note ? <span role="alert">{note}</span>
          : saving ? <span role="status">선택을 기록하고 있어요.</span>
            : unavailable ? <span role="status">파일이 바뀌었거나 열 수 없어요.</span>
            : confirmed ? <span role="status"><Check />{choice?.label} 선택을 기록했어요.</span>
              : <span>선택만 기록해요. 파일은 그대로예요.</span>}
      </div>
      {unavailable ? <button type="button" className="design-secondary" onClick={() => retry(n => n + 1)}><RefreshIcon />다시 확인</button>
        : <button type="button" className="design-confirm primary" disabled={saving || !choice || !allReady || confirmed} onClick={() => void save()}>
          {saving ? '기록하는 중…' : confirmed ? '선택 기록됨' : '이 안 선택'}
        </button>}
    </footer>
  </section>;
}
