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
    expect(listConversations([a,b], turns, [], '', 'priority')[0].rows.map(c => c.key)).toEqual(['main', 'direct:a']);
    expect(listConversations([a,b], turns, [], '산책'.normalize('NFD'), 'spaces').map(g => g.name)).toEqual(['자료']);
    expect(listConversations([b], [], ['b'], '', 'priority')[0].rows[0].status).toBe('진행 중');
  });
  it('does not hide a running main conversation behind newer summaries', () => {
    const turns = [turn(run('working',null,'running')), { id: 'summary', at: 'later', text: '요약', runs: [] }];
    const [chat] = listConversations([], turns, [], '', 'priority')[0].rows;
    expect([chat.target, chat.status]).toEqual(['turn:working','진행 중']);
  });
  it('puts attention before running and quiet chats and groups follow-ups by receipt, not name', () => {
    const a = drop('a','같은 이름'), b = drop('b','같은 이름');
    const turns = [turn(run('1','a','done')), turn(run('2','b','running')),
      turn({ ...run('3','a','review'), continueFrom:'1' }), turn(run('4','a','done'))];
    const rows = listConversations([a,b], turns, [], '', 'priority')[0].rows;
    expect(rows.map(r => r.target)).toEqual(['run:3','run:2','run:4']);
    expect(rows[0].status).toBe('실행 전 검토');
    const groups = listConversations([a,b], turns, [], '', 'spaces');
    expect(groups.map(g => g.rows.map(r => r.target))).toEqual([['run:3','run:4'],['run:2']]);
  });
  it('keeps direct input requests separate from work delegated from the main chat', () => {
    const a = { ...drop('a','자료'), ask: [{label:'기한', secret:false}] };
    const rows = listConversations([a], [turn(run('task','a','done'))], [], '', 'priority')[0].rows;
    expect(rows.map(r => [r.key, r.status])).toEqual([['direct:a','입력 필요'],['thread:task','완료']]);
  });
  it('reserves both dock and drawer for the active page without losing the workspace preference', () => {
    expect(sidePanelPresentation(true, 'alerts', null, true).panel).toBeNull();
    expect(sidePanelPresentation(false, null, 'drops', true).panel).toBeNull();
    expect(sidePanelPresentation(true, 'alerts', null, false).panel).toBe('alerts');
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
