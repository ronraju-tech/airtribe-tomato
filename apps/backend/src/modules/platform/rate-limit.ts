import { DomainError } from './errors.js';
import { redis } from './redis.js';

/**
 * Fixed-window counter in Redis.
 * shortcut: fixed window allows a burst of 2x at a window edge; switch to a token bucket script if abuse shows up.
 */
export async function rateLimit(key: string, limit: number, windowS: number) {
  const k = `rl:${key}`;
  const [[, count]] = (await redis().multi().incr(k).expire(k, windowS, 'NX').exec()) as [[unknown, number]];
  if (count > limit) throw new DomainError('RATE_LIMITED', 'Too many requests', { retryAfterS: await redis().ttl(k) });
}
