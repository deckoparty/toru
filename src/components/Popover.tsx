import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** Keep a nested panel by its trigger, including window resizing and list updates. */
export function Popover({ anchor, onClose, children, align = 'left', minWidth, maxWidth, maxHeight, focusWithin = false, adaptive = false, floating = false, visible = true }: {
  anchor: HTMLElement; onClose: () => void; children: ReactNode; align?: 'left' | 'right'; minWidth?: number;
  /** Caps the fitted width, so long content wraps or truncates instead of widening the panel. */
  maxWidth?: number; maxHeight?: number; focusWithin?: boolean; adaptive?: boolean; floating?: boolean; visible?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; width: number; height: number; sheet?: boolean } | null>(null);

  useLayoutEffect(() => {
    const popup = box.current;
    if (!popup) return;
    const place = () => {
      const a = anchor.getBoundingClientRect();
      const screen = window.visualViewport;
      if (adaptive && window.innerWidth <= 520) {
        const width = Math.min(440, (screen?.width ?? window.innerWidth) - 16);
        const viewportHeight = screen?.height ?? window.innerHeight;
        const height = Math.max(1, Math.min(maxHeight ?? 390, viewportHeight - 26));
        const size = Math.min(height, popup.scrollHeight + 2);
        const top = (screen?.offsetTop ?? 0) + viewportHeight - size - 12;
        const left = (screen?.offsetLeft ?? 0) + ((screen?.width ?? window.innerWidth) - width) / 2;
        setPos(current => current?.sheet && current.width === width && current.top === top && current.height === height && current.left === left
          ? current : { left, top, width, height, sheet: true });
        return;
      }
      const w = popup.offsetWidth;
      const naturalHeight = Math.min(maxHeight ?? 320, popup.scrollHeight + 2);
      const below = window.innerHeight - a.bottom - 14;
      const above = a.top - 14;
      const up = below < naturalHeight && above > below;
      const height = Math.max(0, Math.min(maxHeight ?? 320, up ? above : below));
      const left = Math.max(8, Math.min(align === 'right' ? a.right - w : a.left, window.innerWidth - w - 8));
      const top = up ? Math.max(8, a.top - Math.min(height, naturalHeight) - 6) : a.bottom + 6;
      const width = Math.min(Math.max(0, window.innerWidth - 16), Math.max(minWidth ?? 0, anchor.offsetWidth));
      setPos(current => !current?.sheet && current?.left === left && current.top === top && current.width === width && current.height === height
        ? current : { left, top, width, height });
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(anchor);
    ro.observe(popup);
    const content = popup.firstElementChild;
    if (content) ro.observe(content);
    window.addEventListener('resize', place);
    window.visualViewport?.addEventListener('resize', place);
    window.visualViewport?.addEventListener('scroll', place);
    return () => { ro.disconnect(); window.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('scroll', place);
    };
  }, [anchor, align, minWidth, maxWidth, maxHeight, adaptive]);

  const placed = !!pos;
  useLayoutEffect(() => {
    const popup = box.current;
    if (!visible || !placed || !focusWithin || !popup || popup.contains(document.activeElement)) return;
    const first = popup.querySelector<HTMLElement>('[data-popover-focus]:not([disabled])') ?? popup.querySelector<HTMLElement>('button:not([disabled]), a[href], input:not([disabled])');
    // Prefer the current session, without changing Select's own arrow-key mode.
    (popup.querySelector<HTMLElement>('[aria-current="true"]:not([disabled])') ?? first ?? popup).focus();
  }, [placed, focusWithin, visible]);

  useEffect(() => {
    if (!visible) return;
    const outside = (target: EventTarget | null) => target instanceof Node && !box.current?.contains(target) && !anchor.contains(target);
    const down = (e: PointerEvent) => { if (outside(e.target)) onClose(); };
    const focus = (e: FocusEvent) => { if (focusWithin && outside(e.target)) onClose(); };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing || e.keyCode === 229) return;
      const active = document.activeElement;
      if (document.querySelectorAll('.popover').length > 1 && active && outside(active)) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      onClose();
      if (anchor.isConnected) anchor.focus();
    };
    document.addEventListener('pointerdown', down);
    document.addEventListener('focusin', focus);
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('focusin', focus);
      document.removeEventListener('keydown', key, true);
    };
  }, [anchor, onClose, focusWithin, visible]);

  const element = (
    <div ref={box} className={pos?.sheet ? "popover popover-sheet" : "popover"} tabIndex={focusWithin && visible ? -1 : undefined}
      data-exiting={!visible || undefined} inert={!visible || undefined} aria-hidden={!visible || undefined} style={{
      left: pos?.left ?? 0, top: pos?.top ?? 0, minWidth: pos?.sheet ? undefined : pos?.width ?? minWidth, width: pos?.sheet ? pos.width : undefined,
      maxWidth: pos?.sheet ? undefined : maxWidth, maxHeight: pos?.height,
      visibility: placed ? 'visible' : 'hidden',
    }}>{children}</div>
  );
  const host = floating ? anchor.closest('.shell')?.querySelector('.shell-floats') : undefined;
  return host ? createPortal(element, host) : element;
}
