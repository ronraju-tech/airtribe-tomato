import { Phone } from './common.js';
import { z } from './zod.js';

/** The fake 3PL's jobs, driven from the platform admin (LLD 8). */
export const FAKE_ACTIONS = ['assign', 'arrive', 'pickup', 'deliver', 'fail'] as const;
export const FakeDeliveryJob = z
  .object({
    partnerJobId: z.string(), clientRef: z.string(),
    status: z.enum(['requested', 'assigned', 'arrived_pickup', 'picked_up', 'delivered', 'cancelled', 'failed']),
    pickup: z.object({ name: z.string(), lat: z.number(), lng: z.number() }),
    drop: z.object({ address: z.string(), lat: z.number(), lng: z.number() }),
    codAmountPaise: z.number().int(), reason: z.string().nullable(), createdAt: z.string(), updatedAt: z.string(),
  })
  .openapi('FakeDeliveryJob');
export type FakeDeliveryJob = z.infer<typeof FakeDeliveryJob>;
export const DriveFakeJob = z.object({ reason: z.string().max(200).optional() }).openapi('DriveFakeJob');
export type DriveFakeJob = z.infer<typeof DriveFakeJob>;

/** The rider on an order, for the console and the customer's tracking view (LLD 5.4). partner 'own' is the brand's own rider. */
export const OrderDelivery = z
  .object({
    partner: z.string(), status: z.string(), riderName: z.string().nullable(), riderPhoneMasked: z.string().nullable(),
    trackingUrl: z.string().nullable(), etaDropAt: z.string().nullable(),
    location: z.object({ lat: z.number(), lng: z.number(), at: z.string() }).nullable(),
  })
  .openapi('OrderDelivery');
export type OrderDelivery = z.infer<typeof OrderDelivery>;
export const OwnRiderRequest = z.object({ riderName: z.string().trim().min(1).max(80), riderPhone: Phone }).openapi('OwnRiderRequest');
export type OwnRiderRequest = z.infer<typeof OwnRiderRequest>;
