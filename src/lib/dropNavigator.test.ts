import { describe, expect, it } from 'vitest';
import type { Project } from '../types';
import { listConversations, sidePanelPresentation, listDropRows } from './dropNavigator';
import type { OfficeRun, OfficeTurn } from './officeRuns';

const drop = (id: string, name: string, at = '2026-12-17T01:44:00Z'): Project => ({
  id, name, sectionId: '', dir: 'projects/' + id, imported: false, goal: '', phase: 'plan',
  suggestions: [], staff: {}, sessionId: '', messages: [], activity: [], createdAt: at, updatedAt: at,
});
const run = (id: string, project: string | null, state: OfficeRun['state']): OfficeRun => ({
  id, project, state, provider: 'codex', title: id, request: id, at: '2026-12-17T01:44:00Z',
});
const turn = (...runs: OfficeRun[]): OfficeTurn => ({ id: runs[0].id, text: '', at: runs[0].at, runs });

describe('Drop navigator', () => {
  it('lists only live chat destinations, ordered by message time, searchable by preview', () => {
    const a = drop('a', '자료'), b = drop('b', '빈 방울');
    a.messages = [{ id: '1', role: 'user', text: '산책 준비', at: '2026-12-16T00:00:00Z' }];
    const turns = [{ id: 't', at: '2026-12-17T00:00:00Z', text: '일정', runs: [] }];
    expect(listConversations([a,b], turns, [], '').map(c => c.id)).toEqual([null, 'a']);
    expect(listConversations([a,b], turns, [], '산책'.normalize('NFD')).map(c => c.id)).toEqual(['a']);
    expect(listConversations([b], [], ['b'], '')[0].id).toBe('b');
  });
  it('keeps the explicit dock preference separate from the transient narrow drawer', () => {
    expect(sidePanelPresentation(true, 'drops', null)).toEqual({ panel: 'drops', placement: 'dock' });
    expect(sidePanelPresentation(false, 'drops', null)).toEqual({ panel: null, placement: 'overlay' });
    expect(sidePanelPresentation(false, null, 'alerts')).toEqual({ panel: 'alerts', placement: 'overlay' });
    expect(sidePanelPresentation(true, null, 'alerts')).toEqual({ panel: null, placement: 'dock' });
  });

  it('reports real overlapping work and review without attributing a general conversation to a Drop', () => {
    const a = drop('a', '도시 산책'), b = drop('b', '발표'), c = drop('c', '한 장');
    const sessions = [turn(run('active',a.id,'running'), run('review',b.id,'review'), run('conversation',null,'running')),
      turn(run('other',a.id,'done'))];
    const rows = new Map(listDropRows([a,b,c], sessions, [], '').map(({project,...row}) => [project.id,row]));
    expect(rows.get(a.id)).toEqual({mood:'running',status:'진행 중'});
    expect(rows.get(b.id)).toEqual({mood:'attention',status:'실행 전 검토'});
    expect(rows.get(c.id)).toEqual({mood:'quiet',status:''});
    expect(listDropRows([{...b, ask:[{label:'확인',secret:false}]}], sessions, [b.id], '')[0].status).toBe('입력 필요');
  });

  it('finds normalized Korean names and sorts by recent activity without changing the source', () => {
    const a = drop('a','도시 산책','2026-12-17T01:40:00Z'), b = drop('b','바다 산책'), c=drop('c','한 장');
    const projects = [a,b,c];
    expect(listDropRows(projects, [], [], ' 산책 '.normalize('NFD')).map(e => e.project.id)).toEqual([b.id,a.id]);
    expect(projects).toEqual([a,b,c]);
  });
});
