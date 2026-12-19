import { AcceptRequest, RejectRequest, Uuid, VersionRequest, z, type StaffRole } from '@airtribe/contracts';
import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { OUTLET_ROLES } from '../outlets/outlets.public.js';
import { AccessRule, DomainError, type PipelineRequest, Zod } from '../platform/platform.public.js';
import { consoleOrder, daySummary, inbox, orderDetail, outletOrder, todayIst } from './console.js';
import type { OrderAction } from './domain/machine.js';
import { findInvoice, sendPdf } from './invoices.js';
import { transition } from './transitions.js';

/** LLD 7.4: kitchen actions are for outlet staff and platform support, not brand owners. */
const KITCHEN_ROLES: StaffRole[] = ['platform_admin', 'platform_support', 'outlet_manager', 'outlet_staff'];
const VIEW_ROLES: StaffRole[] = [...OUTLET_ROLES, 'platform_support'];
const REPORT_ROLES: StaffRole[] = ['platform_admin', 'platform_support', 'brand_owner', 'brand_manager', 'outlet_manager'];
const Id = new Zod(Uuid);
const DateQuery = new Zod(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD').optional() }));

/** Outlet console orders (LLD 4.4). The pipeline limits outlet roles to the :outletId in the path; orders must belong to it. */
@Controller('v1/outlet/:outletId')
@AccessRule({ brand: 'token', auth: 'staff', roles: VIEW_ROLES, limit: 'admin' })
export class OutletOrdersController {
  @Get('orders')
  list(@Param('outletId', Id) outletId: string) {
    return inbox(outletId);
  }

  @Get('orders/:orderId')
  detail(@Param('outletId', Id) outletId: string, @Param('orderId', Id) orderId: string) {
    return orderDetail(outletId, orderId);
  }

  /** The order's GST invoice PDF, for reprints. */
  @Get('orders/:orderId/invoice')
  @AccessRule({ brand: 'token', auth: 'staff', roles: [...REPORT_ROLES, 'outlet_staff'], limit: 'admin' })
  async invoice(@Param('outletId', Id) outletId: string, @Param('orderId', Id) orderId: string, @Res() res: Response) {
    const inv = await findInvoice(orderId);
    if (inv.outletId !== outletId) throw new DomainError('NOT_FOUND', 'No invoice for this order yet');
    await sendPdf(res, inv);
  }

  @Get('summary')
  @AccessRule({ brand: 'token', auth: 'staff', roles: REPORT_ROLES, limit: 'admin' })
  summary(@Param('outletId', Id) outletId: string, @Query(DateQuery) q: { date?: string }) {
    return daySummary(outletId, q.date ?? todayIst());
  }

  @Post('orders/:orderId/accept')
  @HttpCode(200)
  @AccessRule({ brand: 'token', auth: 'staff', roles: KITCHEN_ROLES, limit: 'admin' })
  accept(@Req() req: PipelineRequest, @Param('outletId', Id) outletId: string, @Param('orderId', Id) orderId: string, @Body(new Zod(AcceptRequest)) b: z.infer<typeof AcceptRequest>) {
    return this.act(req, outletId, orderId, 'accept', { expectedVersion: b.version, prepTimeMin: b.prepTimeMin });
  }

  @Post('orders/:orderId/reject')
  @HttpCode(200)
  @AccessRule({ brand: 'token', auth: 'staff', roles: KITCHEN_ROLES, limit: 'admin' })
  reject(@Req() req: PipelineRequest, @Param('outletId', Id) outletId: string, @Param('orderId', Id) orderId: string, @Body(new Zod(RejectRequest)) b: z.infer<typeof RejectRequest>) {
    return this.act(req, outletId, orderId, 'reject', { expectedVersion: b.version, reason: b.reason });
  }

  @Post('orders/:orderId/ready')
  @HttpCode(200)
  @AccessRule({ brand: 'token', auth: 'staff', roles: KITCHEN_ROLES, limit: 'admin' })
  ready(@Req() req: PipelineRequest, @Param('outletId', Id) outletId: string, @Param('orderId', Id) orderId: string, @Body(new Zod(VersionRequest)) b: z.infer<typeof VersionRequest>) {
    return this.act(req, outletId, orderId, 'markReady', { expectedVersion: b.version });
  }

  /** Takeaway: collected. Delivery: only own-rider outlets hand over here; 3PL pickups come from the partner. */
  @Post('orders/:orderId/handover')
  @HttpCode(200)
  @AccessRule({ brand: 'token', auth: 'staff', roles: KITCHEN_ROLES, limit: 'admin' })
  async handover(@Req() req: PipelineRequest, @Param('outletId', Id) outletId: string, @Param('orderId', Id) orderId: string, @Body(new Zod(VersionRequest)) b: z.infer<typeof VersionRequest>) {
    const o = await outletOrder(outletId, orderId);
    if (o.type === 'delivery') this.requireOwnRider(await consoleOrder(o));
    return this.act(req, outletId, orderId, o.type === 'takeaway' ? 'collected' : 'pickedUp', { expectedVersion: b.version });
  }

  @Post('orders/:orderId/delivered')
  @HttpCode(200)
  @AccessRule({ brand: 'token', auth: 'staff', roles: KITCHEN_ROLES, limit: 'admin' })
  async delivered(@Req() req: PipelineRequest, @Param('outletId', Id) outletId: string, @Param('orderId', Id) orderId: string, @Body(new Zod(VersionRequest)) b: z.infer<typeof VersionRequest>) {
    this.requireOwnRider(await consoleOrder(await outletOrder(outletId, orderId)));
    return this.act(req, outletId, orderId, 'delivered', { expectedVersion: b.version });
  }

  private requireOwnRider(o: { ownRider: boolean }) {
    if (!o.ownRider) throw new DomainError('INVALID_TRANSITION', 'The delivery partner records pickup and delivery for this outlet');
  }

  private async act(req: PipelineRequest, outletId: string, orderId: string, action: OrderAction, opts: Parameters<typeof transition>[3]) {
    await outletOrder(outletId, orderId);
    return consoleOrder(await transition(orderId, action, { type: 'staff', id: req.auth!.sub }, opts));
  }
}
