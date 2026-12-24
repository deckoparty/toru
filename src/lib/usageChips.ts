import { allowsDirect, ENGINES, type EngineId } from './providers';
import { tokenLabel, totalTokens, type UsageSnapshot } from './usage';

export interface LimitDisplay { name: string; remaining?: number; reset?: number; status?: string }
export interface UsageChip { id: EngineId; text: string; detail: string; low: boolean; current: boolean }

const engineName = (id: EngineId) => ENGINES.find(item => item.id === id)?.name ?? id;
const count = new Intl.NumberFormat('ko-KR');
const resetTime = new Intl.DateTimeFormat('ko-KR', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const resetLabel = (seconds: number) => resetTime.format(new Date(seconds * 1000)) + ' 초기화';

/** One status entry per installed engine: the shortest reported window, else the last measured request. */
export function usageChips({ installed, engine, limits, sample }: {
  installed: readonly EngineId[]; engine: EngineId | null;
  limits: (id: EngineId) => LimitDisplay[]; sample: (id: EngineId) => UsageSnapshot | undefined;
}): UsageChip[] {
  return installed.map(id => {
    const featured = limits(id).find((limit): limit is LimitDisplay & { remaining: number } => limit.remaining !== undefined);
    const tokens = totalTokens(sample(id)?.usage);
    const used = featured ? 100 - featured.remaining : undefined;
    const text = used !== undefined ? used + '%' : tokens !== undefined ? tokenLabel(tokens) : '—';
    const detail = [engineName(id), featured && used !== undefined ? `${featured.name} ${used}% 사용` : '',
      featured?.reset ? resetLabel(featured.reset) : '', tokens !== undefined ? `최근 요청 ${count.format(tokens)} 토큰` : '',
      allowsDirect(id) ? '' : '연결 준비 중'].filter(Boolean).join(' · ');
    return { id, text, detail, low: !!featured && featured.remaining <= 15, current: id === engine };
  });
}
