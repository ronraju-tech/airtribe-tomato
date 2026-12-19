import { CouponInput, CouponPatch, Uuid, type Coupon } from '@airtribe/contracts';
import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Req } from '@nestjs/common';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { brandOutletIds } from '../outlets/outlets.public.js';
import { AccessRule, BRAND_ROLES, db, DomainError, type PipelineRequest, Zod } from '../platform/platform.public.js';
import { coupons, redemptions } from './schema.js';

const Id = new Zod(Uuid);
type Row = typeof coupons.$inferSelect;
const toCoupon = (c: Row): Coupon => ({
  id: c.id, code: c.code, kind: c.kind, value: c.value, maxDiscountPaise: c.maxDiscountPaise, minOrderPaise: c.minOrderPaise,
  startsAt: c.startsAt?.toISOString() ?? null, endsAt: c.endsAt?.toISOString() ?? null, totalLimit: c.totalLimit, perCustomerLimit: c.perCustomerLimit,
  firstOrderOnly: c.firstOrderOnly, outletIds: c.outletIds, usedCount: c.usedCount, status: c.status as Coupon['status'],
});
// undefined leaves the column alone on update.
const toDate = (v: string | null | undefined) => (v === undefined ? undefined : v ? new Date(v) : null);
const dates = (b: { startsAt?: string | null; endsAt?: string | null }) => ({ startsAt: toDate(b.startsAt), endsAt: toDate(b.endsAt) });

async function checkOutlets(ids: string[] | null | undefined) {
  if (!ids?.length) return;
  const own = new Set(await brandOutletIds());
  if (ids.some((id) => !own.has(id))) throw new DomainError('VALIDATION_FAILED', 'Unknown outlet in outletIds');
}

/** Coupon admin for brand owners and managers (LLD 4.5, 7.4). */
@Controller('v1/admin/coupons')
@AccessRule({ brand: 'token', auth: 'staff', roles: BRAND_ROLES, limit: 'admin' })
export class AdminCouponsController {
  @Get()
  async list() {
    const rows = await db().select().from(coupons).where(ne(coupons.status, 'archived')).orderBy(asc(coupons.code));
    return { items: rows.map(toCoupon), nextCursor: null };
  }

  @Post()
  @HttpCode(201)
  async create(@Req() req: PipelineRequest, @Body(new Zod(CouponInput)) b: CouponInput) {
    await checkOutlets(b.outletIds);
    const [c] = await db().insert(coupons).values({ ...b, ...dates(b), id: uuidv7(), brandId: req.brandId! }).onConflictDoNothing().returning();
    if (!c) throw new DomainError('VALIDATION_FAILED', 'This code is already in use', { field: 'code' });
    return toCoupon(c);
  }

  @Patch(':couponId')
  async patch(@Param('couponId', Id) id: string, @Body(new Zod(CouponPatch)) b: CouponPatch) {
    await checkOutlets(b.outletIds);
    const [c] = await db().update(coupons).set({ ...b, ...dates(b) }).where(and(eq(coupons.id, id), ne(coupons.status, 'archived'))).returning();
    if (!c) throw new DomainError('NOT_FOUND', 'Coupon not found');
    return toCoupon(c);
  }

  /** Archived, not deleted: past orders and redemptions still point at it. */
  @Delete(':couponId')
  @HttpCode(204)
  async archive(@Param('couponId', Id) id: string) {
    const [c] = await db().update(coupons).set({ status: 'archived' }).where(and(eq(coupons.id, id), ne(coupons.status, 'archived'))).returning();
    if (!c) throw new DomainError('NOT_FOUND', 'Coupon not found');
  }

  @Get(':couponId/stats')
  async stats(@Param('couponId', Id) id: string) {
    const [c] = await db().select({ id: coupons.id }).from(coupons).where(eq(coupons.id, id));
    if (!c) throw new DomainError('NOT_FOUND', 'Coupon not found');
    const [s] = await db().select({
      held: sql<number>`count(*) filter (where ${redemptions.status} = 'held')::int`,
      redeemed: sql<number>`count(*) filter (where ${redemptions.status} = 'redeemed')::int`,
      released: sql<number>`count(*) filter (where ${redemptions.status} = 'released')::int`,
      discountPaise: sql<number>`coalesce(sum(${redemptions.discountPaise}) filter (where ${redemptions.status} = 'redeemed'), 0)::bigint`,
    }).from(redemptions).where(eq(redemptions.couponId, id));
    return { ...s!, discountPaise: Number(s!.discountPaise) };
  }
}
