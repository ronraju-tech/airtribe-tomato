import { Paise, Uuid } from './common.js';
import { z } from './zod.js';

/** Brand coupons (LLD 3.3, 5.3). value is paise for flat, basis points for percent, ignored for free_delivery. */
const fields = {
  kind: z.enum(['flat', 'percent', 'free_delivery']),
  value: z.number().int().min(0),
  maxDiscountPaise: Paise.nullable().optional(),
  minOrderPaise: Paise,
  startsAt: z.iso.datetime({ offset: true }).nullable().optional(),
  endsAt: z.iso.datetime({ offset: true }).nullable().optional(),
  totalLimit: z.number().int().min(1).nullable().optional(),
  perCustomerLimit: z.number().int().min(1),
  firstOrderOnly: z.boolean(),
  outletIds: z.array(Uuid).max(500).nullable().optional(),
};
const percentCap = (c: { kind?: string; value?: number }) => c.kind !== 'percent' || c.value === undefined || c.value <= 10_000;
export const CouponInput = z
  .object({
    ...fields,
    code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{3,20}$/, '3 to 20 letters or digits'),
    minOrderPaise: fields.minOrderPaise.default(0),
    perCustomerLimit: fields.perCustomerLimit.default(1),
    firstOrderOnly: fields.firstOrderOnly.default(false),
  })
  .refine(percentCap, { message: 'A percent coupon is at most 10000 basis points', path: ['value'] })
  .openapi('CouponInput');
export type CouponInput = z.infer<typeof CouponInput>;
export const CouponPatch = z
  .object({ ...fields, status: z.enum(['active', 'paused']) })
  .partial()
  .refine(percentCap, { message: 'A percent coupon is at most 10000 basis points', path: ['value'] })
  .openapi('CouponPatch');
export type CouponPatch = z.infer<typeof CouponPatch>;
export const Coupon = z
  .object({
    id: Uuid, code: z.string(), ...fields,
    maxDiscountPaise: Paise.nullable(), startsAt: z.string().nullable(), endsAt: z.string().nullable(), totalLimit: z.number().int().nullable(), outletIds: z.array(Uuid).nullable(),
    usedCount: z.number().int(), status: z.enum(['active', 'paused', 'archived']),
  })
  .openapi('Coupon');
export type Coupon = z.infer<typeof Coupon>;
export const CouponStats = z
  .object({ held: z.number().int(), redeemed: z.number().int(), released: z.number().int(), discountPaise: Paise })
  .openapi('CouponStats');
export type CouponStats = z.infer<typeof CouponStats>;
