import type { RefObject } from 'react';
import type { DropNavPlacement } from '../lib/dropNavigator';
import { ToolbarIcon } from './ToolbarIcon';
import { tools, type ToolId } from './tools';
import './SideRail.css';

interface Props {
  dropsOpen: boolean;
  dropsPlacement: DropNavPlacement;
  dropsRef: RefObject<HTMLButtonElement | null>;
  onDrops: () => void;
  tool?: ToolId;
  onTool: (id: ToolId) => void;
  onSettings: () => void;
}

/** 가장 왼쪽 활동 막대. 방울 패널은 바로 옆 셸 열에 붙고, 도구와 설정은 여기서 연다. */
export function SideRail({ dropsOpen, dropsPlacement, dropsRef, onDrops, tool, onTool, onSettings }: Props) {
  return <aside className="side-rail">
    <div className="rail-head" data-tauri-drag-region />
    <nav className="activity" aria-label="또르 메뉴">
      <button ref={dropsRef} type="button" className="activity-item" title="방울" aria-label="방울"
        aria-expanded={dropsOpen} aria-controls="drop-navigator" aria-haspopup={dropsPlacement === 'overlay' ? 'dialog' : undefined}
        aria-keyshortcuts="Meta+k Control+k" onClick={onDrops}><ToolbarIcon name="drop" /></button>
      {tools.map(({ id, label, Icon }) => <button key={id} type="button" className="activity-item" data-tool={id}
        title={label} aria-label={label} aria-current={tool === id ? 'page' : undefined} onClick={() => onTool(id)}><Icon /></button>)}
      <span className="activity-spacer" />
      <button type="button" className="activity-item" title="앱 설정" aria-label="설정" aria-haspopup="dialog" onClick={onSettings}>
        <ToolbarIcon name="settings" /></button>
    </nav>
  </aside>;
}
