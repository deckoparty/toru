import type { SavedLimit, UsageByEngine } from './lib/usage';
import type { SpaceIdentity } from './lib/spaceIdentity';
import type { Provider } from './lib/providers';
import type { DesignComparison } from './lib/designComparison';
import type { OfficeTurn } from "./lib/officeRuns";
import type { AutomationSchedule } from './lib/schedule';

/** 기획 → 설계 → 개발 → 테스트 → 유지보수 */
export type Phase = 'plan' | 'design' | 'build' | 'test' | 'maintain';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  at: string;
  /** 첨부한 파일 (세션 폴더 안 상대 경로) */
  files?: { name: string; path: string }[];
  design?: DesignComparison;
}
/** 진행 화면의 한 줄: Claude 가 한 일 (도구 사용 · 말 · 결과) */
export interface Activity {
  id: string;
  at: string;
  kind: 'tool' | 'text' | 'done' | 'error';
  /** 도구 이름 (tool 일 때) */
  tool?: string;
  /** 담당 id ('lead' 는 총괄) */
  who?: string;
  label: string;
  /** 도구 사용이면 대상, 완료면 Claude 가 정리한 내용 */
  detail?: string;
  /** 이 기록이 속한 요청 (업무일지 묶음) */
  req?: string;
}
/** 담당 한 명의 지금 상태 */
export interface StaffState {
  status: 'idle' | 'working';
  task: string;
  /** 방금 한 일 */
  last: string;
  actions: number;
}
export interface Section {
  id: string;
  name: string;
}
/** Claude 가 사용자에게 받아야 하는 정보 한 칸 (아이디, 비밀번호 등) */
export interface AskField {
  label: string;
  /** 비밀번호처럼 가려서 받고 대화 기록에도 남기지 않는다 */
  secret: boolean;
}
/** 지난 대화. 현재 대화는 Project 의 messages · sessionId 에 있고, 바꿀 때 서로 맞바꾼다. */
export interface SavedChat {
  id: string;
  title: string;
  messages: ChatMessage[];
  sessionId: string;
  agent?: 'claude' | 'codex' | 'gemini';
  suggestions: string[];
  updatedAt: string;
}
/** 작업 세션 하나. (코드에서는 Project 라는 이름을 그대로 쓴다) */
export interface Project {
  id: string;
  sectionId: string;
  /** 세션 제목 */
  name: string;
  /** Saved at creation; display names can be edited without changing it. */
  identity?: SpaceIdentity;
  /** Explicit override for new requests; undefined inherits the app default. */
  engine?: Provider;
  /** 처음 적은 프롬프트 */
  goal: string;
  /** 상대 경로면 데이터 폴더 안, 절대 경로면 연결한 기존 폴더 */
  dir: string;
  /** 기존 폴더를 연결한 세션 */
  imported: boolean;
  phase: Phase;
  /** Claude 가 제안한 다음 말 (칩) */
  suggestions: string[];
  staff: Record<string, StaffState>;
  /** Claude 대화 세션 (--resume) */
  sessionId: string;
  /** sessionId 를 만든 모델 (없으면 claude) */
  agent?: 'claude' | 'codex' | 'gemini';
  messages: ChatMessage[];
  /** 지난 대화 목록 (최근 것이 앞) */
  history?: SavedChat[];
  /** Claude 가 요청한 입력 칸. 있으면 입력 창을 띄운다 */
  ask?: AskField[];
  activity: Activity[];
  createdAt: string;
  updatedAt: string;
}
export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheTokens: number;
  costUsd: number;
  runs: number;
}
export interface RateLimit {
  /** 'five_hour' | 'seven_day' */
  kind: string;
  status: string;
  resetsAt?: number;
  utilization?: number;
}
export interface Skill {
  id: string;
  name: string;
  description: string;
  /** 없으면 앱 전체, 있으면 그 방울에서만 쓰는 스킬 */
  project?: string;
  enabled: boolean;
  updatedAt: string;
}
export interface Automation {
  id: string;
  name: string;
  prompt: string;
  /** null이면 일반 대화, 아니면 그 방울에서 실행 */
  project: string | null;
  schedule: AutomationSchedule;
  enabled: boolean;
  createdAt: string;
  /** 마지막으로 처리한 예정 시각. 같은 시각을 두 번 실행하지 않는다. */
  handledAt?: string;
  lastRun?: { at: string; state: 'done' | 'error' | 'missed'; note?: string };
}
export interface OfficeData {
  version: 3;
  sections: Section[];
  projects: Project[];
  /** 오늘 작업으로 고른 세션 */
  today: string[];
  usage: Usage;
  /** Measured per-engine samples; historical totals do not invent attribution. */
  usageByEngine?: UsageByEngine;
  /** Recent telemetry receipts prevent duplicates during native replay. */
  usageReceipts?: string[];
  /** Plan windows CLIs reported during runs; older files simply have none. */
  limits?: SavedLimit[];
  /** Persistent main thread. Native processes still run independently of these records. */
  office?: OfficeTurn[];
  /* 선택 필드라 옛 저장 파일은 그대로 열린다. 실행 자체는 아직 연결되지 않았다. */
  automations?: Automation[];
  skills?: Skill[];
}
