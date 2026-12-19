import { ProviderError } from './errors.js';
import { logger } from './logger.js';
import { redis } from './redis.js';

/*
 * The one HTTP wrapper every vendor adapter uses (LLD 6): timeout, retries with jittered backoff on network
 * errors and 5xx (never 4xx), a per-vendor circuit breaker, and a log line without headers or bodies.
 * shortcut: breaker state lives in process memory, which is right for the single worker that makes partner calls;
 * move it to Redis if several processes book riders.
 */

const FAILS_TO_OPEN = 5;
const FAIL_WINDOW_MS = 30_000;
const OPEN_FOR_MS = 60_000;

/** Redis hash vendor -> open-until (ms), so the metrics endpoint sees breakers opened in the worker. */
export const CIRCUITS_KEY = 'circuits';

/** Vendors whose breaker is open in any process right now. */
export async function openCircuits(now = Date.now()) {
  const all = await redis().hgetall(CIRCUITS_KEY);
  return Object.entries(all).filter(([, until]) => Number(until) > now).map(([vendor]) => vendor);
}

type Breaker = { fails: number[]; openedAt: number | null };
const breakers = new Map<string, Breaker>();
const breaker = (vendor: string) => breakers.get(vendor) ?? (breakers.set(vendor, { fails: [], openedAt: null }), breakers.get(vendor)!);

/** Open means "don't call". After 60 s it half-opens: the next call is let through and decides. */
export function circuitOpen(vendor: string, now = Date.now()) {
  const b = breaker(vendor);
  return b.openedAt !== null && now - b.openedAt < OPEN_FOR_MS;
}

function record(vendor: string, ok: boolean, now = Date.now()) {
  const b = breaker(vendor);
  if (ok) {
    if (b.openedAt !== null) void redis().hdel(CIRCUITS_KEY, vendor).catch(() => undefined);
    b.fails = []; b.openedAt = null; return;
  }
  b.fails = [...b.fails.filter((t) => now - t < FAIL_WINDOW_MS), now];
  if (b.fails.length >= FAILS_TO_OPEN || b.openedAt !== null) {
    if (b.openedAt === null) logger.warn({ vendor }, 'vendor circuit opened');
    b.openedAt = now;
    void redis().hset(CIRCUITS_KEY, vendor, String(now + OPEN_FOR_MS)).catch(() => undefined);
  }
}

/** Tests reset breakers between cases. */
export const resetCircuits = () => { breakers.clear(); void redis().del(CIRCUITS_KEY).catch(() => undefined); };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function vendorFetch(
  vendor: string,
  url: string,
  init: RequestInit = {},
  { timeoutMs = 8000, retries = 2 }: { timeoutMs?: number; retries?: number } = {},
): Promise<Response> {
  const label = `${init.method ?? 'GET'} ${new URL(url).pathname}`;
  for (let attempt = 0; ; attempt++) {
    if (circuitOpen(vendor)) throw new ProviderError(vendor, true, `circuit open, skipped ${label}`);
    const started = Date.now();
    let res: Response | undefined;
    let err: unknown;
    try {
      res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      err = e;
    }
    const retryable = !res || res.status >= 500;
    logger.info({ vendor, call: label, status: res?.status ?? 'network_error', ms: Date.now() - started, attempt }, 'vendor call');
    if (!retryable) { record(vendor, true); return res!; } // a 4xx is the vendor answering, not failing
    record(vendor, false);
    if (attempt >= retries) {
      throw new ProviderError(vendor, true, res ? `${label} returned ${res.status}` : `${label} failed`, err);
    }
    await sleep(200 * 2 ** attempt * (0.5 + Math.random()));
  }
}
