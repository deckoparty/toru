import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_PROFILE, type AgentProfile } from '../lib/persona';
import { AgentSettings } from './AgentSettings';

describe('agent settings', () => {
  const render = (profile: AgentProfile) =>
    renderToStaticMarkup(<AgentSettings profile={profile} save={vi.fn()} close={vi.fn()} />);

  it('labels the round character Decko without changing the default persona', () => {
    expect(DEFAULT_PROFILE.shape).toBe('drop');
    expect(render(DEFAULT_PROFILE)).toContain('>덱코<');
  });

  it('shows the selected character and name without a separate app icon tile', () => {
    for (const profile of [DEFAULT_PROFILE, { ...DEFAULT_PROFILE, name: '새 이름', shape: 'round', color: 'coral' } as const]) {
      const markup = render(profile);
      expect(markup).not.toContain('앱 아이콘');
      expect(markup).not.toContain('agent-tile-preview');
      const preview = markup.slice(markup.indexOf('aria-label="에이전트 미리보기"'));
      expect(preview).toContain('personal-agent--preview');
      expect(preview).toContain(`data-agent-shape="${profile.shape}"`);
      expect(preview).toContain(`data-agent-color="${profile.color}"`);
      expect(preview).toContain(`<b>${profile.name}</b>`);
    }
  });
});
