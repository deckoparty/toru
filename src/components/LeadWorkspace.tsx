import type { Project } from '../types';
import { officeStatus, type OfficeRun, type OfficeTurn } from '../lib/officeRuns';
import { safeOfficeNote } from '../lib/workPulse';
import { ChevronIcon } from './Icons';
import { ProjectMark } from './ProjectMark';
import './LeadWorkspace.css';

interface Props {
  turns: OfficeTurn[];
  runs: OfficeRun[];
  projects: Project[];
  direct: string[];
  onOpen: (project: string, source: HTMLElement, run?: OfficeRun) => void;
}

const active = (run: OfficeRun) => run.state === 'running' || run.state === 'queued';

export function LeadWorkspace({ turns, runs, projects, direct, onOpen }: Props) {
  const own = runs.filter(r => r.project === null);
  const current = own.filter(active);
  const latest = own.filter(r => !active(r)).at(-1);
  const pending = turns.flatMap(t => t.proposals ?? []).filter(p => p.state === 'waiting' || p.state === 'reserved');
  const assigned = new Map<string, OfficeRun>();
  for (const run of runs) {
    if (!run.project) continue;
    const prev = assigned.get(run.project);
    if (!prev || !active(prev) || run.state === 'running') assigned.set(run.project, run);
  }
  const working = new Set(direct);
  for (const [id, run] of assigned) if (active(run)) working.add(id);
  const ordered = [...projects].sort((a, b) => Number(working.has(b.id)) - Number(working.has(a.id)));

  return <div className="lead-workspace" tabIndex={0}>
    <section aria-label="메인 에이전트">
      <h2>메인 에이전트</h2>
      {!current.length && <p role="status">{working.size ? `방울 ${working.size}개에서 작업 중이에요.`
        : pending.length ? '작업 배정을 확인해 주세요.' : '새 요청을 기다리고 있어요.'}</p>}
      {(current.length ? current : latest ? [latest] : []).map(run => {
        const note = safeOfficeNote(run.state, run.note);
        return <article key={run.id}>
          <div className="lead-state" role="status" data-live={active(run) || undefined}>
            {active(run) ? '직접 처리' : '최근 작업'} · {officeStatus[run.state]}
          </div>
          <h3>{run.request}</h3>
          {note && <p>{note}</p>}
          {run.answer && <div className="lead-output" dir="auto">{run.answer}</div>}
        </article>;
      })}
    </section>
    {!!pending.length && <section aria-label="배정 대기"><h2>배정 대기</h2>
      {pending.map(item => <p key={item.id}>{item.request}</p>)}
    </section>}
    {!!ordered.length && <section aria-label="방울별 작업"><h2>방울별 작업</h2>
      {ordered.map(project => {
        const run = assigned.get(project.id);
        const independent = direct.includes(project.id);
        const preview = !independent && run && run.state !== 'review' && !run.engineIssue ? run : undefined;
        return <button type="button" key={project.id} onClick={e => onOpen(project.id, e.currentTarget, preview)}>
          <ProjectMark space={project} size={21} />
          <span>{project.name}{!independent && run && <small>{run.request}</small>}</span>
          <span className="lead-state" data-live={working.has(project.id) || undefined}>
            {independent ? '진행 중' : run ? officeStatus[run.state] : '대기'}
          </span><ChevronIcon />
        </button>;
      })}
    </section>}
  </div>;
}
