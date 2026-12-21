import { useMemo, useState } from 'react';
import { useStore } from '../store';
import type { Project } from '../types';
import type { OfficeRun } from '../lib/officeRuns';
import { observedRequest, phaseCaption, previousPulses, safeOfficeNote, toolCaption, workPulse, type WorkPulse } from '../lib/workPulse';
import { WorkStage } from './WorkStage';
import { FolderIcon, ListIcon, MessageIcon, ScreenIcon } from './Icons';
import './WorkPulse.css';

const clock = new Intl.DateTimeFormat('ko-KR', { hour: '2-digit', minute: '2-digit' });
const date = new Intl.DateTimeFormat('ko-KR', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const phaseText: Record<WorkPulse['phase'], string> = {
  idle: '대화에서 일을 맡기면 작업 화면과 진행이 여기에 나타나요.',
  queued: '실행 차례를 기다리고 있어요.',
  working: '엔진이 보고한 활동만 표시해요.',
  answering: '응답이 오면 대화에 표시돼요.',
  done: '응답은 대화에서, 만들어진 파일은 작업 화면에서 볼 수 있어요.',
  error: '실행을 완료하지 못했어요.',
  stopped: '이 작업은 더 이상 실행하지 않아요.',
  interrupted: '저장된 대화와 작업은 남아 있어요.',
  review: '계속하려면 대화에서 확인해 주세요.',
  stopping: '이 실행을 중지하는 중이에요.',
};

function ObservedSteps({ pulse }: { pulse: WorkPulse }) {
  if (!pulse.steps.length) return null;
  return <ol className="work-pulse-steps" aria-label="엔진이 보고한 작업 기록">
    {pulse.steps.map(({kind, at, count}, i) => <li key={i + ':' + kind}>
      <span className="work-pulse-symbol" data-kind={kind} aria-hidden="true">
        {kind === 'web' ? <ScreenIcon /> : kind === 'command' || kind === 'delegate' ? <ListIcon /> : <FolderIcon />}
      </span>
      <span className="work-pulse-event">{toolCaption[kind]}{count > 1 && <small>{count}건</small>}</span>
      <time dateTime={at}>{clock.format(new Date(at))}</time>
    </li>)}
  </ol>;
}

function WorkNarrative({ pulse, run, prior }: { pulse: WorkPulse; run?: OfficeRun; prior: ReturnType<typeof previousPulses> }) {
  const [older, setOlder] = useState<number | null>(null);
  const [showOlder, setShowOlder] = useState(false);
  const summary = older === null ? pulse : prior[older]?.pulse ?? pulse;
  const note = older === null && run ? safeOfficeNote(run.state, run.note) : undefined;
  return <section className="work-pulse" aria-label="공개 작업 진행" data-phase={summary.phase}>
    <div className="work-pulse-sheet">
      <div className="work-pulse-heading">
        <span className="work-pulse-lead" aria-hidden="true"><MessageIcon /></span>
        <div><p>작업 흐름</p><h2>{phaseCaption[summary.phase]}</h2></div>
        {summary.at && <time dateTime={summary.at} title="요청 접수 시각">{clock.format(new Date(summary.at))}</time>}
      </div>
      <p className="work-pulse-explanation">{note || phaseText[summary.phase]}</p>
      <ObservedSteps pulse={summary} />
      {summary.total > 0 && <p className="work-pulse-footnote">도구 활동 {summary.total}건{summary.steps.reduce((n, s) => n + s.count, 0) < summary.total ? ' · 최근 기록만 표시' : ''}</p>}
      {prior.length > 0 && <div className="work-pulse-prior">
        <button type="button" className="work-pulse-link" aria-expanded={showOlder} onClick={() => { setShowOlder(!showOlder); setOlder(null); }}>이전 작업</button>
        {showOlder && <ul aria-label="이전 실행">
          {older !== null && <li><button type="button" className="work-pulse-link" onClick={() => setOlder(null)}>최근 작업으로</button></li>}
          {prior.map((entry,i) => <li key={entry.at + i}><button type="button" aria-pressed={older === i} onClick={() => setOlder(i)}>
            <time dateTime={entry.at}>{date.format(new Date(entry.at))}</time><span>{phaseCaption[entry.pulse.phase]}</span>
          </button></li>)}
        </ul>}
      </div>}
    </div>
  </section>;
}

export function Progress({ project, hidden, run, officeScope, receiptOnly }: { project: Project; hidden?: boolean; run?: OfficeRun; officeScope?: boolean; receiptOnly?: boolean }) {
  const projectBusy = useStore((s) => s.running.includes(project.id));
  const busy = officeScope ? run?.state === 'running' : projectBusy;
  const scoped = useMemo(() => observedRequest(project.activity, run, officeScope), [project.activity, run?.execution, officeScope]);
  const stageProject = useMemo(() => officeScope ? { ...project, activity: scoped } : project, [officeScope, project, scoped]);
  const receiptMayShowFiles = !!run?.execution && project.activity.at(-1)?.req === run.execution;
  const prior = useMemo(() => officeScope ? [] : previousPulses(project.activity), [officeScope, project.activity]);
  const latestAnswer = project.messages.at(-1)?.role === 'assistant';
  const pulse = workPulse(scoped, busy, run, !officeScope && latestAnswer, !officeScope && !!project.ask?.length);
  const context = pulse.phase === 'working' && pulse.steps.at(-1)
    ? '최근 · ' + toolCaption[pulse.steps.at(-1)!.kind] : pulse.phase === 'idle' ? '' : phaseCaption[pulse.phase];
  // Opening a previous view or reconnecting cannot retain a hand-selected
  // artifact from a different run, even when both jobs use the same Drop.
  return <WorkStage key={project.id + ':' + (run?.execution ?? run?.id ?? 'drop')} project={stageProject}
    busy={busy} hidden={hidden} officeScope={officeScope} observation={context} receiptOnly={receiptOnly} receiptMayShowFiles={receiptMayShowFiles}
    journal={<WorkNarrative pulse={pulse} run={run} prior={prior} />} />;
}
