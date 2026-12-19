import { z } from 'zod';

const Env = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3000),
  /** Connects as app_user: every request query is subject to RLS. */
  DATABASE_URL: z.string(),
  /** Connects as app_platform (bypassrls): platform routes, identity and the worker. */
  DATABASE_URL_PLATFORM: z.string(),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  /** PKCS8 PEM. Generated per process outside production when missing. */
  JWT_PRIVATE_KEY: z.string().optional(),
  JWT_KID: z.string().default('dev'),
  /** JSON object {kid: spki pem} of keys still accepted while rotating. */
  JWT_PUBLIC_KEYS: z.string().optional(),
  OTP_SECRET: z.string().min(16).default('dev-otp-secret-change-me'),
  /** Staging only: a fixed 6-digit staff OTP, accepted only for the seeded demo accounts (DEMO_STAFF_DOMAIN). */
  DEMO_STAFF_OTP: z.string().regex(/^\d{6}$/).optional(),
  /** Signs quotes. Falls back to OTP_SECRET so staging needs no new variable; set its own value before go-live. */
  QUOTE_SECRET: z.string().min(16).optional(),
  /** Razorpay API keys and webhook secret. Without them online payments use the fake provider, which nobody outside can pay. */
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  /** Shared secret the SMS provider sends in X-Webhook-Secret with delivery receipts. Receipts are refused in production without it. */
  SMS_WEBHOOK_SECRET: z.string().min(16).optional(),
  GOOGLE_MAPS_API_KEY: z.string().optional(),
  /** Vercel Blob store token, added by the Blob integration. Item photo uploads are refused without it. */
  BLOB_READ_WRITE_TOKEN: z.string().optional(),
  /** Store requests a minute per client IP. Raise it only on the environment a load test runs against. */
  STORE_RATE_LIMIT: z.coerce.number().int().positive().default(120),
  /** Bearer token Grafana Cloud sends to scrape /v1/metrics. Without it the endpoint answers 404. */
  METRICS_TOKEN: z.string().min(16).optional(),
  SENTRY_DSN: z.string().optional(),
  LOG_LEVEL: z.string().default('info'),
});

export type Config = z.infer<typeof Env>;

let cached: Config | undefined;
export function config(): Config {
  if (!cached) {
    cached = Env.parse(process.env);
    if (cached.NODE_ENV === 'production' && (!cached.JWT_PRIVATE_KEY || cached.OTP_SECRET.startsWith('dev-'))) {
      throw new Error('JWT_PRIVATE_KEY and OTP_SECRET must be set in production');
    }
  }
  return cached;
}
