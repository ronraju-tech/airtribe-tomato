import { pino } from 'pino';
import { config } from '../../config.js';
import { ctx } from './context.js';

/** Keys stripped from every log line (LLD 8.6). */
export const REDACT = [
  'phone', '*.phone', 'otp', '*.otp', 'password', '*.password', 'address', '*.address',
  'token', '*.token', 'accessToken', '*.accessToken', 'refreshToken', '*.refreshToken',
  'req.headers.authorization', 'req.headers.cookie',
];

export const logger = pino({
  level: config().LOG_LEVEL,
  redact: { paths: REDACT, censor: '[redacted]' },
  mixin: () => {
    const c = ctx();
    return c ? { traceId: c.traceId, brandId: c.brandId } : {};
  },
});
