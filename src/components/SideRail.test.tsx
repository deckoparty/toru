import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { morePages, primaryPages } from './pages';
import { SideRail } from './SideRail';

const render = (props: Partial<Parameters<typeof SideRail>[0]> = {}) => renderToStaticMarkup(<SideRail
  panel={null} placement="dock" unread={0} home dropsRef={{ current: null }} onPanel={vi.fn()} onHome={vi.fn()} onPage={vi.fn()} onSettings={vi.fn()}
  {...props} />);

describe('활동 막대', () => {
  it('leads with the app mark, keeps frequent tools on the rail and the rest behind More', () => {
    const html = render();
    const order = ['aria-label="메인 대화"', 'aria-label="탐색"', 'aria-label="알림"', ...primaryPages.map(page => `aria-label="${page.label}"`), 'aria-label="더 보기"', 'aria-label="설정"']
      .map(label => html.indexOf(label));
    expect(order.every(index => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(morePages.map(page => page.id)).toEqual(['automations', 'skills']);
    // Secondary tools open on demand; they are not rendered until More is pressed.
    for (const page of morePages) expect(html).not.toContain(`>${page.label}<`);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
  });
  it('marks the open tool group and reports unread alerts without a visible count', () => {
    const html = render({ home: false, unread: 2, page: 'skills' });
    expect(html).not.toContain('aria-label="메인 대화" aria-current');
    expect(html).toContain('aria-label="더 보기" aria-haspopup="menu" aria-expanded="false" aria-current="page"');
    expect(html).toContain('새 알림 2개');
    expect(html).toContain('class="activity-dot"');
    expect(render({ page: 'mail' })).toMatch(/aria-label="메일"[^>]*aria-current="page"/);
  });
});
