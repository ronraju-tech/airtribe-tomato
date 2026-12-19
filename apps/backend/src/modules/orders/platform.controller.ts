import { ForceStatusRequest, Uuid } from '@airtribe/contracts';
import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { AccessRule, audit, DomainError, PLATFORM_ROLES, platformDb, type PipelineRequest, withBrand, Zod } from '../platform/platform.public.js';
import { forceStatus } from './transitions.js';

/** Minutes after which an open order in each status counts as stuck. */
const STUCK_AFTER_MIN = { PENDING_PAYMENT: 30, PLACED: 5, ACCEPTED: 60, RIDER_ASSIGNED: 60, READY: 45, PICKED_UP: 90 };
const cases = sql.join(Object.entries(STUCK_AFTER_MIN).map(([s, m]) => sql`when ${s} then ${m}::int`), sql` `);

/** Open orders past their expected time in their status, across brands; also the orders_stuck metric. */
export async function stuckOrders(limit = 200) {
  const { rows } = await platformDb().execute<{ id: string; brand_id: string; brand_name: string; outlet_id: string; number: string; type: 'delivery' | 'takeaway'; status: string; since: Date }>(sql`
    select o.id, o.brand_id, b.name as brand_name, o.outlet_id, o.number, o.type, o.status, coalesce(e.since, o.created_at) as since
    from orders.orders o join tenant.brands b on b.id = o.brand_id
    cross join lateral (select max(at) as since from orders.order_events where order_id = o.id) e -- the last status change
    where o.status not in ('DELIVERED','COMPLETED','CANCELLED','REJECTED')
      and coalesce(e.since, o.created_at) < now() - make_interval(mins => case o.status ${cases} end)
    order by 8 limit ${limit}`);
  const now = Date.now();
  return rows.map((r) => {
    const since = new Date(r.since);
    return { id: r.id, brandId: r.brand_id, brandName: r.brand_name, outletId: r.outlet_id, number: r.number, type: r.type, status: r.status, since: since.toISOString(), minutes: Math.floor((now - since.getTime()) / 60_000) };
  });
}

/** Platform support order tools (LLD 4.6), across brands through app_platform. */
@Controller('v1/platform')
@AccessRule({ brand: 'none', auth: 'staff', roles: PLATFORM_ROLES })
export class PlatformOrdersController {
  @Get('stuck-orders')
  async stuck() {
    return { items: await stuckOrders() };
  }

  @Post('orders/:orderId/force-status')
  @HttpCode(200)
  async force(@Req() req: PipelineRequest, @Param('orderId', new Zod(Uuid)) id: string, @Body(new Zod(ForceStatusRequest)) b: ForceStatusRequest) {
    const { rows } = await platformDb().execute<{ brand_id: string }>(sql`select brand_id from orders.orders where id = ${id}`);
    if (!rows[0]) throw new DomainError('NOT_FOUND', 'Order not found');
    const brandId = rows[0].brand_id;
    const r = await withBrand(brandId, () => forceStatus(id, b.status, { type: 'staff', id: req.auth!.sub }, b.reason));
    await audit({ brandId, actorId: req.auth!.sub, actorRole: req.auth!.roles[0]!, action: 'order.force_status', targetType: 'order', targetId: id, before: { status: r.before }, after: { status: r.after, reason: b.reason } });
    return { status: r.after };
  }
}
