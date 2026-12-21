import { describe, expect, it } from 'vitest';
import type { Activity } from '../types';
import type { FileEntry } from './bridge';
import { followStage, navigationAt, receiptFiles, receiptWebPages, resolveStage, stageFiles, type Navigation } from './workStage';

function entry(path: string, modified = 1): FileEntry {
  return { path, modified, is_dir: false, size: 10 };
}
function event(sec: number, extra: Partial<Activity> = {}): Activity {
  return { id: String(sec), at: new Date(sec * 1000).toISOString(), kind: 'tool', label: '', req: 'r', ...extra };
}
const request = event(10, { kind: 'text', label: '요청: 자료 준비' });
const edit = (sec: number, detail: string) => event(sec, { tool: 'Edit', detail });
function follow(events: Activity[], entries: FileEntry[] = [], page: Navigation | null = null, dir = 'C:/site') {
  return followStage({ dir, activity: [request, ...events] }, stageFiles(entries), page);
}

describe('중앙 작업 화면', () => {
  it('선택한 섹션 실행의 파일 목록은 그 실행이 직접 편집한 공개 산출물만 사용한다', () => {
    const files = stageFiles([
      entry('output/one.html',11), entry('output/older.html',9), entry('output/newer.html',16), entry('output/read.ts',12), entry('secret.json',13),
    ]);
    const activity = [request, edit(11,'output/one.html'), edit(12,'output/older.html'), edit(12,'output/newer.html'),
      event(12, { tool: 'Read', detail: 'output/read.ts' }), edit(13, 'secret.json'), event(14,{kind:'done'})];
    expect(receiptFiles({ dir:'projects/drop', activity }, files).map(f => f.path)).toEqual(['output/one.html']);
    expect(receiptFiles({ dir:'projects/drop', activity:[request] }, files)).toEqual([]);
  });

  it('웹 결과 선택에는 현재 실행에서 검증한 HTML만 허용한다', () => {
    const other = { ...entry('output/folder.html'), is_dir:true };
    expect(receiptWebPages([
      entry('output/index.html'), entry('output/summary.HTM'), entry('output/app.js'), entry('secret.html'),
      entry('../private.html'), entry('https://example.invalid/a.html'), other,
    ]).map(f => f.path)).toEqual(['output/index.html','output/summary.HTM']);
  });

  it('담당이 바뀌어도 마지막 편집을 유지하고 읽기와 내부 기록에는 전환하지 않는다', () => {
    const files = ['src/Main.ts', 'docs/PROJECT.md', 'package-lock.json'].map(p => entry(p));
    expect(follow([
      event(11, { tool: 'Write', who: 'builder', detail: 'C:\\SITE\\src\\main.ts' }),
      event(12, { tool: 'Read', who: 'tester' }),
      event(13, { tool: 'Agent' }),
      edit(14, 'docs/PROJECT.md'), edit(15, 'package-lock.json'),
      event(16, { kind: 'done' }),
    ], files)).toEqual({ kind: 'file', path: 'src/Main.ts' });
  });

  it('앱 데이터 폴더 아래에서 만든 세션의 절대 경로도 목록 안에서 찾는다', () => {
    const editFile = edit(11, 'C:\\Users\\local\\projects\\office-123\\demo.py');
    expect(follow([editFile], [entry('demo.py')], null, 'projects/office-123')).toEqual({ kind: 'file', path: 'demo.py' });
  });

  it.each(['../a.ts', 'C:/other/a.ts', 'a.ts', '.env', '.hidden/key.txt', 'credentials.json', 'attachments/photo.png', 'private.pem'])(
    '도구가 언급한 %s 파일을 임의로 읽지 않는다', path => {
      expect(follow([edit(11, path)], [entry('sub/a.ts'), entry('.env'), entry('.hidden/key.txt'), entry('credentials.json'), entry('attachments/photo.png', 12), entry('private.pem')])).toEqual({ kind: 'journal' });
    });

  it('도구 출력을 기다리되 이전 요청이나 다른 웹 작업이 자동으로 열리지 않는다', () => {
    const files = [entry('index.html'), entry('first.md')];
    expect(follow([edit(11, 'first.md'), event(15, { req: 'new', kind: 'text', label: '요청: 새 요청' })], files, navigationAt('https://example.com', 12000))).toEqual({ kind: 'journal' });
    expect(follow([event(11, { tool: 'WebFetch', label: '웹 읽기: https://example.com' })], files)).toEqual({ kind: 'journal' });
    expect(follow([edit(11, 'first.md'), event(12, { kind: 'error' })], files)).toEqual({ kind: 'journal' });
  });

  it('메인 작업은 정확히 그 실행이 편집한 파일만 자동으로 열고 로그·비밀은 목록에도 올리지 않는다', () => {
    const inventory = ['output/report.html','logs/build.log','secret.json','private.pem','.git/config','auth-test.ts','tokenizer.ts'].map(name => entry(name,12));
    const clean = stageFiles(inventory);
    expect(clean.map(f => f.path)).toEqual(['output/report.html','tokenizer.ts']);
    expect(followStage({ dir:'projects/drop', activity:[request] }, clean, null, true)).toEqual({kind:'journal'});
    expect(followStage({ dir:'projects/drop', activity:[request,edit(11,'output/report.html')] }, clean, null, true)).toEqual({kind:'file',path:'output/report.html'});
  });

  it('상대 경로 편집은 정적 웹사이트를 유지하고 서버 코드 편집은 코드를 보여 준다', () => {
    const files = ['index.html', 'demo/index.html', 'demo/report.html', 'demo/styles/main.css', 'server/api.js'].map(p => entry(p));
    expect(follow([edit(12, './demo/styles/main.css')], files)).toEqual({ kind: 'file', path: 'demo/index.html' });
    expect(follow([edit(11, 'demo/report.html'), edit(12, 'demo/styles/main.css')], files)).toEqual({ kind: 'file', path: 'demo/report.html' });
    expect(follow([edit(12, 'server/api.js')], files)).toEqual({ kind: 'file', path: 'server/api.js' });
  });

  it('실제 내장 브라우저 이동만 따라가며 개발 서버는 프런트엔드 편집 중에도 유지한다', () => {
    const files = [entry('src/view.tsx'), entry('presentation.pptx')];
    const edits = [edit(12, 'src/view.tsx')];
    const remote = navigationAt('https://example.org/path?value=internal', 11000);
    expect(remote).toEqual({ at: 11000, local: false });
    expect(navigationAt('about:blank', 11000)).toBeNull();
    expect(follow(edits, files, remote)).toEqual({ kind: 'file', path: 'src/view.tsx' });
    expect(follow(edits, files, navigationAt('https://example.org', 13500))).toEqual({ kind: 'browser' });
    const dev = navigationAt('http://localhost:5173', 11000);
    expect(follow(edits, files, dev)).toEqual({ kind: 'browser' });
    expect(follow([...edits, edit(13, 'presentation.pptx')], files, dev)).toEqual({ kind: 'file', path: 'presentation.pptx' });
  });

  it('같은 세션의 개발 서버는 다음 웹 수정까지 유지하지만 다른 작업으로 넘어가면 비운다', () => {
    const dev = navigationAt('http://127.0.0.1:5173', 8500);
    const entries = [entry('src/view.tsx'), entry('index.html'), entry('report.pptx'), entry('server/api.ts')];
    expect(follow([], entries, dev)).toEqual({ kind: 'journal' });
    expect(follow([edit(12, 'src/view.tsx')], entries, dev)).toEqual({ kind: 'browser' });
    expect(follow([edit(12, 'src/view.tsx')], entries, null)).toEqual({ kind: 'file', path: 'src/view.tsx' });
    expect(follow([edit(12, 'index.html')], [entry('index.html', 13)], dev)).toEqual({ kind: 'browser' });
    expect(follow([edit(12, 'server/api.ts')], entries, dev)).toEqual({ kind: 'file', path: 'server/api.ts' });
    expect(follow([edit(12, 'report.pptx')], entries, dev)).toEqual({ kind: 'file', path: 'report.pptx' });
    expect(follow([edit(12, 'index.html')], [...entries, entry('output/photo.png', 13)], dev)).toEqual({ kind: 'file', path: 'output/photo.png' });
  });

  it('스크립트로 생성한 그림과 발표 자료는 해당 요청 시간 안에서 최신 것만 보여 준다', () => {
    const files = [entry('build.py'), entry('output/img.png', 12), entry('output/final.pptx', 14), entry('output/later.png', 24)];
    const run = [edit(11, 'build.py'), event(11.5, { tool: 'Bash', detail: 'python build.py' })];
    expect(follow(run, files.slice(0, 2))).toEqual({ kind: 'file', path: 'output/img.png' });
    expect(follow([...run, event(15, { kind: 'done' })], files)).toEqual({ kind: 'file', path: 'output/final.pptx' });
  });

  it('고정, 따라가기, 사라진 파일 복귀를 동기적으로 처리한다', () => {
    const auto = { kind: 'browser' } as const;
    const pin = { kind: 'file', path: 'demo.ts' } as const;
    expect(resolveStage(auto, pin, [entry(pin.path)])).toBe(pin);
    expect(resolveStage(auto, pin, [])).toBe(auto);
    expect(resolveStage(auto, null, [entry(pin.path)])).toBe(auto);
  });
});
