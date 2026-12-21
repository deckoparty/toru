import { describe, expect, it, vi } from 'vitest';
import { handleLine, type ChatRequest } from './bridge';
import { innerCommand } from './agents';

const req = (provider: ChatRequest['provider']) => {
  const r = { runId: `r-${provider}`, provider, prompt: '', project: '', tools: '', allowed: '', guide: '', effort: 'low', maxBudget: 0.5, onSession: vi.fn(), onText: vi.fn(), onTool: vi.fn(), onUsage: vi.fn() } satisfies ChatRequest;
  return r;
};
const feed = (r: ChatRequest, lines: object[]) => lines.map((l) => handleLine(JSON.stringify(l), r)).find(Boolean);

describe('codex 출력 해석', () => {
  it('shows a pending search before Codex reports the actual query on completion', () => {
    const r = req('codex');
    feed(r, [
      { type:'item.started', item:{ type:'web_search', query:'', action:{ type:'other' } } },
      { type:'item.completed', item:{ type:'web_search', query:'WebView2 Playwright', results:[{ url:'not for display' }] } },
    ]);
    expect(r.onTool.mock.calls.map(([tool]) => tool.label)).toEqual(['웹 검색 중', '웹 검색: WebView2 Playwright']);
  });
  // 실제 `codex exec --json` 출력에서 가져온 모양
  const lines = [
    { type: 'thread.started', thread_id: 't-1' },
    { type: 'turn.started' },
    { type: 'item.completed', item: { id: 'item_0', type: 'agent_message', text: 'a.txt 를 만들게요.' } },
    { type: 'item.started', item: { id: 'item_1', type: 'command_execution', command: '"C:\\\\Windows\\\\System32\\\\WindowsPowerShell\\\\v1.0\\\\powershell.exe" -Command "Set-Content a.txt hi"', status: 'in_progress' } },
    { type: 'item.completed', item: { id: 'item_1', type: 'command_execution', status: 'completed' } },
    { type: 'turn.completed', usage: { input_tokens: 54565, cached_input_tokens: 47872, output_tokens: 171 } },
  ];
  it('대화 번호 · 답 · 명령 · 사용량을 꺼낸다', () => {
    const r = req('codex');
    expect(feed(r, lines)).toBeUndefined();
    expect(r.onSession).toHaveBeenCalledWith('t-1');
    expect(r.onText).toHaveBeenCalledWith('a.txt 를 만들게요.');
    expect(r.onTool).toHaveBeenCalledTimes(1); // 시작만 센다 (완료는 중복)
    expect(r.onTool.mock.calls[0][0].label).toBe('실행: Set-Content a.txt hi');
    expect(r.onUsage).toHaveBeenCalledWith({ inputTokens: 54565, outputTokens: 171, cacheReadTokens: 47872 });
  });
  it('실패는 문자열로 돌려준다', () => {
    expect(feed(req('codex'), [{ type: 'turn.failed', error: { message: '로그인이 필요합니다' } }])).toBe('로그인이 필요합니다');
  });
  it('PowerShell 껍데기를 벗긴다', () => {
    expect(innerCommand('"C:\\\\x\\\\powershell.exe" -Command \'echo done\'')).toBe('echo done');
    expect(innerCommand('git status')).toBe('git status');
  });
});

describe('gemini 출력 해석', () => {
  it('조각 답을 모아 한 번에 보내고 도구 이름을 통일한다', () => {
    const r = req('gemini');
    const err = feed(r, [
      { type: 'init', session_id: 'g-1' },
      { type: 'message', role: 'assistant', content: '파일을 ' },
      { type: 'message', role: 'assistant', content: '만들게요.' },
      { type: 'tool_use', tool_name: 'write_file', parameters: { file_path: 'C:\\w\\app.js' } },
      { type: 'result', status: 'success', stats: { input_tokens: 100, output_tokens: 20 } },
    ]);
    expect(err).toBeUndefined();
    expect(r.onSession).toHaveBeenCalledWith('g-1');
    expect(r.onText).toHaveBeenCalledWith('파일을 만들게요.');
    expect(r.onTool.mock.calls[0][0]).toMatchObject({ tool: 'Write', label: 'app.js 만들기' });
    expect(r.onUsage).toHaveBeenCalledWith({ inputTokens: 100, outputTokens: 20 });
  });
});
