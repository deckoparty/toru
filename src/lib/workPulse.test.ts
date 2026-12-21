import { describe, expect, test } from 'vitest';
import type { Activity } from '../types';
import type { OfficeRun } from './officeRuns';
import { observedRequest, phaseCaption, pickLiveRun, previousPulses, safeOfficeNote, workPulse } from './workPulse';
const at = '2026-12-17T06:00:00.000Z';
const evt = (id: string, fields: Partial<Activity>): Activity => ({ id, at, kind: 'text', label: 'private text', req: 'new', ...fields });
const run: OfficeRun = { id:'task', project:'drop', title:'산책', request:'private prompt', provider:'codex', state:'running', at, execution:'new' };
describe('public activity in the stage', () => {
  test('requires exact observed receipt and omits reasoning, raw arguments, output and unknown events', () => {
    const events = [evt('other', {req:'old',kind:'tool',tool:'Edit'}), evt('thinking',{}),
      evt('secret',{kind:'tool',tool:'Bash',label:'api key',detail:'console token'}),
      evt('read',{kind:'tool',tool:'Read',detail:'/my/creds.txt'}),
      evt('again',{kind:'tool',tool:'Read'}),evt('unknown',{kind:'tool',tool:'tool-private-name'})];
    expect(observedRequest(events, {...run,execution:undefined}, true)).toEqual([]);
    const pulse = workPulse(observedRequest(events,run,true), true, run);
    expect(pulse.steps).toEqual([{kind:'command',at,count:1},{kind:'read',at,count:2}]);
    expect(pulse.total).toBe(3);
    expect(pulse.phase).toBe('working');
    expect(JSON.stringify(pulse)).not.toMatch(/old|private|api key|token|creds/);
    for (const label of ['모델', '엔진']) {
      const note = `먼저 기본 ${label}을 골라 주세요.`;
      expect(safeOfficeNote('error', note)).toBe(note);
    }
    expect(safeOfficeNote('error','password: secret')).not.toContain('secret');
  });
  test('text-only engines stay in ordinary answering and incomplete history is not success', () => {
    expect(workPulse([],true,run).phase).toBe('answering');
    expect(workPulse([evt('a',{kind:'tool',tool:'Edit'})],true,{...run,answer:'Answer'}).phase).toBe('answering');
    expect(workPulse([evt('b',{})],false).phase).toBe('interrupted');
    expect(workPulse([],false,{...run,state:'review'}).phase).toBe('review');
    expect(phaseCaption[workPulse([],false,{...run,state:'interrupted'}).phase]).toBe('복구 대기');
    expect(workPulse([],false,{...run,state:'done'}).phase).toBe('done');
  });
  test('ordinary chat, missing Drops, approvals and dismissed receipts never get a visible live workspace', () => {
    const eligible = [run,{...run,id:'another',execution:'second',project:'other'},{...run,id:'text',project:null,execution:'general'}];
    expect(pickLiveRun([{runs:eligible}],new Set(['drop','other']),new Set())?.id).toBe('task');
    expect(pickLiveRun([{runs:eligible}],new Set(['drop','other']),new Set(['new']))?.id).toBe('another');
    expect(pickLiveRun([{runs:[{...run,state:'review'}, ...eligible.slice(1)]}],new Set(['drop']), new Set())).toBeUndefined();
    expect(previousPulses([evt('old',{req:'old',kind:'done'}),evt('new',{})])[0].pulse.phase).toBe('done');
  });
});
