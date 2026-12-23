import type { Automation, OfficeData, Project, Skill } from '../types';
import type { OfficeRun, OfficeTurn } from './officeRuns';
import { newSpaceIdentity, spaceIdentityKey } from './spaceIdentity';

const ago = (now: number, minutes: number) => new Date(now - minutes * 60_000).toISOString();

/**
 * 브라우저 미리보기의 첫 실행에 쓰는 예시 데이터. 실행기나 파일과 연결되지 않으며,
 * 한 번 저장되면 사용자가 고치고 지울 수 있는 보통 기록이 된다.
 */
export function demoData(now = Date.now()): OfficeData {
  const used = new Set<string>();
  const drop = (id: string, sectionId: string, name: string, updated: number, extra: Partial<Project> = {}): Project => {
    const identity = newSpaceIdentity(id, name, used);
    used.add(spaceIdentityKey(identity));
    return {
      id, sectionId, name, identity, goal: '', dir: 'projects/' + id, imported: false, phase: 'build',
      suggestions: [], staff: {}, sessionId: '', messages: [], activity: [], createdAt: ago(now, 3 * 24 * 60),
      updatedAt: ago(now, updated), ...extra,
    };
  };
  const run = (id: string, project: string | null, title: string, request: string, state: 'done' | 'review' | 'error' | 'interrupted',
    at: number, extra: Partial<OfficeRun> = {}): OfficeRun =>
    ({ id, project, title, request, provider: 'claude', state, at: ago(now, at), ...extra });

  const projects = [
    drop('decko_pricing', 'sec_decko', '요금제 문구', 25),
    drop('decko_deploy', 'sec_decko', 'decko.party 배포', 45),
    drop('decko_login', 'sec_decko', '덱코랜드 로그인 오류', 128),
    drop('walk_route', 'sec_personal', '산책 경로 앱', 8, {
      ask: [{ label: '하루 산책 거리(km)', secret: false }, { label: '선호 시간대', secret: false }],
    }),
    drop('talk_slides', 'sec_personal', '발표 자료', 90),
    drop('blog_post', 'sec_personal', '블로그 글', 26 * 60),
    drop('home_ledger', 'sec_personal', '가계부 정리', 11),
  ];
  const office: OfficeTurn[] = [
    { id: 'turn_login_slides', text: '덱코랜드 로그인 오류 잡아 줘. 발표 자료 초안도 만들어 줘.', at: ago(now, 130), runs: [
      run('task_login', 'decko_login', '덱코랜드 로그인 오류', '덱코랜드 로그인 오류 잡아 줘', 'done', 128,
        { answer: '세션 갱신 조건에서 만료 시각을 비교하는 부분을 고쳤어요. 로그인을 다시 시도해 확인해 주세요.' }),
      run('task_slides', 'talk_slides', '발표 자료', '발표 자료 초안도 만들어 줘', 'interrupted', 90),
    ] },
    { id: 'turn_deploy', text: 'decko.party 운영 서버에 배포해 줘.', at: ago(now, 45), runs: [
      run('task_deploy', 'decko_deploy', 'decko.party 배포', 'decko.party 운영 서버에 배포해 줘', 'review', 45),
    ] },
    { id: 'turn_ledger', text: '가계부 정리 스크립트 만들어 줘.', at: ago(now, 12), runs: [
      run('task_ledger', 'home_ledger', '가계부 정리', '가계부 정리 스크립트 만들어 줘', 'error', 11),
    ] },
  ];
  const automations: Automation[] = [
    { id: 'auto_briefing', name: '아침 브리핑', prompt: '어제 바뀐 방울들의 진행 상황을 세 줄로 정리해 줘.', project: null,
      schedule: { kind: 'weekdays', time: '09:00' }, enabled: true, createdAt: ago(now, 20 * 24 * 60),
      lastRun: { at: ago(now, 18 * 60), state: 'done' } },
    { id: 'auto_deps', name: '의존성 점검', prompt: '오래된 패키지를 목록으로 정리해 줘. 바로 업데이트는 하지 마.', project: 'walk_route',
      schedule: { kind: 'weekly', weekday: 1, time: '10:00' }, enabled: true, createdAt: ago(now, 9 * 24 * 60),
      lastRun: { at: ago(now, 2 * 24 * 60 + 30), state: 'done' } },
    { id: 'auto_blog', name: '블로그 초안', prompt: '이번 주에 작업한 내용에서 글감 하나를 골라 초안을 써 줘.', project: 'blog_post',
      schedule: { kind: 'weekly', weekday: 5, time: '18:00' }, enabled: false, createdAt: ago(now, 4 * 24 * 60) },
  ];
  const skills: Skill[] = [
    { id: 'skill_release_notes', name: 'release-notes', description: '커밋 이력에서 릴리스 노트를 한국어로 정리한다.', enabled: true, updatedAt: ago(now, 6 * 24 * 60) },
    { id: 'skill_pr_template', name: 'pr-template', description: '저장소 규칙에 맞춰 PR 제목과 본문을 쓴다.', enabled: true, updatedAt: ago(now, 12 * 24 * 60) },
    { id: 'skill_walk_route', name: 'walk-route', description: '산책 경로 코드의 스타일과 검증 명령.', project: 'walk_route', enabled: true, updatedAt: ago(now, 3 * 24 * 60) },
    { id: 'skill_figma_export', name: 'figma-export', description: 'Figma 프레임을 에셋으로 내보낸다.', enabled: false, updatedAt: ago(now, 30 * 24 * 60) },
  ];
  return {
    version: 3,
    sections: [{ id: 'sec_decko', name: '덱코' }, { id: 'sec_personal', name: '개인' }],
    projects,
    today: ['decko_deploy', 'walk_route', 'talk_slides'],
    usage: { inputTokens: 0, outputTokens: 0, cacheTokens: 0, costUsd: 0, runs: 0 },
    office,
    automations,
    skills,
  };
}
