import { allowsDirect, type Provider } from './providers';
import type { RateLimit } from '../types';

/** Inclusive input; cache reads/writes are included, never added to the total again. */
export interface RunUsage {
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  costUsd?: number;
}

export interface UsageSnapshot { runId: string; requestAt: string; usage: RunUsage }
export type UsageByEngine = Partial<Record<Provider, UsageSnapshot>>;

const count = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : undefined;
const decimals = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined;
const rec = (raw: unknown): Record<string, unknown> => raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
const put = (u: RunUsage, key: keyof RunUsage, v: number | undefined) => { if (v !== undefined) u[key] = v; };
const atMost = (part: number | undefined, whole: number | undefined) =>
  part !== undefined && (whole === undefined || part <= whole) ? part : undefined;

export function decodeUsage(provider: Provider, raw: unknown, cost?: unknown): RunUsage | undefined {
  const row = rec(raw), usage: RunUsage = {};
  if (provider === 'claude') {
    const uncached = count(row.input_tokens);
    const read = count(row.cache_read_input_tokens), write = count(row.cache_creation_input_tokens);
    put(usage, 'inputTokens', uncached === undefined ? undefined : count(uncached + (read ?? 0) + (write ?? 0)));
    put(usage, 'cacheReadTokens', read);
    put(usage, 'cacheWriteTokens', write);
    put(usage, 'costUsd', decimals(cost));
  } else {
    const input = count(row.input_tokens ?? (provider === 'gemini' ? row.input : undefined));
    put(usage, 'inputTokens', input);
    put(usage, 'cacheReadTokens', atMost(count(provider === 'codex' ? row.cached_input_tokens : row.cached), input));
    if (provider === 'codex') put(usage, 'cacheWriteTokens', atMost(count(row.cache_write_input_tokens), input));
  }
  put(usage, 'outputTokens', count(row.output_tokens ?? (provider === 'gemini' ? row.output : undefined)));
  return Object.keys(usage).length ? usage : undefined;
}

export const totalTokens = (usage?: RunUsage) => {
  if (usage?.inputTokens === undefined || usage.outputTokens === undefined) return undefined;
  return count(usage.inputTokens + usage.outputTokens);
};

export function readUsageSeries(raw: unknown): UsageByEngine {
  const result: UsageByEngine = {};
  for (const [id, entry] of Object.entries(rec(raw))) {
    if (!allowsDirect(id)) continue;
    const sample = rec(entry);
    if (typeof sample.runId !== 'string' || typeof sample.requestAt !== 'string'
       || !Number.isFinite(Date.parse(sample.requestAt))) continue;
    const source = rec(sample.usage), usage: RunUsage = {};
    for (const key of ['inputTokens','outputTokens','cacheReadTokens','cacheWriteTokens'] as const) put(usage, key, count(source[key]));
    if (id === 'claude') put(usage, 'costUsd', decimals(source.costUsd));
    if (Object.keys(usage).length) result[id] = { runId: sample.runId, requestAt: sample.requestAt, usage };
  }
  return result;
}

export function addMeasurement(current: UsageByEngine, provider: Provider, reported: UsageSnapshot): UsageByEngine {
  const previous = current[provider];
  if (previous?.runId === reported.runId || (previous && Date.parse(previous.requestAt) > Date.parse(reported.requestAt))) return current;
  return { ...current, [provider]: reported };
}

export function readUsageReceipts(raw: unknown): string[] {
  return Array.isArray(raw) ? [...new Set(raw.filter((id): id is string =>
    typeof id === 'string' && /^[a-z]+_[a-f0-9-]{36}$/.test(id)))].slice(-800) : [];
}

export function measuredRequest(seen: string[], runId: string): string[] {
  return seen.includes(runId) ? seen : [...seen, runId].slice(-800);
}

export function decodeClaudeLimits(raw: unknown): RateLimit[] {
  const info = rec(raw);
  const make = (kind: string, item: unknown): RateLimit | undefined => {
    const row = rec(item);
    const status = row.status;
    const ratio = decimals(row.utilization);
    const utilization = ratio === undefined || ratio > 1 ? undefined : ratio;
    const reset = decimals(row.resetsAt);
    const resetsAt = reset !== undefined && Number.isFinite(new Date(reset * 1000).getTime()) ? reset : undefined;
    if (!['allowed', 'allowed_warning', 'rejected'].includes(String(status))) return undefined;
    if (utilization === undefined && resetsAt === undefined && status === 'allowed') return undefined;
    return { kind, status: String(status), utilization, resetsAt };
  };
  const windows = Object.entries(rec(info.unifiedWindows)).flatMap(([kind, row]) => {
    const limit = make(kind, row);
    return limit ? [limit] : [];
  });
  if (windows.length) return windows;
  const one = make(typeof info.rateLimitType === 'string' ? info.rateLimitType : 'reported', info);
  return one ? [one] : [];
}

/** A plan window a CLI reported mid-run, kept with the record so it survives a restart. */
export interface SavedLimit extends RateLimit { observedAt: number }
const WEEK = 7 * 86400;

export function readSavedLimits(raw: unknown): SavedLimit[] {
  if (!Array.isArray(raw)) return [];
  const now = Math.floor(Date.now() / 1000);
  const seen = new Set<string>();
  return raw.flatMap(item => {
    const row = rec(item), kind = row.kind, status = row.status, observedAt = count(row.observedAt);
    if (typeof kind !== 'string' || !kind || kind.length > 32 || typeof status !== 'string' || !status || seen.has(kind)
      || observedAt === undefined || observedAt > now + 300 || now - observedAt > WEEK) return [];
    const utilization = decimals(row.utilization), resetsAt = decimals(row.resetsAt);
    if (utilization !== undefined && utilization > 1) return [];
    if (resetsAt !== undefined && (!Number.isFinite(new Date(resetsAt * 1000).getTime()) || resetsAt < now - 86400)) return [];
    seen.add(kind);
    const limit: SavedLimit = { kind, status, observedAt };
    if (utilization !== undefined) limit.utilization = utilization;
    if (resetsAt !== undefined) limit.resetsAt = resetsAt;
    return [limit];
  });
}

/** One window per kind: a fresh report replaces the older observation of the same window. */
export function mergeLimit(current: SavedLimit[] | undefined, limit: RateLimit, now = Math.floor(Date.now() / 1000)): SavedLimit[] {
  return [{ ...limit, observedAt: now }, ...(current ?? []).filter(item => item.kind !== limit.kind)].slice(0, 6);
}

const compactTokens = new Intl.NumberFormat('ko-KR', { notation: 'compact', maximumFractionDigits: 1 });
/** A short token count for the status bar, such as 1.2만. */
export const tokenLabel = (tokens: number) => compactTokens.format(tokens);
