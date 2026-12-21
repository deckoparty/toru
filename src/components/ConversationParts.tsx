import type { ReactNode } from 'react';
import type { ChatMessage, Project } from '../types';
import type { AgentMood, AgentProfile } from '../lib/persona';
import { agentName } from '../lib/persona';
import { Answer } from './Answer';
import { publicDesignText } from '../lib/designComparison';
import { ChevronIcon, ClipIcon } from './Icons';
import { PersonalAgent } from './PersonalAgent';
import { ProjectMark } from './ProjectMark';
import './ConversationParts.css';

export const welcomePrompt = '무엇을 맡길까요?';
export const draftPrompt = (empty: boolean) => empty ? '할 일이나 궁금한 걸 적어 보세요.' : '이어서 말하거나 새 일을 맡겨 보세요';
export const atNewest = (host: HTMLElement) => host.scrollHeight - host.scrollTop - host.clientHeight < 42;

export function ConversationPresence({ profile, mood, hero, status, settings }: {
  profile: AgentProfile; mood: AgentMood; hero?: boolean; status?: string; settings: () => void
}) {
  return <header className="office-presence" data-home={hero || undefined}>
    <button type="button" className="office-persona-button" onClick={settings}
      aria-label="내 에이전트 꾸미기" title={agentName(profile) + ' 꾸미기'}>
      <PersonalAgent profile={profile} mood={mood} size="presence" reactive />
    </button>
    <span className="office-sr-status" role="status" aria-live="polite">{status || ''}</span>
  </header>;
}

export function ConversationScope({ project }: { project: Project }) {
  return <span className="office-scope conversation-scope" data-scoped aria-label={`대화 대상: ${project.name}`} title={project.name}>
    <ProjectMark space={project} size={17} /><span className="office-scope-label">{project.name}</span>
  </span>;
}

export function ConversationUser({ at, children, files }: { at: string; children: ReactNode; files?: ChatMessage['files'] }) {
  const title = new Date(at).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });
  return <div className="office-user" role="group" aria-label="내 메시지" title={title}>
    {children}
    {!!files?.length && <div className="conversation-attachments">
      {files.map((file, i) => <span key={i} title={file.name}><ClipIcon />{file.name}</span>)}
    </div>}
  </div>;
}

export function ConversationAnswer({ text, direct, streaming, after }: { text: string; direct?: boolean; streaming?: boolean; after?: ReactNode }) {
  const visible = publicDesignText(text);
  if (!visible && !after) return null;
  return <div className="office-inline-answer" role="group" aria-label="답변">
    {visible && <Answer text={visible} summary={streaming} openInOffice={direct === true} />}
    {after}
  </div>;
}

export function ConversationLatest({ onClick }: { onClick: (byKeyboard: boolean) => void }) {
  return <div className="conversation-return">
    <button type="button" className="office-jump" onClick={e => onClick(e.detail === 0)}>최신 대화로 <ChevronIcon /></button>
  </div>;
}
