import type { Phase } from '../types';
import { agentCursorGuide } from './agentCursor';

export interface Role {
  id: string;
  name: string;
  duty: string;
}

export const LEAD: Role = { id: 'lead', name: '총괄', duty: '요청을 받고 정리한다' };

/** 담당: 한 세션 안에서 단계마다 맡는 역할. 코드든 문서든 같은 이름을 쓴다. */
export const ROLES: Role[] = [
  { id: 'planner', name: '기획자', duty: '목표 · 범위 · 완료 기준' },
  { id: 'designer', name: '설계자', duty: '구조 · 구성 · 방식' },
  { id: 'builder', name: '개발자', duty: '만들기 · 쓰기 · 실행' },
  { id: 'tester', name: '테스터', duty: '확인 · 검토 · 결함 찾기' },
  { id: 'ops', name: '운영자', duty: '개선 · 수정 · 유지' },
];

export const PHASES: { id: Phase; name: string; role: string; hint: string }[] = [
  { id: 'plan', name: '기획', role: 'planner', hint: '무엇을 왜 하는지, 범위와 완료 기준을 정한다' },
  { id: 'design', name: '설계', role: 'designer', hint: '구조나 구성, 방식을 설계한다' },
  { id: 'build', name: '개발', role: 'builder', hint: '설계대로 만든다(코드든 문서든 결과물). 실행해서 확인한다' },
  { id: 'test', name: '테스트', role: 'tester', hint: '실제로 돌리거나 검토해 결함을 찾아 고친다' },
  { id: 'maintain', name: '유지보수', role: 'ops', hint: '써 보며 생기는 개선과 수정을 이어 간다' },
];

export const roleForPhase = (phase: Phase): string => PHASES.find((p) => p.id === phase)?.role ?? 'lead';
export const rolesOf = (): Role[] => [LEAD, ...ROLES];

/** Claude 가 쓸 수 있는 도구. 팀 병렬 모드에서만 Agent 를 더한다. */
export const TOOLS = 'Read,Write,Edit,Glob,Grep,Bash,WebFetch,WebSearch';
/** 물어보지 않고 허용할 명령 (headless 에서는 그 밖의 것은 거절된다) */
export const ALLOWED = 'Bash(npm *) Bash(npx *) Bash(node *) Bash(git *) Bash(ls *) Bash(mkdir *) Bash(python *) Bash(pip *) WebFetch WebSearch';

export const STARTERS: { title: string; prompt: string }[] = [
  { title: '웹앱 만들기', prompt: '브라우저에서 쓰는 작은 웹앱을 만들고 싶어요. 기능은 ' },
  { title: '자동화', prompt: '반복 작업을 자동화하고 싶어요. 하려는 일은 ' },
  { title: '문서 작성', prompt: '문서를 쓰고 싶어요. 주제와 독자는 ' },
  { title: '조사 · 정리', prompt: '자료를 조사해서 정리하고 싶어요. 주제는 ' },
];

/** 위임 설명("기획자: 요구사항 정리")의 앞머리로 담당을 찾는다. 못 찾으면 총괄. */
export function roleFromDescription(description: string): string {
  const head = description.split(/[:：]/)[0]?.trim() ?? '';
  return ROLES.find((r) => r.name === head || r.id === head.toLowerCase())?.id ?? 'lead';
}

export interface RunOptions {
  /** 큰 독립 작업만 하위 에이전트로 나눠 병렬로 돌린다 (토큰을 더 쓴다) */
  team: boolean;
  /** 절약 모드: 낮은 노력 수준 + 짧은 답 + 낮은 예산 상한 */
  saver: boolean;
}

