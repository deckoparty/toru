import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { Automations, AutomationDialog } from './Automations';
import { Skills } from './Skills';
import type { OfficeData, Automation } from '../types';
import { demoData } from '../lib/demoData';
import { useStore } from '../store';

// 서버 렌더링에서 zustand 은 초기 상태만 읽으므로, 페이지가 읽는 최소한의 저장소를 대신 둔다.
vi.mock('../store', () => {
  type Slice = { data: OfficeData };
  let state: Slice = { data: undefined as unknown as OfficeData };
  const useStore = Object.assign((selector: (s: Slice) => unknown) => selector(state), {
    getState: () => state,
    setState: (next: Partial<Slice> | ((s: Slice) => Partial<Slice>)) => { state = { ...state, ...(typeof next === 'function' ? next(state) : next) }; },
  });
  return { useStore };
});

const BOLT = 'M13 2.5 3.5 14h9l-1 7.5L21 10h-9l1-7.5z';
const fixed = new Date(2026, 11, 23, 14, 30).getTime();
const page = () => renderToStaticMarkup(<Automations onClose={() => {}} onNew={() => {}} onDelete={() => {}} />);
/** `undefined`면 예시 자동화를 그대로 둔다. */
const setData = (automations: Automation[] | undefined) =>
  useStore.setState({ data: { ...demoData(fixed), ...(automations === undefined ? {} : { automations }) } });
/** `name` 제목이 든 행 하나의 HTML. */
const row = (html: string, name: string) => {
  const at = html.indexOf(`<b>${name}</b>`);
  return html.slice(html.lastIndexOf('<li class="catalog-row', at), html.indexOf('</li>', at));
};

describe('자동화 페이지', () => {
  it('행을 일과 대상 · 일정 · 사용 세 열로 맞추고 대상의 표식을 앞에 세운다', () => {
    setData(undefined);
    const html = page();
    expect(html).toContain('3개 · 1개 꺼짐');
    expect(html).toContain(BOLT);
    expect(html).toContain('<span>일과 대상</span><span>일정</span><span>사용</span>');
    expect(html.match(/class="catalog-row has-side"/g)).toHaveLength(3);
    expect(html.match(/class="catalog-cadence"/g)).toHaveLength(3);
    expect(html.match(/role="switch"/g)).toHaveLength(3);
    // 일반 대화: 또르 방울 표식. 일정 열은 주기 · 다음 실행 · 마지막 실행 세 줄.
    const briefing = row(html, '아침 브리핑');
    expect(briefing).toContain('<span class="catalog-meta">일반 대화</span>');
    expect(briefing).toContain('toolbar-icon');
    expect(briefing).not.toContain('office-project-mark');
    expect(briefing).toContain('>주중 09:00<');
    expect(briefing).toContain('다음 실행 ');
    expect(briefing).toContain('마지막 실행 성공 · ');
    // 방울에 맡긴 일: 그 방울의 표식과 이름.
    const deps = row(html, '의존성 점검');
    expect(deps).toContain('office-project-mark');
    expect(deps).toContain('산책 경로 앱');
    expect(deps).toContain('>매주 월요일 10:00<');
    // 꺼진 일: 다음 실행 대신 꺼짐.
    const blog = row(html, '블로그 초안');
    expect(blog).toContain('data-off="true"');
    expect(blog).toContain('>매주 금요일 18:00<');
    expect(blog).toContain('>꺼짐<');
    expect(blog).toContain('아직 실행되지 않았어요');
    expect(html.match(/data-off="true"/g)).toHaveLength(1);
  });

  it('대상 방울이 지워졌으면 표식 대신 번개를 두고 안내한다', () => {
    setData([{ id: 'a', name: '지운 방울 자동화', prompt: '정리해 줘', project: 'gone', schedule: { kind: 'daily', time: '09:00' }, enabled: true, createdAt: '' }]);
    const html = page();
    const orphan = row(html, '지운 방울 자동화');
    expect(orphan).toContain('지워진 방울');
    expect(orphan).toContain(BOLT);
    expect(orphan).not.toContain('office-project-mark');
    expect(orphan).not.toContain('toolbar-icon');
    expect(html).toContain('>1개<');
    expect(html).not.toContain('꺼짐');
  });

  it('자동화가 없으면 목록 대신 안내와 만들기 단추를 둔다', () => {
    setData([]);
    const html = page();
    expect(html).toContain('아직 자동화가 없어요');
    expect(html).toContain('자동화 만들기');
    expect(html).toContain('catalog-empty-mark');
    expect(html).not.toContain('catalog-columns');
    expect(html).not.toContain('<ul');
    expect(html).not.toContain('catalog-count');
  });

  it('새 자동화 폼은 주기와 시각을 실행 일정 한 묶음에 둔다', () => {
    const html = renderToStaticMarkup(<AutomationDialog close={() => {}} onCreate={() => {}} />);
    const at = html.indexOf('<fieldset class="field automation-schedule"><legend class="fieldlabel">실행 일정</legend>');
    expect(at).toBeGreaterThan(0);
    const group = html.slice(at, html.indexOf('</fieldset>'));
    expect(group.match(/aria-label="주기"/g)).toHaveLength(1);
    expect(group).toContain('aria-label="시각"');
    expect(group).not.toContain('요일'); // 매주를 고르기 전에는 요일이 없다.
    expect(html.slice(0, at)).toContain('aria-label="대상 방울"');
  });
});

describe('스킬 페이지', () => {
  it('스킬과 범위 · 사용 두 열을 맞추고 범위 방울의 표식은 범위 줄에 남긴다', () => {
    useStore.setState({ data: demoData(fixed) });
    const html = renderToStaticMarkup(<Skills onClose={() => {}} />);
    expect(html).toContain('<span>스킬과 범위</span><span>사용</span>');
    expect(html).toContain('4개 · 1개 꺼짐');
    expect(html.match(/class="catalog-row"/g)).toHaveLength(4);
    expect(html).not.toContain('catalog-row has-side');
    const scoped = row(html, 'walk-route');
    expect(scoped).toContain('office-project-mark');
    expect(scoped).toContain('산책 경로 앱');
    expect(html).toContain('앱 전체');
  });
});
