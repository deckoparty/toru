import { describe, expect, it } from 'vitest';
import type { Project } from '../types';
import type { OfficeRun, OfficeTurn } from './officeRuns';
import { listNotices, unreadNotices } from './notices';
import { demoData } from './demoData';

const drop = (id: string, at = '2026-12-17T01:44:00Z', ask?: Project['ask']): Project => ({
  id, name: id, sectionId: '', dir: 'projects/' + id, imported: false, goal: '', phase: 'plan',
  suggestions: [], staff: {}, sessionId: '', messages: [], activity: [], createdAt: at, updatedAt: at, ask,
});
const run = (id: string, project: string | null, state: OfficeRun['state'], at = '2026-12-17T01:44:00Z'): OfficeRun => ({
  id, project, state, provider: 'codex', title: '', request: '요청 ' + id, at,
});
const turn = (...runs: OfficeRun[]): OfficeTurn => ({ id: runs[0].id, text: '', at: runs[0].at, runs });

describe('notices', () => {
  it('lists waiting work and finished Drop work, never running work or plain replies', () => {
    const rows = listNotices({ version: 3, sections: [], projects: [drop('a'), drop('b', undefined, [{ label: '아이디', secret: true }])], today: [], usage: { inputTokens: 0, outputTokens: 0, cacheTokens: 0, costUsd: 0, runs: 0 },
      office: [turn(run('live', 'a', 'running'), run('reply', null, 'done'), run('deploy', 'a', 'review'), run('gone', 'deleted', 'error'))] });
    expect(rows.map(r => [r.id, r.kind, r.todo, r.line])).toEqual([
      ['ask:b', 'ask', true, '아이디'],
      ['run:deploy', 'review', true, '요청 deploy'],
    ]);
  });

  it('puts unread first and newest first within each, hiding cleared rows', () => {
    const data = demoData(0);
    const all = listNotices(data);
    expect(all.length).toBeGreaterThan(3);
    expect(unreadNotices(all)).toBe(all.length);
    const deploy = all.find(r => r.id === 'run:task_deploy')!;
    const marked = listNotices(data, { [deploy.id]: 'read', 'run:task_login': 'cleared' });
    expect(marked.some(r => r.id === 'run:task_login')).toBe(false);
    const reads = marked.map(r => r.read);
    expect(reads.lastIndexOf(false)).toBeLessThan(reads.indexOf(true));
    expect(unreadNotices(marked)).toBe(marked.length - 1);
    for (const r of marked.filter(r => !r.read)) expect(r.todo || r.kind === 'done').toBe(true);
  });

  it('keeps a to-do that was marked read listed, behind every unread row', () => {
    const data = demoData(0);
    const marked = listNotices(data, { 'ask:walk_route': 'read' });
    expect(marked.find(r => r.id === 'ask:walk_route')).toMatchObject({ read: true, todo: true });
    expect(marked.findIndex(r => r.id === 'ask:walk_route')).toBe(marked.length - 1);
  });
});
