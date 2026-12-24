import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { DEVICE_GROUPS, fitViewport, useViewport, viewportSize } from '../lib/viewport';
import './deviceViewport.css';

/** 화면 기종·비율 선택. 정적 미리보기와 앱 브라우저가 같은 값을 쓴다. */
export function DeviceBar() {
  const view = useViewport();
  const size = viewportSize(view);
  return <div className="devicebar" role="group" aria-label="화면 크기">
    <select aria-label="기종" value={view.device} onChange={e => view.set({
      device: e.target.value, rotated: false,
      // 직접 입력은 지금 보던 크기에서 이어서 고친다.
      ...(e.target.value === 'custom' && size),
    })}>
      <option value="fill">창에 맞춤</option>
      {DEVICE_GROUPS.map(group => <optgroup key={group.label} label={group.label}>
        {group.devices.map(d => <option key={d.id} value={d.id}>{d.name} · {d.width}×{d.height}</option>)}
      </optgroup>)}
      <option value="custom">직접 입력</option>
    </select>
    {view.device === 'custom' && <>
      <Side label="너비" value={view.width} commit={width => view.set({ width, rotated: false })} />
      <span aria-hidden="true">×</span>
      <Side label="높이" value={view.height} commit={height => view.set({ height, rotated: false })} />
    </>}
    {size && <>
      <button type="button" aria-pressed={view.rotated} onClick={() => view.set({ rotated: !view.rotated })}>가로·세로 전환</button>
      <span className="devicebar-size">{size.width}×{size.height}</span>
    </>}
  </div>;
}

function Side({ label, value, commit }: { label: string; value: number; commit: (value: number) => void }) {
  return <input key={value} type="number" min={240} max={3840} aria-label={label} defaultValue={value}
    onBlur={e => { if (e.target.value) commit(e.target.valueAsNumber); }}
    onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}

/** Lays the preview out at the device size, then scales it into the panel.
 * The child stays mounted when the size changes, so a page keeps its state. */
export function DeviceScreen({ children }: { children: ReactNode }) {
  const view = useViewport();
  const size = viewportSize(view);
  const box = useRef<HTMLDivElement>(null);
  const [panel, setPanel] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = box.current!;
    const measure = () => setPanel({ width: el.clientWidth, height: el.clientHeight });
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const fit = size && panel.width ? fitViewport(panel, size) : undefined;
  return <div ref={box} className="device-panel" data-device={!!size || undefined}>
    <div className="device-screen" style={size && fit ? {
      left: fit.x, top: fit.y, width: size.width, height: size.height, transform: `scale(${fit.scale})`,
    } : undefined}>{children}</div>
  </div>;
}
