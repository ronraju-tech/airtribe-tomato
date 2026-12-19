import { Paise, Phone, Uuid } from './common.js';
import { z } from './zod.js';

export const LatLng = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).openapi('LatLng');

export const OutletInput = z
  .object({
    name: z.string().min(1).max(120),
    address: z.string().min(1).max(500),
    location: LatLng,
    phone: Phone.optional(),
    gstin: z.string().regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, 'Invalid GSTIN'),
    fssaiNo: z.string().regex(/^\d{14}$/, 'FSSAI licence is 14 digits'),
    prepTimeDefaultMin: z.number().int().min(1).max(180).default(20),
    deliveryMode: z.enum(['3pl', 'own']).default('3pl'),
    primaryPartner: z.string().nullable().optional(),
    fallbackPartner: z.string().nullable().optional(),
    riderAssignTimeoutS: z.number().int().min(30).max(3600).default(300),
    codEnabled: z.boolean().default(true),
  })
  .openapi('OutletInput');
export const OutletPatch = OutletInput.partial().openapi('OutletPatch');

export const Outlet = OutletInput.extend({
  id: Uuid,
  status: z.enum(['open', 'paused', 'closed']),
  pausedUntil: z.string().nullable(),
}).openapi('Outlet');
export type Outlet = z.infer<typeof Outlet>;

const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'HH:MM');
export const OutletHours = z
  .object({ hours: z.array(z.object({ weekday: z.number().int().min(0).max(6), opens: Time, closes: Time })).max(28) })
  .openapi('OutletHours');

export const FeeRule = z
  .object({ basePaise: Paise, perKmPaise: Paise.default(0), includedKm: z.number().min(0).default(0), freeAbovePaise: Paise.nullable().default(null) })
  .openapi('FeeRule');
export type FeeRule = z.infer<typeof FeeRule>;

/** GeoJSON polygon, outer ring only, [lng, lat] pairs, first point repeated last. */
export const Polygon = z
  .object({ type: z.literal('Polygon'), coordinates: z.array(z.array(z.tuple([z.number(), z.number()])).min(4)).length(1) })
  .refine((p) => { const r = p.coordinates[0]!; const [a, b] = [r[0]!, r[r.length - 1]!]; return a[0] === b[0] && a[1] === b[1]; }, 'Ring must be closed')
  .openapi('Polygon');

export const ZoneInput = z
  .object({ name: z.string().max(80).nullable().optional(), area: Polygon, feeRule: FeeRule, minOrderPaise: Paise.default(0), priority: z.number().int().default(0) })
  .openapi('ZoneInput');
export const Zone = ZoneInput.extend({ id: Uuid, outletId: Uuid }).openapi('Zone');

export const OutletStatusInput = z
  .object({ status: z.enum(['open', 'paused', 'closed']), pausedUntil: z.iso.datetime().nullable().optional() })
  .openapi('OutletStatusInput');

export const ServiceabilityRequest = LatLng.openapi('ServiceabilityRequest');
export const Serviceability = z
  .object({ outletId: Uuid, deliveryFeePaise: Paise, minOrderPaise: Paise, freeAbovePaise: Paise.nullable(), distanceKm: z.number(), etaMin: z.number().int() })
  .openapi('Serviceability');