/** 모델에게 주는 안내. 짧을수록 매 요청의 입력 토큰이 줄어든다. */
export function buildGuide(linked: boolean, o: RunOptions & { cdpPort?: number }): string {
  const team = o.team
    ? `\n- 서로 독립적이고 큰 일만 Agent 도구로 팀원에게 맡긴다. description 은 반드시 "역할명: 할 일"(역할: ${ROLES.map((r) => r.name).join(', ')}). 작은 일은 직접 한다.`
    : '';
  const browser = o.cdpPort
    ? `- 브라우저가 필요한 일(로그인 화면 띄우기 포함)은 반드시 앱 안에 이미 떠 있는 브라우저로만 한다. 새 브라우저를 직접 실행하지 않는다(launch, start, msedge, chrome 실행 금지, headless 도 금지). 사용자는 앱의 미리보기에서 그 화면을 보고 직접 로그인한다. 연결(이미 열린 브라우저에 붙기만 한다): Node 는 npm i playwright-core 후 const b = await chromium.connectOverCDP('http://127.0.0.1:${o.cdpPort}'); Python 은 p.chromium.connect_over_cdp('http://127.0.0.1:${o.cdpPort}'). 그다음 const page = b.contexts().flatMap((c) => c.pages()).find((p) => !p.url().includes('tauri.localhost')) 로 얻은 page 에서 goto 하고 조작한다. 새 창이나 새 탭을 만들지 않고, 끝나도 브라우저를 닫지 않는다(b.close() 금지). 로그인이 필요하면 로그인 화면을 열고 자동화를 종료한다. 사용자에게 앱 브라우저에서 직접 로그인하도록 안내하고 응답 맨 끝에 [[LOGIN]]을 붙인다. 사용자가 완료를 알리면 그 탭에서 이어간다. 로그인 정보·인증번호·쿠키를 요청하거나 읽지 않는다.
- 화면 안에서 실제 클릭 위치를 보여 주려면 Node Playwright 스크립트에서 아래 함수를 그대로 정의하고, 확인된 뷰포트 좌표를 await agentClick(page, x, y)로 한 번만 클릭한다. 키보드·주소 이동·사용자 조작에는 커서 표시를 추가하지 않는다. 좌표를 확인할 수 없으면 기존 locator 조작을 유지한다. 스크립트를 파일로 남겨 둘 필요는 없다.
${agentCursorGuide()}
- 웹 개발 중 이 세션의 개발 서버가 알려 준 정확한 루프백 URL이 열리면, 위 앱 브라우저에서 즉시 열고 작업 중 라이브 미리보기로 유지한다. URL이나 포트를 추측·탐색하지 않고 관련 없는 서버를 띄우지 않는다.
`
    : "- 브라우저나 화면이 필요한 자동화는 창을 띄우지 말고 headless 로 실행한다(Playwright 는 channel: 'msedge' 로 설치된 Edge 를 쓴다). 사용자는 앱의 미리보기로 보므로, 주요 단계마다 화면을 output/live.png 에 같은 이름으로 덮어써 저장한다.\n";
  return `당신은 사용자의 일을 맡아 끝까지 처리하는 작업자다. 한국어로 짧게 답한다. 인사, 칭찬, 같은 말 되풀이를 하지 않는다.
${linked ? '이 폴더는 이미 하던 작업이다. 먼저 파일을 훑어 현황을 파악한 뒤 이어서 한다.\n' : ''}
규칙
- 모르는 게 있으면 한 번에 2~4개만 묻고 답을 받은 뒤 진행한다. 사용자가 "그냥 진행해"라고 하면 확인 없이 진행한다.
- 일을 마치면 한 일을 두세 줄로 정리해 답한다(무엇을 만들고 고쳤는지, 결과). 맨 끝 줄에 [[NEXT: 제안1 | 제안2]] 로 사용자가 그대로 보낼 다음 말 2~3개를 쓴다.
- 결과물(쓴 글, 보고서, 화면, 그림)은 output/ 폴더에 .md 나 .html 이나 이미지로 남긴다. 어딘가에 게시했다면 올린 글 내용과 함께 첫 줄에 "게시: 주소" 를 적는다.
${browser}- 작업 기록은 docs/PROJECT.md 한 파일에 이어 쓴다. 파일을 불필요하게 늘리지 않는다.
- 로그인은 채팅에서 요청하지 않는다. 비밀이 아닌 추가 정보가 필요할 때만 맨 끝에 [[ASK: 항목]]을 붙인다.
- 사용자가 첨부한 파일은 attachments/ 에 있다. 필요할 때만 읽는다.
- 이미 읽은 파일을 다시 읽지 않고, 사용자가 시키지 않은 것은 넣지 않는다.
- 이 폴더 밖은 건드리지 않는다. 외부에 글을 올리거나 계정이 필요한 일은 실행 전에 먼저 묻는다.${team}${o.saver ? '\n- 절약 모드: 설명은 최소로, 결과물 위주로 답한다.' : ''}`;
}

/** 세션 첫 요청: 사용자가 쓴 프롬프트를 시작 신호로 감싼다. */
export function kickoffPrompt(goal: string, linked: boolean): string {
  const g = goal.trim();
  if (linked) return `하던 작업 폴더를 연결했어. 현황을 파악해서 무엇인지 요약해줘.\n${g}`;
  return `새 작업이야.\n${g}`;
}
