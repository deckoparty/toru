import { useEffect, useMemo, useRef, useState } from 'react';
import { officeStatus } from '../lib/officeRuns';
import { sectionWorkThreads } from '../lib/sectionSessions';
import { safeOfficeNote } from '../lib/workPulse';
import { useStore } from '../store';
import { ConversationAnswer, ConversationUser, atNewest } from './ConversationParts';
import { Progress } from './Progress';
import { ChatStateIcon } from './ChatStateIcon';
import { ProjectMark } from './ProjectMark';
import './SectionWorkspace.css';

export function SectionWorkspace({ hidden, overlay }: { hidden: boolean; overlay: boolean }) {
  const { data, officeSection, openOfficeSection, submitOffice, stopOffice, resumeOffice } = useStore();
  const section = data.sections.find(item => item.id === officeSection?.id);
  const sectionId = section?.id ?? '';
  const scope = sectionId + ':' + (officeSection?.projectId ?? '');
  const projects = useMemo(() => data.projects.filter(p => p.sectionId === sectionId), [data.projects, sectionId]);
  const threads = useMemo(() => sectionId ? sectionWorkThreads(data.projects, data.office ?? [], sectionId) : [], [data.projects, data.office, sectionId]);
  const [picks, setPicks] = useState<Record<string, string | null>>({});
  const preferred = Object.hasOwn(picks, scope) ? picks[scope] : threads.find(t => t.projectId === officeSection?.projectId)?.id;
  const thread = threads.find(t => t.id === preferred);
  const project = projects.find(p => p.id === thread?.projectId);
  const active = thread?.runs.at(-1);
  const messageKey = scope + ':' + (thread?.id ?? 'new');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sending, setSending] = useState<string>();
  const draft = drafts[messageKey] ?? '';
  const log = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  useEffect(() => {
    following.current = true;
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [thread?.id, hidden]);
  useEffect(() => {
    if (!hidden && following.current && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [active?.answer, active?.state, hidden]);
  if (!section) return hidden ? null : <main className="section-workspace"><p role="status">선택한 섹션이 없어요. 내 방울에서 다시 골라 주세요.</p></main>;
  const canReply = !active || active.state === 'done';
  const canStop = active?.state === 'queued' || active?.state === 'running';
  const canResume = active && !active.reviewOnly && ['error', 'stopped', 'interrupted'].includes(active.state);
  const choose = (id: string | null) => setPicks(prev => ({ ...prev, [scope]: id }));

  const send = async () => {
    if (!draft.trim() || sending || !canReply) return;
    setSending(messageKey);
    setErrors(prev => ({ ...prev, [messageKey]: '' }));
    try {
      await submitOffice(draft, undefined, [], false, { sectionId, threadId: thread?.id });
      setDrafts(prev => ({ ...prev, [messageKey]: '' }));
    } catch (e) {
      setErrors(prev => ({ ...prev, [messageKey]: e instanceof Error ? e.message : String(e) }));
    } finally {
      setSending(undefined);
    }
  };

  return <main hidden={hidden} className="section-workspace" data-stage={!!(project && active) || undefined} aria-label={section.name + ' 작업 세션'}>
    <aside className="section-workspace-list" aria-label="섹션 세션 목록">
      <label>섹션<select value={sectionId} onChange={e => openOfficeSection(e.currentTarget.value)}>
        {data.sections.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select></label>
      <button className="section-workspace-new" type="button" aria-current={!thread || undefined} onClick={() => choose(null)}>여러 방울에 맡기기</button>
      <nav aria-label="방울별 대화 세션">
        {projects.map(p => {
          const sessions = threads.filter(t => t.projectId === p.id);
          return <section key={p.id} className="section-workspace-drop" aria-label={p.name}>
            <h3><ProjectMark space={p} size={17} />{p.name}</h3>
            {sessions.length ? <ul>{sessions.map(t => {
              const last = t.runs.at(-1)!;
              return <li key={t.id}><button type="button" className="section-thread-button"
                aria-current={thread?.id === t.id || undefined} onClick={() => choose(t.id)}>
                <span>{t.runs[0].request}</span>
                <ChatStateIcon status={officeStatus[last.state]} />
              </button></li>;
            })}</ul> : <p>아직 맡긴 일이 없어요</p>}
          </section>;
        })}
        {!projects.length && <p>이 섹션에 연결된 방울이 없어요.</p>}
      </nav>
    </aside>
    <section className="section-workspace-chat" aria-label={project ? project.name + ' 대화' : '섹션 작업 맡기기'}>
      <header><h1>{project?.name ?? section.name}</h1>
        <p>{project ? '이 대화에 맡긴 요청과 답변만 모아 봐요.' : '각 줄을 방울 이름으로 시작하면 따로 맡겨요.'}</p>
      </header>
      {thread ? <div ref={log} className="section-workspace-transcript office-messages" role="log" aria-label={project?.name + ' 대화 기록'}
        onScroll={e => { following.current = atNewest(e.currentTarget); }}>
        {thread.runs.map(run => <article key={run.id}>
          <ConversationUser at={run.at} files={run.files}>{run.request}</ConversationUser>
          {run.answer && <ConversationAnswer text={run.answer} streaming={run.state === 'running'} />}
          <p className="section-workspace-state"><ChatStateIcon status={officeStatus[run.state]} /> {safeOfficeNote(run.state, run.note)}</p>
        </article>)}
      </div> : <p className="section-workspace-intro">예: 덱코랜드 화면 수정해 줘.<br />덱코 결제 문구 검토해 줘.<br />또르 설정 정리해 줘.</p>}
      <form className="section-workspace-compose" onSubmit={e => { e.preventDefault(); void send(); }}>
        {!!errors[messageKey] && <p role="alert">{errors[messageKey]}</p>}
        <label className="section-workspace-compose-label" htmlFor="section-workspace-message">메시지</label>
        <textarea id="section-workspace-message" rows={3} maxLength={12000} value={draft}
          readOnly={sending === messageKey} onChange={e => { setDrafts(prev => ({ ...prev, [messageKey]: e.target.value })); setErrors(prev => ({ ...prev, [messageKey]: '' })); }}
          placeholder={thread ? '이 대화에 이어서 요청하기' : '방울 이름과 요청을 각각 한 줄에 적어 주세요'} />
        <div>{!canReply && <small>앞선 작업을 마친 뒤 이 대화에 이어갈 수 있어요.</small>}
          <button type="submit" className="primary" disabled={!canReply || !!sending || !draft.trim() || !projects.length}>{sending === messageKey ? '저장 중…' : '보내기'}</button>
        </div>
      </form>
    </section>
    {project && active && <section className="section-workspace-stage" aria-label={project.name + ' 실시간 작업 화면'}>
      <header><div><h2>{project.name} 작업 화면</h2><span role="status"><ChatStateIcon status={officeStatus[active.state]} /></span></div>
        {canStop && <button type="button" disabled={active.note === '중지 중…'} onClick={() => stopOffice(active.id)}>이 작업 중지</button>}
        {canResume && <button type="button" onClick={() => void resumeOffice(active.id)}>이 작업 다시 시도</button>}
      </header>
      <Progress project={project} run={active} hidden={hidden || overlay} officeScope receiptOnly />
    </section>}
  </main>;
}
