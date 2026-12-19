import { z } from './zod.js';

/** Every error code the API returns, with its HTTP status (LLD 4.1). */
export const ERROR_STATUS = {
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  TOKEN_EXPIRED: 401,
  OTP_INVALID: 401,
  FORBIDDEN: 403,
  OUTLET_SCOPE: 403,
  NOT_FOUND: 404,
  INVALID_TRANSITION: 409,
  IDEMPOTENCY_MISMATCH: 409,
  QUOTE_EXPIRED: 409,
  QUOTE_CHANGED: 409,
  VERSION_CONFLICT: 409,
  NOT_SERVICEABLE: 422,
  OUTLET_CLOSED: 422,
  ITEM_OUT_OF_STOCK: 422,
  COUPON_INVALID: 422,
  BELOW_MIN_ORDER: 422,
  REFUND_EXCEEDS_CAPTURED: 422,
  RATE_LIMITED: 429,
  PROVIDER_UNAVAILABLE: 503,
  INTERNAL: 500,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

export const ErrorBody = z
  .object({
    error: z.object({
      code: z.enum(Object.keys(ERROR_STATUS) as [ErrorCode, ...ErrorCode[]]),
      message: z.string(),
      details: z.record(z.string(), z.unknown()).optional(),
      traceId: z.string().optional(),
    }),
  })
  .openapi('Error');
export type ErrorBody = z.infer<typeof ErrorBody>;
