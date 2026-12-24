import { useCallback, useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { fetchCodexQuota, inTauri } from '../lib/bridge';
import { useStore } from '../store';
import { allowsDirect, conversationEngine, ENGINES, providerName, type EngineId, type Provider } from '../lib/providers';
import { usageChips, type LimitDisplay } from '../lib/usageChips';
import { totalTokens, type UsageSnapshot } from '../lib/usage';
import { liveQuota, quotaTimeline, readCodexQuota, remainingQuota, windowLabel, type CodexQuota, type QuotaWindow } from '../lib/quota';
import { CloseIcon, RefreshIcon, ScreenIcon } from './Icons';
import { EngineGlyph } from './EngineGlyph';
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
        <p className="usage-note">{windowLabel(latest!.minutes)} 한도 중 사용한 비율 · 지금 Toru를 연 뒤의 기록{seen.some(x => x.reset) && ' · 점선은 초기화'}</p>
      </> : <p className="usage-empty">{fallback}</p>}
  </section>;
}

/** 하단 상태 표시줄: 설치된 각 실행기의 한도를 한 줄에 보여 준다. 보는 중인 모델과 무관하게 모두 읽는다. */
export function UsageBar({ onOpenChange }: { onOpenChange?: (open: boolean) => void }) {
  const engine = useEngineSelection();
  const agents = useStore(s => s.agents);
  const refreshAgents = useStore(s => s.refreshAgents);
  const byEngine = useStore(s => s.data.usageByEngine);
  const claudeSource = useStore(s => s.rateLimits);
  const runningCount = useStore(s => s.running.length + (s.data.office ?? []).reduce((n, t) => n + t.runs.filter(r => r.state === 'running').length, 0));
  const saveError = useStore(s => s.saveError);
  const retrySave = useStore(s => s.retrySave);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [picked, setPicked] = useState<EngineId | null>(null);
  const [clock, setClock] = useState(inSeconds);
  const [filter, setFilter] = useState<Provider | null>(null);
  const [tokenDetail, setTokenDetail] = useState(false);
  const labelId = useId();
  const installed = ENGINES.filter(({ id }) => agents[id]?.installed);
  const isInstalled = new Set(installed.map(item => item.id));
  const viewed = filter ?? picked ?? engine;
  const { quota, state, refresh } = useCodexQuota(isInstalled.has('codex'), !!anchor && viewed === 'codex', byEngine?.codex?.runId);
  const codexLimits = liveQuota(quota, clock);
  const claudeLimits = Object.values(claudeSource)
    .filter(w => !!w.resetsAt && w.resetsAt > clock)
    .sort((a,b) => ({ five_hour:0, seven_day:1 }[a.kind] ?? 2) - ({ five_hour:0, seven_day:1 }[b.kind] ?? 2));
  const limits = (id: EngineId | null): LimitDisplay[] => id === 'codex'
    ? codexLimits.map(l => ({ name:windowLabel(l.minutes), remaining:remainingQuota(l.usedPercent), reset:l.resetsAt }))
    : id === 'claude' ? claudeLimits.map(l => ({ name:periods[l.kind] ?? '계정 한도',
      remaining:l.utilization === undefined ? undefined : 100 - Math.round(l.utilization * 100), reset:l.resetsAt,
      status:l.status === 'rejected' ? '한도 도달' : l.status === 'allowed_warning' ? '한도 임박' : undefined })) : [];
  const measured = (id: EngineId | null) => id && allowsDirect(id) ? byEngine?.[id] : undefined;
  const chips = usageChips({ installed: installed.map(item => item.id), engine, limits, sample: measured });
  const nameOf = (id: EngineId) => ENGINES.find(item => item.id === id)?.name ?? id;
  const sample = measured(viewed);
  // The switch offers every installed engine or one with a record; the chip that opened the panel stays first.
  const origin = picked ?? engine;
  const direct = (id: EngineId | null): id is Provider => !!id && allowsDirect(id);
  const others = [...new Set<EngineId>([...installed.map(item => item.id), ...Object.keys(byEngine ?? {}) as Provider[]])].filter(direct);
  const tabs = direct(origin) && !others.includes(origin) ? [origin, ...others] : others;
  const unavailable = !inTauri ? '미리보기에는 계정 사용량이 없어요.' : !viewed ? '설치된 실행기를 찾지 못했어요. 설정의 모델에서 설치 상태를 확인해 주세요.'
    : !allowsDirect(viewed) ? `${nameOf(viewed)}는 아직 연결할 수 없어서 사용량을 받지 않아요.`
    : viewed === 'codex' ? state === 'loading' ? '한도를 확인하는 중이에요.' : '현재 Codex 계정의 한도를 확인할 수 없어요.'
    : !isInstalled.has(viewed) ? '이 실행기는 이 기기에 설치되어 있지 않아요.' : '이 모델에서 남은 한도를 제공하지 않았어요.';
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
    setAnchor(null); setFilter(null); setPicked(null);
  };
  const inspect = (target: HTMLButtonElement, id: EngineId | null) => {
    if (anchor) { close(); return; }
    setFilter(null); setTokenDetail(false); setPicked(id); setAnchor(target);
    if (id === 'codex') void refresh(true, true);
  };
  const shownLimits = limits(viewed);
  return <>
    <footer className="status-bar" aria-label="앱 상태">
      <div className="status-usage" role="group" aria-label="사용량">
        <span className="status-label" aria-hidden="true">사용</span>
        {chips.length ? chips.map(chip => <button key={chip.id} type="button" className="usage-chip" data-engine={chip.id}
          data-active={chip.current || undefined} data-low={chip.low || undefined} aria-haspopup="dialog"
          aria-expanded={!!anchor && picked === chip.id && !filter}
          aria-label={`사용량 보기 · ${chip.detail}`} title={`사용량 보기 · ${chip.detail}`} onClick={e => inspect(e.currentTarget, chip.id)}>
          <EngineGlyph engine={chip.id} />
          <span className="usage-value">{chip.text}</span>
        </button>)
          : <button type="button" className="usage-chip usage-chip-empty" aria-haspopup="dialog" aria-expanded={!!anchor && !filter}
            aria-label={`사용량 보기 · ${unavailable}`} title={`사용량 보기 · ${unavailable}`} onClick={e => inspect(e.currentTarget, null)}>
            <span className="usage-value">사용량 —</span>
          </button>}
        <button type="button" className="iconbtn status-refresh" aria-label="사용량 새로고침" title="설치 상태와 한도 새로고침"
          onClick={() => { void refreshAgents(); void refresh(true, true); }}><RefreshIcon /></button>
      </div>
      {saveError && <button type="button" className="status-alert" role="alert" onClick={() => void retrySave()}>기록을 저장하지 못했어요 · 다시 시도</button>}
      <span className="status-spacer" />
      {runningCount > 0 && <span className="status-activity" aria-label={`진행 중인 작업 ${runningCount}개`}><ScreenIcon />{runningCount}</span>}
    </footer>
    {anchor && <Popover anchor={anchor} onClose={() => close()} align="right" minWidth={324} maxHeight={440} focusWithin adaptive floating>
      <section className="usage-panel" role="dialog" aria-labelledby={labelId}>
        <header><h2 id={labelId}>{viewed && tabs.length <= 1 ? (direct(viewed) ? providerName(viewed) : nameOf(viewed)) + ' ' : ''}사용량</h2>
          {viewed === 'codex' && isInstalled.has('codex') && <button type="button" className="iconbtn usage-refresh" aria-label="사용량 새로고침"
            title="새로고침" disabled={state === 'loading'} onClick={() => void refresh(true,true)}><RefreshIcon /></button>}
          <button type="button" className="iconbtn" aria-label="사용량 닫기" onClick={() => close(true)}><CloseIcon /></button>
        </header>
        {tabs.length > 1 && <div className="usage-switch" aria-label="사용량을 볼 모델 선택">
          {tabs.map(tab => <button type="button" key={tab} aria-pressed={viewed === tab}
            onClick={() => { setFilter(tab === origin ? null : tab); setPicked(null); if (tab === 'codex') setTokenDetail(false); }}>{providerName(tab)}</button>)}
        </div>}
        {shownLimits.length > 0 ? <Limits limits={shownLimits} /> : <p className="usage-empty" role="status">{unavailable}</p>}
        {viewed === 'codex' && quota && (quota.history.length > 0 || quota.daily) && <QuotaHistory quota={quota} current={codexLimits}
          fallback="이 계정의 한도 관측 기록이 아직 없어요." />}
        {sample && <button type="button" className="usage-details-trigger" aria-expanded={tokenDetail} onClick={() => setTokenDetail(x => !x)}>
          {tokenDetail ? '요청별 토큰 닫기' : '최근 요청의 토큰 보기'}
        </button>}
        {sample && tokenDetail && <TokenDetails sample={sample} />}
      </section>
    </Popover>}
  </>;
}
