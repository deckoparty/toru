import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { LeadWorkspace } from './LeadWorkspace';
import type { OfficeRun } from '../lib/officeRuns';
import { UsageControl } from './UsageBar';
import { OfficeDesk } from './OfficeDesk';
import { canCreateSpace, NewSessionDialog } from './NewSession';
import type { Project } from '../types';

function project(id: string, sectionId: string, name: string, day: number): Project {
  return {
    id, sectionId, name, goal: '', dir: 'projects/' + id, imported: false, phase: 'plan',
    suggestions: [], staff: {}, sessionId: '', messages: [], activity: [], createdAt: '',
    updatedAt: '2026-12-0' + day + 'T12:00:00Z',
  };
}
const a = project('1', 's', '서울 Office', 1);

describe('작업실', () => {
  it('offers a workspace from main chat before any drop has run', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    try {
      const home = renderToStaticMarkup(<OfficeDesk hidden={false} overlay={false}
        onDrops={vi.fn()} onNew={vi.fn()} onPersona={vi.fn()} onEngines={vi.fn()} />);
      expect(home).toContain('aria-label="작업 공간"');
      expect(home).not.toContain('작업 공간</button>');
      expect(home).toContain('모델 선택');
      const usage = renderToStaticMarkup(<UsageControl />);
      expect(usage).toContain('aria-label="사용량 보기');
      expect(usage).not.toContain('>사용량 보기<');
      expect(usage).toContain('사용량 —');
      expect(usage).not.toContain('toolbar-icon');
      expect(usage).not.toContain('실행기 선택');
      expect(home).not.toContain('웹 검색');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('shows direct work without a drop, even alongside a delegated task', () => {
    const main: OfficeRun = { id: 'main', project: null, title: '', request: '계획 정리', provider: 'claude',
      state: 'running', at: '', answer: '첫 단계' };
    const render = (runs: OfficeRun[], projects: Project[] = []) => renderToStaticMarkup(
      <LeadWorkspace turns={[]} runs={runs} projects={projects} direct={[]} onOpen={vi.fn()} />);
    const blank = render([]);
    expect(blank).toContain('표시할 작업 화면 없음');
    expect(blank).not.toContain('personal-agent');
    expect(blank).not.toContain('무엇을 맡길까요?');
    expect(render([], [a])).not.toContain('기다리고');
    expect(render([], [a])).toContain(a.name);
    const alone = render([main]);
    expect(alone).toContain('직접 처리 · 진행 중');
    expect(alone).toContain('첫 단계');
    expect(render([{ ...main, searchSteps: ['웹 검색 중', '웹 검색: Playwright'] }])).toContain('웹 검색: Playwright');
    expect(alone).not.toContain('방울별 작업');
    const both = render([main, { ...main, id: 'other', project: a.id, request: '일정 확인' }], [a]);
    expect(both).toContain('계획 정리');
    expect(both).toContain('일정 확인');
    expect(render([{ ...main, state: 'done' }])).toContain('최근 작업 · 완료');
  });

  it('creates a Drop with a name, not a section, first request or engine', () => {
    const popup = renderToStaticMarkup(<NewSessionDialog sectionId="s" close={() => {}} onCreated={() => {}} />);
    expect(popup).toContain('role="dialog"');
    expect(popup).toContain('방울 이름');
    expect(popup).toContain('작업 폴더');
    expect(popup).not.toContain('섹션');
    expect(popup).not.toContain('엔진');
    expect(popup).not.toContain('첫 요청');
    expect(popup).not.toContain('<textarea');
    expect(canCreateSpace('방울만 만들기')).toBe(true);
    expect(canCreateSpace('  ')).toBe(false);
  });
});
