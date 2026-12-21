import { useCallback, useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { fetchCodexQuota, inTauri } from '../lib/bridge';
import { useStore } from '../store';
import { allowsDirect, conversationEngine, providerName, type Provider } from '../lib/providers';
import { totalTokens, type UsageSnapshot } from '../lib/usage';
import { liveQuota, quotaTimeline, readCodexQuota, remainingQuota, windowLabel, type CodexQuota, type QuotaWindow } from '../lib/quota';
import { CloseIcon, RefreshIcon } from './Icons';
import { Popover } from './Popover';
import './UsageBar.css';

const number = new Intl.NumberFormat('ko-KR');
const time = new Intl.DateTimeFormat('ko-KR', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const hour = new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit' });
const periods: Record<string, string> = { five_hour: '5시간', seven_day: '7일', seven_day_opus: '7일 · Opus', overage: '추가 사용량' };
const inSeconds = () => Math.floor(Date.now() / 1000);
const resetText = (seconds: number) => time.format(new Date(seconds * 1000)) + ' 초기화';

function useEngineSelection() {
  const main = useStore(s => s.view !== 'work');
  return useStore(s => main ? s.settings.engine : conversationEngine(s.settings.engine, s.data.projects.find(p => p.id === s.activeId)));
}

function useCodexQuota(enabled: boolean, panelOpen: boolean, latestRun?: string) {
  const [quota, setQuota] = useState<CodexQuota>();
  const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'unavailable'>('idle');
  const flight = useRef(false);
  const dailyQueued = useRef(false);
  const last = useRef(0);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const refresh = useCallback(async (includeDaily: boolean, force = false) => {
    if (!inTauri || !enabledRef.current || document.hidden) return;
    if (flight.current) { dailyQueued.current ||= includeDaily; return; }
    if (!force && Date.now() - last.current < 16_000) return;
    flight.current = true;
    setState('loading');
    try {
      const next = readCodexQuota(await fetchCodexQuota(includeDaily));
      // Don't merge a daily series across separately verified account reads.
      // Preserve daily data only by fetching it whenever the popover is active.
      if (enabledRef.current) { setQuota(next); setState(next ? 'ready' : 'unavailable'); }
    } catch {
      if (enabledRef.current) { setQuota(undefined); setState('unavailable'); }
    } finally {
      last.current = Date.now();
      flight.current = false;
      if (dailyQueued.current) {
        dailyQueued.current = false;
        if (!includeDaily && enabledRef.current) void refresh(true, true);
      }
    }
  }, []);
  useEffect(() => {
    if (!enabled) { setQuota(undefined); setState('idle'); last.current = 0; return; }
    const pause = setTimeout(() => void refresh(panelOpen), 450);
    return () => clearTimeout(pause);
  }, [enabled, latestRun, panelOpen, refresh]);
  useEffect(() => {
    if (!enabled) return;
    const visible = () => { if (!document.hidden) void refresh(panelOpen); };
    const timer = setInterval(visible, 5 * 60 * 1000);
    window.addEventListener('focus', visible);
    document.addEventListener('visibilitychange', visible);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', visible);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [enabled, panelOpen, refresh]);
  return { quota, state, refresh };
}

function TokenDetails({ sample }: { sample?: UsageSnapshot }) {
  if (!sample) return <p className="usage-empty">이 모델에서 측정된 요청이 없어요.</p>;
  const values = [['입력',sample.usage.inputTokens],['출력',sample.usage.outputTokens],['총 토큰',totalTokens(sample.usage)]] as const;
  return <section className="usage-token-detail" aria-label="최근 요청의 토큰">
    <p className="usage-subtitle">최근 요청 · <time dateTime={sample.requestAt}>{time.format(new Date(sample.requestAt))}</time></p>
    <dl className="usage-breakdown">{values.map(([label, val]) =>
      <div key={label}><dt>{label}</dt><dd>{val === undefined ? '미제공' : number.format(val)}</dd></div>)}</dl>
    {!!(sample.usage.cacheReadTokens || sample.usage.cacheWriteTokens) && <p className="usage-note">캐시는 입력에 포함돼요.
      {sample.usage.cacheReadTokens !== undefined && ' 읽기 ' + number.format(sample.usage.cacheReadTokens)}
      {sample.usage.cacheWriteTokens !== undefined && ' · 쓰기 ' + number.format(sample.usage.cacheWriteTokens)}</p>}
    {sample.usage.costUsd !== undefined && <p className="usage-note">엔진이 보고한 비용 · ${sample.usage.costUsd.toFixed(3)}</p>}
  </section>;
}

interface LimitDisplay { name: string; remaining?: number; reset?: number; status?: string; }
function Limits({ limits }: { limits: LimitDisplay[] }) {
  return <dl className="usage-limits" aria-label="플랜의 남은 한도">
    {limits.map(l => <div className="usage-limit" key={l.name}>
      <dt>{l.name}{l.reset && <time dateTime={new Date(l.reset * 1000).toISOString()}>{resetText(l.reset)}</time>}</dt>
      <dd>{l.remaining !== undefined ? <><b>{l.remaining}%</b><span> 남음</span></> : <span>{l.status || '잔여량 미제공'}</span>}</dd>
      {l.remaining !== undefined && <progress aria-label={l.name + ' 남은 한도'} max={100} value={l.remaining} />}
    </div>)}
  </dl>;
}

function QuotaHistory({ quota, current, fallback }: { quota: CodexQuota; current: QuotaWindow[]; fallback: string }) {
  const [tab, setTab] = useState<'limits' | 'daily'>('limits');
  const hasDaily = !!quota.daily;
  const latest = current[0] ?? quota.history.at(-1)?.windows[0];
  const seen = latest ? quotaTimeline(quota.history, latest.minutes) : [];
  const showDaily = tab === 'daily' && hasDaily;
  const days = quota.daily?.slice(-14) ?? [];
  const max = Math.max(1, ...days.map(x => x.tokens));
  return <section className="usage-history" aria-label="최근 플랜 사용량">
    <div className="usage-history-heading">
      <h3>최근 사용량</h3>
      {hasDaily && <div className="usage-history-switch" aria-label="사용량 종류">
        <button type="button" aria-pressed={!showDaily} onClick={() => setTab('limits')}>한도 변화</button>
        <button type="button" aria-pressed={showDaily} onClick={() => setTab('daily')}>일별 토큰</button>
      </div>}
    </div>
    {showDaily ? days.length ? <>
      <ul className="usage-chart chart-days" aria-label="날짜별로 제공된 토큰 합계">
        {days.map(day => <li key={day.date} title={day.date + ' · ' + number.format(day.tokens) + ' 토큰'} aria-label={day.date + ' ' + number.format(day.tokens) + ' 토큰'}>
          <i aria-hidden="true" style={{ '--bar': (day.tokens / max * 100) + '%' } as CSSProperties} />
        </li>)}
      </ul>
      <div className="usage-chart-axis"><span>{days[0].date.slice(5).replace('-', '.')}</span><span>{days.at(-1)?.date.slice(5).replace('-', '.')}</span></div>
      <p className="usage-note">Codex가 제공한 날짜별 기록이에요.</p>
    </> : <p className="usage-empty">집계된 날짜별 기록이 없어요.</p>
      : seen.length ? <>
        <ul className="usage-chart chart-quota" aria-label={windowLabel(latest!.minutes) + ' 한도에서 사용한 비율'}>
          {seen.map(item => <li key={item.observedAt} data-reset={item.reset || undefined}
            title={time.format(new Date(item.observedAt * 1000)) + ' · 사용 ' + item.usedPercent + '%' + (item.reset ? ' · 초기화 이후' : '')}
            aria-label={time.format(new Date(item.observedAt * 1000)) + ' 사용 ' + item.usedPercent + '%' + (item.reset ? ', 초기화 이후' : '')}>
            <i aria-hidden="true" style={{ '--bar': item.usedPercent + '%' } as CSSProperties} />
          </li>)}
        </ul>
        <div className="usage-chart-axis"><span>{time.format(new Date(seen[0].observedAt * 1000))}</span><span>{seen.length > 1 ? hour.format(new Date(seen.at(-1)!.observedAt * 1000)) : '첫 기록'}</span></div>
        <p className="usage-note">{windowLabel(latest!.minutes)} 한도 중 사용한 비율 · 지금 또르를 연 뒤의 기록{seen.some(x => x.reset) && ' · 점선은 초기화'}</p>
      </> : <p className="usage-empty">{fallback}</p>}
  </section>;
}

export function UsageControl({ onOpenChange }: { onOpenChange?: (open: boolean) => void }) {
  const engine = useEngineSelection();
  const engineReady = useStore(s => !!s.agents.codex?.installed);
  const byEngine = useStore(s => s.data.usageByEngine);
  const claudeSource = useStore(s => s.rateLimits);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [clock, setClock] = useState(inSeconds);
  const [filter, setFilter] = useState<Provider | null>(null);
  const [tokenDetail, setTokenDetail] = useState(false);
  const labelId = useId();
  const selected = filter ?? engine;
  const { quota, state, refresh } = useCodexQuota(engineReady && (engine === 'codex' || selected === 'codex'), !!anchor, byEngine?.codex?.runId);
  const codexLimits = liveQuota(quota, clock);
  const claudeLimits = Object.values(claudeSource)
    .filter(w => !!w.resetsAt && w.resetsAt > clock)
    .sort((a,b) => ({ five_hour:0, seven_day:1 }[a.kind] ?? 2) - ({ five_hour:0, seven_day:1 }[b.kind] ?? 2));
  const limits = (provider: Provider | null): LimitDisplay[] => provider === 'codex'
    ? codexLimits.map(l => ({ name:windowLabel(l.minutes), remaining:remainingQuota(l.usedPercent), reset:l.resetsAt }))
    : provider === 'claude' ? claudeLimits.map(l => ({ name:periods[l.kind] ?? '계정 한도',
      remaining:l.utilization === undefined ? undefined : 100 - Math.round(l.utilization * 100), reset:l.resetsAt,
      status:l.status === 'rejected' ? '한도 도달' : l.status === 'allowed_warning' ? '한도 임박' : undefined })) : [];
  const featured = limits(engine).find(l => l.remaining !== undefined);
  const tokens = totalTokens(engine ? byEngine?.[engine]?.usage : undefined);
  const remaining = featured?.remaining;
  const summary = remaining !== undefined ? `${remaining}% 남음`
    : tokens !== undefined ? `최근 ${number.format(tokens)} 토큰` : '사용량 —';
  const detail = [engine && providerName(engine), featured?.name, summary].filter(Boolean).join(' · ');
  const selectedLimits = limits(selected);
  const sample = selected ? byEngine?.[selected] : undefined;
  const realReports = [...new Set([...Object.keys(byEngine ?? {}), ...(engineReady ? ['codex'] : [])])]
    .filter(allowsDirect).filter(p => p !== engine);
  useEffect(() => {
    const tick = () => setClock(inSeconds());
    tick();
    const timer = setInterval(tick, 15_000);
    window.addEventListener('focus', tick);
    return () => { clearInterval(timer); window.removeEventListener('focus', tick); };
  }, []);
  useEffect(() => { if (quota) setClock(inSeconds()); }, [quota]);
  useEffect(() => { onOpenChange?.(!!anchor); }, [anchor, onOpenChange]);
  const close = (restore = false) => {
    if (restore) anchor?.focus();
    setAnchor(null); setFilter(null);
  };
  const unavailable = !inTauri ? '미리보기에는 계정 사용량이 없어요.' : !selected ? '입력창에서 모델을 먼저 선택해 주세요.'
    : selected === 'codex' ? state === 'loading' ? '한도를 확인하는 중이에요.' : '현재 Codex 계정의 한도를 확인할 수 없어요.'
    : '이 모델에서 남은 한도를 제공하지 않았어요.';
  const inspect = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (anchor) { close(); return; }
    setFilter(null); setTokenDetail(false); setAnchor(e.currentTarget);
    if (engine === 'codex') void refresh(true, true);
  };
  return <>
    <button className="usage-trigger" type="button" aria-haspopup="dialog" aria-expanded={!!anchor}
      aria-label={`사용량 보기 · ${detail}`} title={`사용량 보기 · ${detail}`} onClick={inspect}>
      {remaining !== undefined && <span className="usage-level" aria-hidden="true" data-low={remaining <= 15 || undefined}>
        <span style={{ width: `${remaining}%` }} />
      </span>}
      <span>{summary}</span>
    </button>
    {anchor && <Popover anchor={anchor} onClose={() => close()} align="right" minWidth={324} maxHeight={440} focusWithin adaptive>
      <section className="usage-panel" role="dialog" aria-labelledby={labelId}>
        <header><h2 id={labelId}>{selected && realReports.length === 0 ? providerName(selected) + ' ' : ''}사용량</h2>
          {selected === 'codex' && engineReady && <button type="button" className="iconbtn usage-refresh" aria-label="사용량 새로고침"
            title="새로고침" disabled={state === 'loading'} onClick={() => void refresh(true,true)}><RefreshIcon /></button>}
          <button type="button" className="iconbtn" aria-label="사용량 닫기" onClick={() => close(true)}><CloseIcon /></button>
        </header>
        {!!realReports.length && <div className="usage-switch" aria-label="사용량을 볼 모델 선택">
          {engine && <button type="button" aria-pressed={selected === engine} onClick={() => setFilter(null)}>{providerName(engine)}</button>}
          {realReports.map(p => <button type="button" key={p} aria-pressed={selected === p} onClick={() => { setFilter(p); if (p === 'codex') setTokenDetail(false); }}>{providerName(p)}</button>)}
        </div>}
        {selectedLimits.length > 0 ? <Limits limits={selectedLimits} /> : <p className="usage-empty" role="status">{unavailable}</p>}
        {selected === 'codex' && quota && (quota.history.length > 0 || quota.daily) && <QuotaHistory quota={quota} current={codexLimits}
          fallback="이 계정의 한도 관측 기록이 아직 없어요." />}
        {sample && <button type="button" className="usage-details-trigger" aria-expanded={tokenDetail} onClick={() => setTokenDetail(x => !x)}>
          {tokenDetail ? '요청별 토큰 닫기' : '최근 요청의 토큰 보기'}
        </button>}
        {sample && tokenDetail && <TokenDetails sample={sample} />}
      </section>
    </Popover>}
  </>;
}
