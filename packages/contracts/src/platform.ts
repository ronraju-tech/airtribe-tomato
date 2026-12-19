import { Uuid } from './common.js';
import { z } from './zod.js';

/** Platform support tools (LLD 4.6). */
export const StuckOrder = z
  .object({ id: Uuid, brandId: Uuid, brandName: z.string(), outletId: Uuid, number: z.string(), type: z.enum(['delivery', 'takeaway']), status: z.string(), since: z.string(), minutes: z.number().int() })
  .openapi('StuckOrder');
export const ForceStatusRequest = z
  .object({ status: z.enum(['CANCELLED', 'DELIVERED', 'COMPLETED']), reason: z.string().trim().min(5).max(300) })
  .openapi('ForceStatusRequest');
export type ForceStatusRequest = z.infer<typeof ForceStatusRequest>;
export const ImpersonateRequest = z.object({ brandId: Uuid, reason: z.string().trim().min(5).max(300) }).openapi('ImpersonateRequest');
export const ImpersonationToken = z.object({ accessToken: z.string(), expiresAt: z.string() }).openapi('ImpersonationToken');
export const DeadJob = z
  .object({ id: z.string(), handler: z.string(), attempts: z.number().int(), lastError: z.string().nullable(), deadAt: z.string() })
  .openapi('DeadJob');

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');
export const ReconciliationQuery = z.object({ date: Day });
export const Reconciliation = z
  .object({
    date: z.string(),
    lines: z.number().int(),
    matched: z.number().int(),
    settledPaise: z.number().int(),
    feePaise: z.number().int(),
    mismatches: z.array(z.object({ kind: z.string(), providerEntityId: z.string(), amountPaise: z.number().int(), reason: z.string(), brandName: z.string().nullable() })),
    unsettled: z.array(z.object({ paymentId: Uuid, brandName: z.string(), orderId: Uuid, amountPaise: z.number().int(), capturedAt: z.string() })),
  })
  .openapi('Reconciliation');
