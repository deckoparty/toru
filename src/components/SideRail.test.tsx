import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { pages } from './pages';
import { SideRail } from './SideRail';

const rail = (extra: Partial<Parameters<typeof SideRail>[0]> = {}) => renderToStaticMarkup(
  <SideRail panel={null} placement="dock" unread={0} home dropsRef={{ current: null }} onPanel={vi.fn()} onHome={vi.fn()} onPage={vi.fn()} onSettings={vi.fn()} {...extra} />);
const BOLT = 'M13 2.5 3.5 14h9l-1 7.5L21 10h-9l1-7.5z';
/** `data-page="automations"` 버튼 하나의 내용. */
const pageButton = (html: string, id: string) => {
  const at = html.indexOf(`data-page="${id}"`);
  return html.slice(html.lastIndexOf('<button', at), html.indexOf('</button>', at));
};

describe('활동 막대', () => {
  it('항목마다 선 아이콘 하나씩: 또르 표시, 나침반·종, 구분선, 페이지, 설정', () => {
    const html = rail();
    expect(html.match(/title="([^"]+)"/g)).toEqual(['title="메인 대화"', 'title="탐색"', 'title="알림"', 'title="메일"', 'title="자동화"', 'title="스킬"', 'title="쉬는시간"', 'title="앱 설정"']);
    expect(html.match(/<svg/g)).toHaveLength(8);
    expect(html.match(/class="activity-item"/g)).toHaveLength(7);
    expect(html.match(/class="activity-item activity-home"/g)).toHaveLength(1);
    // 옆 패널(탐색·알림)과 본 화면을 바꾸는 페이지 사이에 구분선이 하나 있다.
    expect(html.match(/class="activity-rule"/g)).toHaveLength(1);
    expect(html.indexOf('title="알림"')).toBeLessThan(html.indexOf('activity-rule'));
    expect(html.indexOf('activity-rule')).toBeLessThan(html.indexOf('title="메일"'));
    expect(html.indexOf('activity-spacer')).toBeLessThan(html.indexOf('title="앱 설정"'));
  });

  it('자동화는 달력 대신 번개다', () => {
    const html = rail();
    const button = pageButton(html, 'automations');
    expect(button).toContain(BOLT);
    expect(button).not.toContain('<rect');
    expect(button).not.toContain('<circle');
    expect(html.match(/<rect/g)).toHaveLength(1); // 메일 봉투만 네모다. 또르 표시의 원은 circle이다.
    const { Icon } = pages.find(p => p.id === 'automations')!;
    expect(renderToStaticMarkup(<Icon />)).toContain(BOLT);
    expect(pages.map(p => p.label)).toEqual(['메일', '자동화', '스킬', '쉬는시간']);
  });

  it('안 읽은 알림은 종에, 열린 페이지는 해당 항목에 표시한다', () => {
    const html = rail({ unread: 2, page: 'automations' });
    expect(html.match(/class="activity-dot"/g)).toHaveLength(1);
    expect(html).toContain('새 알림 2개');
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(pageButton(html, 'automations')).toContain('aria-current="page"');
    expect(pageButton(html, 'mail')).not.toContain('aria-current');
  });

  it('메인 대화가 보이면 또르 표시가 열린 항목이고, 다른 화면이나 도구 페이지에서는 아니다', () => {
    expect(rail()).toMatch(/aria-label="메인 대화"\s+aria-current="page"/);
    expect(rail({ home: false })).not.toContain('aria-current');
    const page = rail({ page: 'mail' });
    expect(page.match(/aria-current="page"/g)).toHaveLength(1);
    expect(page).toMatch(/title="메일" aria-label="메일" aria-current="page"/);
  });
});
