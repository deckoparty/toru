import { useEffect, useState, type ReactNode, type Ref } from 'react';
import { inTauri } from '../lib/bridge';
import { ToolbarIcon } from './ToolbarIcon';
import { BackIcon } from './Icons';
import { UsageControl } from './UsageBar';

type WinAction = 'min' | 'max' | 'close';

async function currentWindow() {
  return (await import('@tauri-apps/api/window')).getCurrentWindow();
}

/** 창 제목 줄: 기본 윈도우 틀을 없애고 직접 그린다. 빈 곳을 잡고 끌면 창이 움직이고, 더블클릭하면 최대화된다. */
export function TitleBar({ title, navigation, workspaceRef, onBack, backTo = '대화', onSettings, onUsageOverlay }: { title?: ReactNode; navigation?: ReactNode; workspaceRef?: Ref<HTMLSpanElement>; onBack?: () => void; backTo?: string; onSettings: () => void; onUsageOverlay?: (open: boolean) => void }) {
  const backLabel = backTo === '대화' ? '대화로 돌아가기' : backTo + '으로 돌아가기';
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!inTauri) return;
    let off: (() => void) | undefined;
    let dead = false;
    void (async () => {
      const w = await currentWindow();
      const sync = async () => { if (!dead) setMaximized(await w.isMaximized()); };
      await sync();
      const un = await w.onResized(sync);
      if (dead) un(); else off = un;
    })();
    return () => { dead = true; off?.(); };
  }, []);

  const run = (a: WinAction) => void currentWindow().then((w) => (a === 'min' ? w.minimize() : a === 'max' ? w.toggleMaximize() : w.close()));

  return (
    <header className="titlebar" data-tauri-drag-region>
      <div className="tb-left" data-tauri-drag-region>
        {onBack && <button className="tb-nav tb-back" type="button" title={backLabel} aria-label={backLabel} onClick={onBack}><BackIcon /><span>{backTo}</span></button>}
        {navigation}
      </div>
      <div className="tb-title" data-tauri-drag-region>{title}</div>
      <div className="tb-right" data-tauri-drag-region>
        <span ref={workspaceRef} className="tb-workspace-slot" />
        <UsageControl onOpenChange={onUsageOverlay} />
        <button type="button" className="iconbtn tb-settings" title="앱 설정" aria-label="설정" aria-haspopup="dialog" onClick={onSettings}><ToolbarIcon name="settings" /></button>
        {inTauri && (
          <div className="wincontrols">
            <button type="button" aria-label="최소화" title="최소화" onClick={() => run('min')}>
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M0 5h10" stroke="currentColor" strokeWidth="1" /></svg>
            </button>
            <button type="button" aria-label={maximized ? '이전 크기로' : '최대화'} title={maximized ? '이전 크기로' : '최대화'} onClick={() => run('max')}>
              {maximized
                ? <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" aria-hidden="true"><path d="M2.5 2.5V.5h7v7h-2M.5 2.5h7v7h-7z" /></svg>
                : <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" aria-hidden="true"><rect x="0.5" y="0.5" width="9" height="9" /></svg>}
            </button>
            <button type="button" className="close" aria-label="닫기" title="닫기" onClick={() => run('close')}>
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M0 0l10 10M10 0L0 10" stroke="currentColor" strokeWidth="1" /></svg>
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
