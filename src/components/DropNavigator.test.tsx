import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_PROFILE } from '../lib/persona';
import { chosenEngine, conversationEngine } from '../lib/providers';
import type { Project } from '../types';
import { DropNavigator } from './DropNavigator';
import { DropSettingsPanel, type DropSettingsPanelProps } from './DropSettings';
import type { Choice } from './EngineSettings';

const drop = (id: string, name: string, sectionId = 's', extra: Partial<Project> = {}): Project => ({
  id, sectionId, name, goal: '', dir: 'projects/' + id, imported: false, phase: 'plan',
  suggestions: [], staff: {}, sessionId: '', messages: [], activity: [], createdAt: '', updatedAt: '2026-12-17T01:44:00Z', ...extra,
});
const sections = [{ id: 's', name: '프로젝트' }, { id: 't', name: '스터디' }];
const choice = (id: string, label: string): Choice => ({ id, label, hint: '미리보기' } as Choice);
const choices = [choice('inherit', '기본 모델 사용'), choice('claude', 'Claude'), choice('codex', 'Codex'), choice('gemini', 'Gemini')];
const panel = (project: Project, page: DropSettingsPanelProps['page'], extra: Partial<DropSettingsPanelProps> = {}) => renderToStaticMarkup(
  <DropSettingsPanel project={project} sections={sections} choices={choices} engine={chosenEngine('claude', project)}
    current={conversationEngine('claude', project)} busy={false} page={page}
    onPage={vi.fn()} onDone={vi.fn()} onAsk={vi.fn()} onRename={vi.fn()} onMove={vi.fn()} onAddSection={vi.fn()} onChooseModel={vi.fn()} onDelete={vi.fn()}
    {...extra} />);
const checkedRow = (html: string) => { const at = html.indexOf('aria-checked="true"'); return html.slice(at, html.indexOf('</button>', at)); };

describe('방울 탐색', () => {
  it('puts a settings button beside every Drop row and drops the full-list shortcut', () => {
    const html = renderToStaticMarkup(<DropNavigator open placement="dock" blocked={false}
      projects={[drop('a', '자료 정리'), drop('b', '발표 준비', 't')]} turns={[]} running={[]} current="a" searchRef={{ current: null }} focusRequest={0}
      profile={DEFAULT_PROFILE} home target={undefined} onChoose={vi.fn()} onNew={vi.fn()} onClose={vi.fn()} onAsk={vi.fn()} />);
    expect(html.match(/aria-label="[^"]*" title="방울 설정"/g)).toEqual(['aria-label="발표 준비 방울 설정" title="방울 설정"', 'aria-label="자료 정리 방울 설정" title="방울 설정"']);
    expect(html.match(/class="drop-nav-item"/g)).toHaveLength(2);
    expect(html).toContain('class="drop-nav-row" aria-current="true" data-drop-id="a" title="자료 정리"');
    expect(html).toContain('aria-label="새 방울"');
    expect(html).not.toContain('모든 방울 보기');
  });

  it('offers name, section, model and deletion, without a folder action in the browser preview', () => {
    const main = panel(drop('a', '자료 정리'), 'main');
    expect(main).toContain('role="dialog"');
    expect(main).toContain('aria-label="자료 정리 방울 설정"');
    for (const label of ['이름', '섹션', '모델', '방울 삭제']) expect(main).toContain('>' + label + '<');
    expect(main).toContain('<b>자료 정리</b><');
    expect(main).toContain('<b>프로젝트</b>');
    expect(main).toContain('<b>Claude</b>');
    expect(main).not.toContain('폴더 열기');
    expect(panel(drop('a', '자료 정리', 'gone'), 'main')).toContain('<b>없음</b>');
    expect(panel(drop('a', '자료 정리'), 'main', { engine: null })).toContain('<b>선택 안 함</b>');
    expect(panel(drop('a', '자료 정리'), 'name')).toContain('aria-label="방울 이름"');
  });

  it('marks the current section and offers the others and a new one', () => {
    const html = panel(drop('a', '자료 정리'), 'section');
    expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
    expect(checkedRow(html)).toContain('프로젝트');
    expect(html).toContain('스터디');
    expect(html).toContain('새 섹션');
    expect(html).not.toContain('aria-label="새 섹션 이름"');
  });

  it('checks the Drop’s own model, otherwise the default, and names the model an ongoing chat keeps', () => {
    const inherit = panel(drop('a', '자료 정리'), 'model');
    expect(inherit).toContain('기본 모델 사용');
    expect(inherit).toContain('Gemini');
    expect(checkedRow(inherit)).toContain('기본 모델 사용');
    expect(inherit).not.toContain('이어가는 대화는');
    const own = panel(drop('a', '자료 정리', 's', { engine: 'gemini' }), 'model');
    expect(checkedRow(own)).toContain('Gemini');
    const kept = panel(drop('a', '자료 정리', 's', { engine: 'gemini', sessionId: 'thread', agent: 'codex' }), 'model');
    expect(kept).toContain('이어가는 대화는 Codex로 이어가고');
  });
});
