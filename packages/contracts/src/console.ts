import { Paise, Uuid } from './common.js';
import { OrderDelivery } from './delivery.js';
import { z } from './zod.js';

/** Outlet console (LLD 4.4). */
export const ConsoleOrder = z
  .object({
    id: Uuid, number: z.string(), type: z.enum(['delivery', 'takeaway']), status: z.string(), paymentMethod: z.enum(['online', 'cod']),
    totalPaise: Paise, createdAt: z.string(), acceptedAt: z.string().nullable(), readyAt: z.string().nullable(), prepTimeMin: z.number().int().nullable(),
    customerNote: z.string().nullable(), version: z.number().int(),
    /** The latest rider job, and whether the kitchen records pickup and delivery itself (own-rider outlet or own rider assigned). */
    delivery: OrderDelivery.nullable(), ownRider: z.boolean(),
    items: z.array(z.object({ name: z.string(), qty: z.number().int(), modifiers: z.array(z.string()) })),
  })
  .openapi('ConsoleOrder');
export const ConsoleOrderDetail = ConsoleOrder.extend({
  customer: z.object({ firstName: z.string().nullable(), phoneMasked: z.string() }),
  address: z.object({ line1: z.string(), line2: z.string().nullable().optional(), landmark: z.string().nullable().optional(), pincode: z.string().nullable().optional() }).nullable(),
  timeline: z.array(z.object({ status: z.string(), at: z.string(), actorType: z.string(), reason: z.string().nullable() })),
}).openapi('ConsoleOrderDetail');

const Version = z.number().int().min(0);
export const AcceptRequest = z.object({ prepTimeMin: z.number().int().min(1).max(180), version: Version }).openapi('AcceptRequest');
export const REJECT_REASONS = ['ITEM_UNAVAILABLE', 'KITCHEN_BUSY', 'CLOSING_SOON', 'CANNOT_DELIVER', 'OTHER'] as const;
export const RejectRequest = z.object({ reason: z.enum(REJECT_REASONS), version: Version }).openapi('RejectRequest');
export const VersionRequest = z.object({ version: Version.optional() }).openapi('VersionRequest');

export const OutletSummary = z
  .object({ date: z.string(), orders: z.number().int(), open: z.number().int(), completed: z.number().int(), rejected: z.number().int(), cancelled: z.number().int(), salesPaise: Paise })
  .openapi('OutletSummary');
export type ConsoleOrder = z.infer<typeof ConsoleOrder>;
export type ConsoleOrderDetail = z.infer<typeof ConsoleOrderDetail>;
