import type { Project } from '../types';
import { GENERAL_SCOPE, needsReview, type OfficeRun, type OfficeTurn } from './officeRuns';

type Scope = Pick<Project,'id'|'name'|'goal'>;
export interface RoutedTask {
  mode: 'space' | 'conversation';
  project?: string;
  follow?: string;
  routedBy?: OfficeRun['routedBy'];
  request: string;
  review: boolean;
}
export interface RouteHold { kind: 'new'|'choose'; request: string; title?: string; options?: string[] }
export interface RoutingPlan { tasks: RoutedTask[]; holds: RouteHold[]; invalid?: 'scope'|'too-many' }

const norm = (text: string) => text.normalize('NFKC').toLocaleLowerCase().trim().replace(/\s+/gu,' ');
const esc = (text: string) => text.replace(/[|\\{}()[\]^$+*?.-]/g,'\\$&');
const particles = '(?:에게|으로|에서|부터|까지|과는|와는|이랑|하고|에는|이|가|은|는|을|를|과|와|도|의|에|로)';
const work = /(?:개선|고쳐|수정|정리해|구현|만들|설계해|그려|설치|점검|검수|확인|찾아봐|연결해|테스트|빌드|스캔|읽어|고치|검토해|작성해|비교|보여\s*줘|삭제|저장해|추가해|보고해|완료해|\b(?:fix|build|implement|edit|run|update|review|check|write|inspect|test|ship|deploy|create)\b)/iu;
const newWork = /(?:새(?:로운)?\s*(?:방울|프로젝트|앱|도구)|새로\s*만들|만들어|구현해|프로토타입|시작해|\b(?:new project|from scratch|create|build)\b)/iu;
const existing = /(?:기존|저장된|현재|그\s*파일|지난번|이어서|아까|방금|\b(?:existing|continue|resume)\b)/iu;
const conceptual = /(?:무슨\s*뜻|뭐야|뭔가요|어떤\s*(?:게임|앱|제품|서비스)[이인]|설명해|차이가\s*뭐|그냥\s*궁금|\b(?:what is|difference between|how does)\b)/iu;
const continuation = /(?:^|\s)(?:아까|방금|이어서|그거|그것|그\s*작업|계속|한\s*번\s*더|이어(?:서|가기|가자|가요|가|\s*줘)|다시\s*이어|\b(?:continue|resume|follow up)\b)(?=$|[^\p{L}\p{N}])/iu;
const importedPath = new RegExp(String.raw`(?:^|[\s"'“‘(:])(?:[a-z]:[\\/]|\.{0,2}/|~/|\\\\)`,'iu');
export const hasImportedPath = (text: string) => importedPath.test(text.replace(/https?:\/\/[^\s]+/gu,' '));
const contentReply = /(?:농담|이야기|레시피|시를|시 한|자기소개|인사말|아이디어|문장|번역|퀴즈|말장난|글자|설명|뭐\s*(?:먹|하지)|(?:joke|recipe|poem|translate|ideas))/iu;
const newArtifact = /(?:방울|프로젝트|앱|서비스|프로토타입|도구|사이트|웹\s*페이지|프로그램|(?:app|project|website|prototype|tool))/iu;
const short = /^(?:안녕[!?]?|고마워(?:요)?|응|좋아|알겠어|그렇구나|오늘\s*뭐해)\s*[.!?]*$/iu;
const gloss = new Set(['앱 화면','이 프로젝트','작업 공간','프로젝트 관리','기본 앱','앱 개발','사용자 화면','코드 작업','프로젝트 개발','관리 도구','화면 개선','새 프로젝트']);
const asPlan = (tasks: RoutedTask[] = [],holds: RouteHold[] = [],invalid?: RoutingPlan['invalid']): RoutingPlan => ({tasks,holds,...(invalid ? {invalid} : {})});
const outsideAction = (value: string) => needsReview(value)
  || /병합|머지|커밋|운영\s*서버|리포지토리\s*이전|\b(?:merge|commit|rollout|send mail)\b/iu.test(value);

/** The classifier sees no filesystem, credentials, tool output or other thread.
 * It uses only visible names, the user's short project descriptions and explicit
 * current follow-up phrases. Its output is never an execution permission. */
