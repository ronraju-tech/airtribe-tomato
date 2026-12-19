import { LatLng } from './outlets.js';
import { Paise, Uuid } from './common.js';
import { z } from './zod.js';

/** Cart in, signed quote out (LLD 4.2, 5.5). Delivery takes a saved addressId (signed in) or a bare deliverTo point (guest). */
export const QuoteRequest = z
  .object({
    outletId: Uuid,
    type: z.enum(['delivery', 'takeaway']),
    addressId: Uuid.optional(),
    deliverTo: LatLng.optional(),
    items: z.array(z.object({ itemId: Uuid, qty: z.number().int().min(1).max(50), modifierIds: z.array(Uuid).max(20).default([]) })).min(1).max(50),
    couponCode: z.string().trim().min(1).max(40).optional(),
  })
  .refine((q) => q.type === 'takeaway' || !!q.deliverTo !== !!q.addressId, { message: 'Delivery needs exactly one of addressId or deliverTo', path: ['addressId'] })
  .openapi('QuoteRequest');

export const Quote = z
  .object({
    quoteId: Uuid,
    expiresAt: z.string(),
    lines: z.array(z.object({ itemId: Uuid, name: z.string(), qty: z.number().int(), modifierIds: z.array(Uuid), unitPricePaise: Paise, lineTotalPaise: Paise })),
    subtotalPaise: Paise,
    discountPaise: Paise,
    packagingPaise: Paise,
    deliveryFeePaise: Paise,
    taxPaise: Paise,
    totalPaise: Paise,
    couponCode: z.string().nullable(),
    etaMin: z.number().int().nullable(),
    signature: z.string(),
  })
  .openapi('Quote');
export type Quote = z.infer<typeof Quote>;
