import { useEffect, useMemo, useState } from 'react';
import type { FileEntry } from '../lib/bridge';
import { receiptWebPages } from '../lib/workStage';
import type { Project } from '../types';
import { StagePreview } from './StagePreview';
import './sectionWebPreview.css';

interface Props { project: Project; files: FileEntry[]; busy: boolean }

/** A viewer for confirmed receipt artifacts, never the shared native browser.
 * StagePreview uses a scriptless opaque origin with no network or parent access. */
function ReceiptPage({ project, files, busy }: Props) {
  const pages = useMemo(() => receiptWebPages(files), [files]);
  const [choice, setChoice] = useState('');
  const path = pages.find(page => page.path === choice)?.path;
  useEffect(() => { if (choice && !path) setChoice(''); }, [choice, path]);
  const change = project.activity.findLast(event =>
    event.kind === 'tool' && (event.tool === 'Edit' || event.tool === 'Write'))?.id;

  return <section className="section-web-results" aria-label="이 작업의 웹 결과">
    <header>
      <label>이 작업의 HTML 페이지
        <select value={path ?? ''} disabled={!pages.length} onChange={e => setChoice(e.target.value)}>
          <option value="">페이지를 골라 주세요</option>
          {pages.map(page => <option key={page.path} value={page.path}>{page.path}</option>)}
        </select>
      </label>
      <p>이 실행의 로컬 파일만 표시해요. 스크립트나 외부 연결은 실행하지 않아요.</p>
    </header>
    <div className="section-web-document">
      {path ? <StagePreview project={project} path={path} files={files} busy={busy} pinned refreshToken={change} />
        : <p className="stage-notice" role="status">{pages.length
          ? '위에서 보고 싶은 페이지를 골라 주세요.'
          : '이 실행에서 미리 볼 HTML 페이지가 없어요.'}</p>}
    </div>
  </section>;
}

export function SectionWebPreview(props: Props) {
  // Switching projects/receipts destroys the previous iframe and its selection,
  // even when another run produced the exact same relative filename.
  return <ReceiptPage key={JSON.stringify([props.project.id, props.project.activity[0]?.req])} {...props} />;
}