const ROUTING_LITERALS = /```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]*(?:`|(?=\n|$))|“[^”\n]*(?:”|(?=\n|$))|‘[^’\n]*(?:’|(?=\n|$))|"[^"\n]*(?:"|(?=\n|$))|(?<![\p{L}\p{N}])'[^'\n]*(?:'|(?=\n|$))|https?:\/\/[^\s]+/gu;
function cleaned(text: string) {
  return norm(text.replace(ROUTING_LITERALS, ' '));
}
function names(clause: string, catalog: Scope[]) {
  const found: { index:number; end:number; project:string; explicit:boolean }[] = [];
  for (const project of catalog) {
    const label=norm(project.name).slice(0,100);
    if (!label) continue;
    const rx=new RegExp('(?<![\\p{L}\\p{N}_/])(@?)'+esc(label)+
      '(?=$|[^\\p{L}\\p{N}_]|'+particles+'(?:$|[^\\p{L}\\p{N}_]))','gu');
    for (const match of clause.matchAll(rx)) found.push({index:match.index!,end:match.index!+match[0].length,project:project.id,explicit:!!match[1]});
  }
  const chosen = found.filter(a => !found.some(b => a.index === b.index && a.end < b.end));
  return { exact:[...new Set(chosen.map(x=>x.project))], explicit:chosen.some(x=>x.explicit),
    starts:chosen.some(x=>x.index===0), unknown:[...clause.matchAll(/(?<![\p{L}\p{N}_/@])@[\p{L}\p{N}_-]/gu)]
      .some(ref=>!chosen.some(x=>x.explicit && x.index===ref.index)) };
}
function pairs(text: string, clause: string) {
  const words=cleaned(text).slice(0,170).match(/[\p{L}\p{N}][\p{L}\p{N}_-]*/gu) ?? [];
  return words.slice(0,13).flatMap((_,i)=>{
    const pair=words.slice(i,i+2).join(' ');
    return words.length>i+1 && pair.replace(/\s/g,'').length>=4 && !gloss.has(pair)
      && !/(?:비밀번호|암호|토큰|키워드|이어|해줘|해주세요|방울|프로젝트|^새\s)/u.test(pair)
      && clause.includes(pair) ? [pair] : [];
  });
}
function contextCandidates(clause: string, catalog: Scope[], turns: OfficeTurn[]) {
  const brief=new Set(catalog.filter(p=>pairs(p.goal || '',clause).length).map(p=>p.id));
  // Learn subjects from repeated explicitly assigned work, not from a previous
  // guess or from saved agent replies. These words stay in this local router.
  const prior=new Map<string,Map<string,Set<string>>>();
  for (const turn of turns.slice(-45)) for (const run of turn.runs) {
    if (run.state!=='done' || !run.project || !catalog.some(p=>p.id===run.project)
      || !['named','pinned','confirmed'].includes(run.routedBy ?? '')) continue;
    for (const pair of pairs(run.request,clause)) {
      const owners=prior.get(pair) ?? new Map<string,Set<string>>();
      const receipts=owners.get(run.project) ?? new Set<string>();
      receipts.add(run.id);
      owners.set(run.project,receipts);
      prior.set(pair,owners);
    }
  }
  const history=new Set<string>();
  for (const owners of prior.values()) if ([...owners.values()].some(r=>r.size>=2)) {
    for (const owner of owners.keys()) history.add(owner);
  }
  return {ids:[...new Set([...brief,...history])],brief};
}

/** Keep the original text, but never use punctuation or project names within a
 * pasted literal as a boundary. Equal-length masks preserve UTF-16 offsets. */
function splitOutsideLiterals(text: string, separator: RegExp): string[] {
  const visible = text.replace(ROUTING_LITERALS, value => '\0'.repeat(value.length));
  let start = 0;
  const parts: string[] = [];
  for (const match of visible.matchAll(separator)) {
    const at = match.index!;
    parts.push(text.slice(start, at));
    start = at + match[0].length;
  }
  return [...parts, text.slice(start)];
}

function clauses(text: string, catalog: Scope[]) {
  if (text.includes(String.fromCharCode(96).repeat(3)) || text.includes('~~~')) return [text];
  const heads = catalog.map(p=>p.name.trim()).filter(Boolean).sort((a,b)=>b.length-a.length).slice(0,100).map(esc);
  const namedAfter = heads.length ? new RegExp('(?<=하고)\\s+(?=@?(?:' + heads.join('|') +
    ')(?=$|[^\\p{L}\\p{N}_]|'+particles+'))','igu') : undefined;
  return splitOutsideLiterals(text, /\n+(?:\s*[-*]\s+)?|;\s*|,\s+(?=\S)|(?<=[.!?])\s+|\s+그리고\s+|\s+그리고나서\s+|\s+also\s*:\s*/igu)
    .flatMap(part=>namedAfter ? splitOutsideLiterals(part, namedAfter) : [part]).map(v=>v.trim()).filter(Boolean);
}
function proposalTitle(text: string) {
  const candidate=text.replace(/^[\s"'“”]*(?:새(?:로운)?\s+|신규\s+|완전히\s+새\s+|새로\s+)?/u,'')
    .split(/\s+(?:만들어|만들고|만드는|구현해|시작해|를?\s*프로토타입|해줘|해\s*줘)[\s\S]*$/u,1)[0]
    .replace(/[!?.,'"“”]+$/gu,'').replace(/(?<=[\p{L}])(?:을|를)$/u,'').trim().slice(0,52);
  return candidate && !/[/:<>@\\\p{C}]/u.test(candidate)
    && !/(?:[A-Za-z0-9_-]{20,}|비밀번호|암호|시크릿|토큰|password|secret)/iu.test(candidate)
    && candidate !== '프로젝트' && candidate !== '작업' ? candidate : '새 작업';
}
function previousRun(turns: OfficeTurn[], project?: string): OfficeRun|undefined {
  const last=turns.findLast(t=>project ? t.runs.some(r=>r.project===project) : t.runs.length>0);
  if (!last || !project && (last.runs.some(r=>r.project===null) || last.proposals?.length)) return;
  const safe=last.runs.filter(r=>r.project !== null && (!project || r.project===project) && !r.reviewOnly && ['running','queued','done'].includes(r.state));
  return safe.length===1 ? safe[0] : undefined;
}

export function planConversation(prompt: string, catalog: Scope[], turns: OfficeTurn[] = [], selected?: string | null): RoutingPlan {
  const input=prompt.normalize('NFC').trim();
  if (!input) return asPlan();
  if (selected === GENERAL_SCOPE) return asPlan([{mode:'conversation',request:input,review:false}]);
  if (selected === null) {
    return asPlan([], [{kind:outsideAction(input)?'choose':'new',request:input,title:proposalTitle(input)}]);
  }
  if (selected) {
    if (!catalog.some(p=>p.id===selected)) return asPlan([],[],'scope');
    const follow=continuation.test(cleaned(input)) ? previousRun(turns,selected)?.id : undefined;
    return asPlan([{mode:'space',project:selected,follow,routedBy:'pinned',request:input,review:outsideAction(input)}]);
  }
  const chunks=clauses(input,catalog);
  if (chunks.length>12) return asPlan([],[],'too-many');
  const tasks:RoutedTask[]=[];
  const holds:RouteHold[]=[];
  let within:string|undefined;
  const add = (segment:string, project?:string, follow?:string, routedBy?:OfficeRun['routedBy']) => {
    const found=tasks.find(t=>t.project===project);
    if (found) { found.request+='\n'+segment; found.review ||= !!project && outsideAction(segment); found.follow ??= follow; }
    else tasks.push(project ? { mode:'space',project,follow,routedBy,request:segment,review:outsideAction(segment) } : { mode:'conversation',request:segment,review:false });
  };
  for (const segment of chunks) {
    const readable=cleaned(segment);
    const named=names(readable,catalog);
    const action=work.test(readable) || outsideAction(readable) || named.starts && /(?:정리|편집|조사|검토|검증|분석|통계|보고)/u.test(readable);
    const discussion=short.test(readable) || conceptual.test(readable) && !named.explicit && !outsideAction(readable)
      || !named.exact.length && !named.unknown && contentReply.test(readable)
        && !newArtifact.test(readable) && !existing.test(readable) && !outsideAction(readable) && !hasImportedPath(segment);
    const asksContinuation=continuation.test(readable) && !discussion;
    if (discussion || !action && !named.explicit && !asksContinuation) { within=undefined; add(segment); continue; }
    if (named.exact.length>1 || named.unknown || hasImportedPath(segment)) {
      holds.push({kind:'choose', request: segment, options:named.exact.length ? named.exact.slice(0,6) : undefined}); within=undefined; continue;
    }
    const context = !named.exact.length && !outsideAction(readable) ? contextCandidates(readable,catalog,turns) : undefined;
    if (context && context.ids.length>1) {
      holds.push({kind:'choose',request:segment,options:context.ids.slice(0,6)}); within=undefined; continue;
    }
    const current = named.exact[0] ?? context?.ids[0];
    const recent = asksContinuation ? previousRun(turns,current) : undefined;
    const project=current ?? recent?.project ?? (asksContinuation ? within : undefined);
    if (project && catalog.some(p=>p.id===project)) {
      const cue = named.exact.length ? 'named' : recent?.project===project ? 'continued' : context?.brief.has(project) ? 'brief' : 'history';
      add(segment,project,recent?.project===project ? recent.id : undefined,cue); within=project; continue;
    }
    // Never guess an old project from the last displayed tab or create a
    // workspace for a deployment, an existing file, or a conversational query.
    const wantsNew = newWork.test(readable) && newArtifact.test(readable)
      && !outsideAction(readable) && !existing.test(readable);
    holds.push(wantsNew ? {kind:'new',request:segment,title:proposalTitle(segment)} : {kind:'choose',request:segment});
    within=undefined;
  }
  return (tasks.length+holds.length>6) ? asPlan([],[],'too-many') : asPlan(tasks,holds);
}
