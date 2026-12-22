import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ToolbarIcon } from './ToolbarIcon';
import { ChevronIcon } from './Icons';
import './Toolbox.css';

export const tools = [{ id: 'mail', label: '메일', Icon: MailIcon }] as const;
export type ToolId = (typeof tools)[number]['id'];

export function MailIcon() {
  return <svg width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.7" aria-hidden="true">
    <rect x="2.5" y="4.5" width="19" height="15" rx="3" />
    <path d="m3.5 6 7.3 6a2 2 0 0 0 2.4 0l7.3-6" />
  </svg>;
}

type Mode = 'closed' | 'hover' | 'pinned';

export function Toolbox({ active, onChoose, onOpenChange }: {
  active?: ToolId;
  onChoose: (id: ToolId) => void;
  onOpenChange: (open: boolean) => void;
}) {
  const [mode, setMode] = useState<Mode>('closed');
  const open = mode !== 'closed';
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const focusOnOpen = useRef(false);
  const focusFirst = () => root.current?.querySelector<HTMLButtonElement>('nav button')?.focus();
  useLayoutEffect(() => {
    if (open && focusOnOpen.current) { focusOnOpen.current = false; focusFirst(); }
  }, [open]);
  const timer = useRef<number | undefined>(undefined);
  const cancel = () => window.clearTimeout(timer.current);
  const close = () => { cancel(); setMode('closed'); };

  useEffect(() => {
    onOpenChange(open);
    return () => { if (open) onOpenChange(false); };
  }, [open, onOpenChange]);
  useEffect(() => {
    const outside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) close();
    };
    const escape = (event: KeyboardEvent) => {
      if (!open || event.key !== 'Escape' || event.isComposing) return;
      event.preventDefault(); event.stopPropagation();
      if (root.current?.contains(document.activeElement)) trigger.current?.focus();
      close();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape, true);
    window.addEventListener('blur', close);
    return () => {
      cancel();
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape, true);
      window.removeEventListener('blur', close);
    };
  }, [open]);

  return <div ref={root} className="toolbox" onPointerEnter={event => {
    cancel();
    if (event.pointerType === 'mouse' && !open) timer.current = window.setTimeout(() => setMode('hover'), 160);
  }} onPointerLeave={() => {
    cancel();
    if (mode === 'hover') timer.current = window.setTimeout(close, 200);
  }}>
    <button type="button" ref={trigger} className="iconbtn toolbox-trigger" aria-label="도구 상자" aria-expanded={open}
      aria-controls={open ? id : undefined} data-active={!!active} onClick={() => {
        cancel(); setMode(mode === 'pinned' ? 'closed' : 'pinned');
      }} onKeyDown={event => {
        if (event.key !== 'ArrowDown') return;
        event.preventDefault(); cancel(); setMode('pinned');
        if (open) focusFirst();
        else focusOnOpen.current = true;
      }}><ToolbarIcon name="tools" /></button>
    {open && <nav className="toolbox-list" aria-label="도구 상자" id={id} onFocus={() => { cancel(); setMode('pinned'); }}>
      <strong>도구 상자</strong>
      {tools.map(({ id, label, Icon }) => <button type="button" key={id} aria-current={active === id ? 'page' : undefined}
        onClick={() => { close(); trigger.current?.focus(); onChoose(id); }}>
        <Icon /><span>{label}</span><ChevronIcon />
      </button>)}
    </nav>}
  </div>;
}
