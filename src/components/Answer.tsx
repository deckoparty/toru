import { memo, useMemo, useState, type MouseEvent } from 'react';
import { createTab, navigateTab, officeBrowser, projectBrowser } from '../lib/browser';
import { inTauri, openUrl } from '../lib/bridge';
import { chatToHtml } from '../lib/render';
import { useStore } from '../store';

export const Answer = memo(function Answer({ text, summary, openInOffice = true }: { text: string; summary?: boolean; openInOffice?: boolean }) {
  const markup = useMemo(() => ({ __html: chatToHtml(text) }), [text]);
  const [status, setStatus] = useState('');

  async function act(event: MouseEvent<HTMLElement>) {
    if (!(event.target instanceof Element)) return;
    const link = event.target.closest('a');
    if (link) {
      event.preventDefault();
      if (!inTauri) return setStatus('앱에서 링크를 열 수 있어요.');
      const state = useStore.getState();
      if (!openInOffice && state.view !== 'home') {
        await openUrl(link.href).catch(() => setStatus('링크를 열지 못했어요.'));
        return;
      }
      const scope = state.view === 'home' || !state.activeId ? officeBrowser : projectBrowser(state.activeId);
      setStatus('');
      state.focusBrowser();
      await navigateTab(createTab(scope), link.href).catch(() => setStatus('링크를 열지 못했어요.'));
      return;
    }
    const button = event.target.closest('[data-copy]');
    if (!button) return;
    const code = button.closest('.snippet')?.querySelector('pre code');
    try {
      await navigator.clipboard.writeText(code?.textContent ?? text);
      setStatus(code ? '코드를 복사했어요.' : '마크다운을 복사했어요.');
    } catch {
      setStatus('복사하지 못했어요. 텍스트를 선택해 복사하세요.');
    }
  }

  return <article onClick={act}>
    <div className="answer" dangerouslySetInnerHTML={markup} />
    {!summary && <footer className="answer-actions"><button type="button" data-copy>답변 복사</button><span role="status">{status}</span></footer>}
    {summary && status && <span role="status">{status}</span>}
  </article>;
});
