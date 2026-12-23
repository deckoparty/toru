import { ClaudeMark } from './OfficeMarks';

/** A provider's mark. It only labels which CLI ran or would run; the personal agent never borrows it. */
export function EngineGlyph({ engine, size = 17 }: { engine: string; size?: number }) {
  if (engine === 'claude') return <ClaudeMark />;
  return <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"
    strokeLinejoin="round" aria-hidden="true">
    {engine === 'codex' ? <path d="m4.4 5.6 4.3 4.3-4.3 4.3m6.8 0h4.4" />
      : engine === 'gemini' ? <path d="M10 2.8c.7 4.2 3 6.5 7.2 7.2-4.2.7-6.5 3-7.2 7.2-.7-4.2-3-6.5-7.2-7.2 4.2-.7 6.5-3 7.2-7.2Z" />
      : engine === 'pi' ? <path d="M3.5 7h13M6.5 7 5 16.5M13.5 7 12 16.5M6.3 7V4.2M13.3 7V4.2" />
      : engine === 'copilot' ? <><rect x="2.5" y="6.5" width="6.2" height="6.5" rx="2.6" /><rect x="11.3" y="6.5" width="6.2" height="6.5" rx="2.6" /><path d="M8.7 9.5h2.6" /></>
      : engine === 'cursor' ? <path d="M5 3.5 16.5 10.8l-5.6 1.6-2.6 5.1Z" />
      : <path d="M5 6h10M5 10h7M5 14h10" />}
  </svg>;
}
