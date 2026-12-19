import { LatLng } from './outlets.js';
import { Paise, Uuid } from './common.js';
import { z } from './zod.js';

/** Cart in, signed quote out (LLD 4.2, 5.5). Address book comes later; for now delivery takes the drop location. */
export const QuoteRequest = z
  .object({
    outletId: Uuid,
    type: z.enum(['delivery', 'takeaway']),
    deliverTo: LatLng.optional(),
    items: z.array(z.object({ itemId: Uuid, qty: z.number().int().min(1).max(50), modifierIds: z.array(Uuid).max(20).default([]) })).min(1).max(50),
    couponCode: z.string().trim().min(1).max(40).optional(),
  })
  .refine((q) => q.type === 'takeaway' || !!q.deliverTo, { message: 'deliverTo is required for delivery', path: ['deliverTo'] })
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
