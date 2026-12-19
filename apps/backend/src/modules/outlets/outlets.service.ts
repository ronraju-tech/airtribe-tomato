import type { Outlet } from '@airtribe/contracts';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { db, DomainError } from '../platform/platform.public.js';
import { deliveryFee, effectiveStatus, etaMin, type Hours } from './domain/rules.js';
import { outletDistanceKm } from './maps.js';
import { outletCols, outletHours, outlets } from './schema.js';

type Row = Awaited<ReturnType<typeof outletRows>>[number];
const outletRows = (where = sql`true`) =>
  db().select(outletCols).from(outlets).where(and(isNull(outlets.archivedAt), where)).orderBy(asc(outlets.name));

export const toOutlet = ({ lat, lng, pausedUntil, ...r }: Row): Outlet => ({ ...r, location: { lat, lng }, pausedUntil: pausedUntil?.toISOString() ?? null, phone: r.phone ?? undefined });

export const listOutlets = async () => (await outletRows()).map(toOutlet);

/** An outlet of the current brand (RLS), or NOT_FOUND. */
export async function getOutlet(id: string) {
  const [r] = await outletRows(eq(outlets.id, id));
  if (!r) throw new DomainError('NOT_FOUND', 'Outlet not found');
  return r;
}

export async function getHours(outletId: string): Promise<Hours[]> {
  const rows = await db().select().from(outletHours).where(eq(outletHours.outletId, outletId));
  return rows.map((h) => ({ weekday: h.weekday, opens: h.opens.slice(0, 5), closes: h.closes.slice(0, 5) }));
}

/** What customers see right now: manual status, pause expiry and opening hours together. */
export async function outletStatusNow(outletId: string, at = new Date()) {
  const o = await getOutlet(outletId);
  return effectiveStatus(o, await getHours(outletId), at);
}

/**
 * Picks the outlet that delivers to a point (LLD 5.3): zones covering it, highest priority first, then nearest;
 * the first open one wins. Zones but no open outlet is OUTLET_CLOSED; no zone is NOT_SERVICEABLE.
 */
export async function findServingOutlet(to: { lat: number; lng: number }, subtotalPaise = 0, at = new Date(), onlyOutletId?: string) {
  const { rows } = await db().execute<{ zone_id: string; outlet_id: string; fee_rule: any; min_order_paise: string }>(sql`
    select z.id as zone_id, z.outlet_id, z.fee_rule, z.min_order_paise
    from outlets.delivery_zones z join outlets.outlets o on o.id = z.outlet_id and o.archived_at is null
    where st_covers(z.area, st_setsrid(st_makepoint(${to.lng}, ${to.lat}), 4326)::geography)
      and (${onlyOutletId ?? null}::uuid is null or z.outlet_id = ${onlyOutletId ?? null}::uuid)
    order by z.priority desc, st_distance(o.location, st_setsrid(st_makepoint(${to.lng}, ${to.lat}), 4326)::geography)`);
  if (!rows.length) throw new DomainError('NOT_SERVICEABLE', 'We do not deliver to this location yet');
  for (const z of rows) {
    const o = await getOutlet(z.outlet_id);
    if (effectiveStatus(o, await getHours(o.id), at) !== 'open') continue;
    const km = await outletDistanceKm(o.id, o, to);
    const rule = { basePaise: 0, perKmPaise: 0, includedKm: 0, freeAbovePaise: null, ...z.fee_rule };
    return {
      outletId: o.id,
      deliveryFeePaise: deliveryFee(rule, km, subtotalPaise),
      minOrderPaise: Number(z.min_order_paise),
      freeAbovePaise: rule.freeAbovePaise,
      distanceKm: km,
      etaMin: etaMin(o.prepTimeDefaultMin, km),
    };
  }
  throw new DomainError('OUTLET_CLOSED', 'The outlet for this location is closed right now');
}

/** Ids of the brand's live outlets, for brand-wide menu invalidation. */
export const brandOutletIds = async () => (await db().select({ id: outlets.id }).from(outlets).where(isNull(outlets.archivedAt))).map((r) => r.id);
