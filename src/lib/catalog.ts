import type { Automation, Skill } from '../types';

const text = (v: unknown): v is string => typeof v === 'string';
const cadence = new Set(['daily', 'weekdays', 'weekly']);
type Raw = Record<string, unknown>;

/** 저장 파일의 자동화 기록을 검증한다. 없으면 undefined(옛 파일), 배열이 아니면 빈 목록, 잘못된 항목은 뺀다 */
export function readAutomations(raw: unknown): Automation[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) return [];
  const out: Automation[] = [];
  for (const item of raw) {
    const a = (item ?? {}) as Raw;
    const s = (a.schedule ?? {}) as Raw;
    const project = a.project;
    if (!text(a.id) || !text(a.name) || !text(a.prompt)) continue;
    if (project !== null && !text(project)) continue;
    if (!cadence.has(s.kind as string) || !text(s.time) || !/^\d{2}:\d{2}$/.test(s.time)) continue;
    const last = (a.lastRun ?? {}) as Raw;
    out.push({
      id: a.id, name: a.name, prompt: a.prompt, project, enabled: a.enabled !== false,
      createdAt: text(a.createdAt) ? a.createdAt : new Date().toISOString(),
      schedule: { kind: s.kind as Automation['schedule']['kind'], time: s.time, ...(typeof s.weekday === 'number' ? { weekday: s.weekday } : {}) },
      ...(text(a.handledAt) ? { handledAt: a.handledAt } : {}),
      ...(text(last.at) && (last.state === 'done' || last.state === 'error' || last.state === 'missed')
        ? { lastRun: { at: last.at, state: last.state, ...(text(last.note) ? { note: last.note } : {}) } } : {}),
    });
  }
  return out;
}

/** 저장 파일의 스킬 기록을 같은 규칙으로 검증한다 */
export function readSkills(raw: unknown): Skill[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) return [];
  const out: Skill[] = [];
  for (const item of raw) {
    const s = (item ?? {}) as Raw;
    if (!text(s.id) || !text(s.name) || !text(s.description)) continue;
    if (s.project !== undefined && !text(s.project)) continue;
    out.push({ id: s.id, name: s.name, description: s.description, enabled: s.enabled !== false,
      updatedAt: text(s.updatedAt) ? s.updatedAt : new Date().toISOString(), ...(text(s.project) ? { project: s.project } : {}) });
  }
  return out;
}
