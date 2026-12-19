import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { v7 as uuidv7 } from 'uuid';
import { config } from '../../config.js';
import { sendOtp } from '../notifications/notifications.public.js';
import { DomainError, rateLimit, redis } from '../platform/platform.public.js';

const TTL_S = 300;
const MAX_TRIES = 5;
export const RESEND_IN_S = 30;

type Pending<T> = { hash: string; tries: number; data: T };
const key = (id: string) => `otp:${id}`;
const hash = (requestId: string, otp: string) => createHmac('sha256', config().OTP_SECRET).update(`${requestId}:${otp}`).digest('hex');

/**
 * Sends a 6-digit OTP (LLD 4.2): stored as an HMAC for 5 minutes, at most 5 tries.
 * Limits: 3 per phone per 10 minutes, 10 per IP per hour. fixedOtp replaces the random code (demo accounts only).
 */
export async function requestOtp<T>(phone: string, ip: string, data: T, fixedOtp?: string): Promise<string> {
  await rateLimit(`otp:phone:${phone}`, 3, 600);
  await rateLimit(`otp:ip:${ip}`, 10, 3600);
  const requestId = uuidv7();
  const otp = fixedOtp ?? String(randomInt(0, 1_000_000)).padStart(6, '0');
  await redis().set(key(requestId), JSON.stringify({ hash: hash(requestId, otp), tries: 0, data } satisfies Pending<T>), 'EX', TTL_S);
  await sendOtp(phone, otp);
  return requestId;
}

/** Checks the OTP and consumes it. Returns the data stored with the request. */
export async function verifyOtp<T>(requestId: string, otp: string): Promise<T> {
  const raw = await redis().get(key(requestId));
  if (!raw) throw new DomainError('OTP_INVALID', 'OTP expired or not found');
  const p = JSON.parse(raw) as Pending<T>;
  const ok = timingSafeEqual(Buffer.from(p.hash, 'hex'), Buffer.from(hash(requestId, otp), 'hex'));
  if (ok) {
    // Single use: only the caller that deletes the key wins.
    if ((await redis().del(key(requestId))) !== 1) throw new DomainError('OTP_INVALID', 'OTP already used');
    return p.data;
  }
  const tries = await redis().eval(
    `local v = redis.call('get', KEYS[1]); if not v then return -1 end
     local p = cjson.decode(v); p.tries = p.tries + 1
     if p.tries >= tonumber(ARGV[1]) then redis.call('del', KEYS[1]) else redis.call('set', KEYS[1], cjson.encode(p), 'KEEPTTL') end
     return p.tries`, 1, key(requestId), MAX_TRIES) as number;
  throw new DomainError('OTP_INVALID', 'Wrong OTP', { triesLeft: Math.max(0, MAX_TRIES - tries) });
}
