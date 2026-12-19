import { PaymentVerifyRequest, PlaceOrderRequest, RatingRequest, Uuid, z, type OrderSummary, type ReorderCart, type StoreOrder } from '@airtribe/contracts';
import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { and, asc, desc, eq, inArray, lt, ne } from 'drizzle-orm';
import { getItemsForPricing } from '../catalogue/catalogue.public.js';
import { confirmCheckout } from '../payments/payments.public.js';
import { AccessRule, db, DomainError, Idempotent, type PipelineRequest, Zod } from '../platform/platform.public.js';
import { deliveryFor } from './delivery.js';
import { placeOrder } from './place.js';
import { findInvoice, sendPdf } from './invoices.js';
import { orderEvents, orderItems, orders, ratings } from './schema.js';

/** The customer's own order, or NOT_FOUND. */
async function ownOrder(orderId: string, customerId: string) {
  const [o] = await db().select().from(orders).where(and(eq(orders.id, orderId), eq(orders.customerId, customerId)));
  if (!o) throw new DomainError('NOT_FOUND', 'Order not found');
  return o;
}

@Controller('v1/store/orders')
@AccessRule({ brand: 'host', auth: 'customer', limit: 'store' })
export class StoreOrdersController {
  @Post()
  @HttpCode(201)
  @Idempotent()
  place(@Req() req: PipelineRequest, @Body(new Zod(PlaceOrderRequest)) body: z.infer<typeof PlaceOrderRequest>) {
    return placeOrder(body, req.auth!.sub, req.header('idempotency-key')!);
  }

  @Get(':orderId')
  async get(@Req() req: PipelineRequest, @Param('orderId', new Zod(Uuid)) id: string): Promise<StoreOrder> {
    const o = await ownOrder(id, req.auth!.sub);
    const [lines, events, deliveries] = await Promise.all([
      db().select().from(orderItems).where(eq(orderItems.orderId, o.id)),
      db().select().from(orderEvents).where(eq(orderEvents.orderId, o.id)).orderBy(asc(orderEvents.id)),
      deliveryFor([o.id]),
    ]);
    const a = o.addressSnapshot as StoreOrder['address'];
    return {
      id: o.id, number: o.number, outletId: o.outletId, type: o.type, status: o.status, paymentMethod: o.paymentMethod,
      createdAt: o.createdAt.toISOString(), acceptedAt: o.acceptedAt?.toISOString() ?? null, prepTimeMin: o.prepTimeMin, customerNote: o.customerNote,
      subtotalPaise: o.subtotalPaise, discountPaise: o.discountPaise, packagingPaise: o.packagingPaise, deliveryFeePaise: o.deliveryFeePaise, taxPaise: o.taxPaise, totalPaise: o.totalPaise,
      address: a && { label: a.label ?? null, line1: a.line1, line2: a.line2 ?? null, landmark: a.landmark ?? null, pincode: a.pincode ?? null },
      lines: lines.map((l) => ({ itemId: l.itemId, name: l.name, qty: l.qty, unitPricePaise: l.unitPricePaise, lineTotalPaise: l.lineTotalPaise, modifiers: l.modifiers })),
      timeline: events.map((e) => ({ status: e.toStatus, at: e.at.toISOString() })),
      delivery: deliveries.get(o.id) ?? null,
    };
  }

  /** The GST invoice PDF, once the order is delivered or completed. */
  @Get(':orderId/invoice')
  async invoice(@Req() req: PipelineRequest, @Param('orderId', new Zod(Uuid)) id: string, @Res() res: Response) {
    await ownOrder(id, req.auth!.sub);
    await sendPdf(res, await findInvoice(id));
  }

  /** A cart to quote again. Items or modifiers the outlet no longer sells are dropped and named. */
  @Post(':orderId/reorder')
  @HttpCode(200)
  async reorder(@Req() req: PipelineRequest, @Param('orderId', new Zod(Uuid)) id: string): Promise<ReorderCart> {
    const o = await ownOrder(id, req.auth!.sub);
    const lines = await db().select().from(orderItems).where(eq(orderItems.orderId, o.id));
    const menu = await getItemsForPricing(o.outletId, lines.map((l) => l.itemId));
    const cart: ReorderCart = { outletId: o.outletId, type: o.type, items: [], dropped: [] };
    for (const l of lines) {
      const it = menu.get(l.itemId);
      const modifierIds = l.modifiers.map((m) => m.id);
      const ok = it?.available && it.inStock && modifierIds.every((m) => it.modifiers.some((x: { id: string; inStock: boolean }) => x.id === m && x.inStock));
      if (ok) cart.items.push({ itemId: l.itemId, qty: l.qty, modifierIds }); else cart.dropped.push(l.name);
    }
    return cart;
  }

  @Post(':orderId/rating')
  @HttpCode(204)
  async rate(@Req() req: PipelineRequest, @Param('orderId', new Zod(Uuid)) id: string, @Body(new Zod(RatingRequest)) b: RatingRequest) {
    const o = await ownOrder(id, req.auth!.sub);
    if (o.status !== 'DELIVERED' && o.status !== 'COMPLETED') throw new DomainError('INVALID_TRANSITION', 'Only a delivered or collected order can be rated');
    const [r] = await db().insert(ratings).values({ orderId: o.id, brandId: o.brandId, customerId: o.customerId, stars: b.stars, comment: b.comment ?? null }).onConflictDoNothing().returning();
    if (!r) throw new DomainError('INVALID_TRANSITION', 'This order is already rated');
  }

  // No Idempotency-Key: verifying the same payment twice is already a no-op.
  @Post(':orderId/payment/verify')
  @HttpCode(200)
  async verify(@Req() req: PipelineRequest, @Param('orderId', new Zod(Uuid)) id: string, @Body(new Zod(PaymentVerifyRequest)) body: z.infer<typeof PaymentVerifyRequest>) {
    await ownOrder(id, req.auth!.sub);
    await confirmCheckout(id, body);
    const o = await ownOrder(id, req.auth!.sub);
    return { orderId: o.id, status: o.status };
  }
}

const PAGE = 20;

/** Order history (LLD 4.3). Order ids are UUIDv7, so id order is time order and the last id is the cursor. */
@Controller('v1/store/me/orders')
@AccessRule({ brand: 'host', auth: 'customer', limit: 'store' })
export class StoreOrderHistoryController {
  @Get()
  async list(@Req() req: PipelineRequest, @Query(new Zod(z.object({ cursor: Uuid.optional() }))) q: { cursor?: string }) {
    const rows = await db().select().from(orders)
      .where(and(eq(orders.customerId, req.auth!.sub), ne(orders.status, 'PENDING_PAYMENT'), q.cursor ? lt(orders.id, q.cursor) : undefined))
      .orderBy(desc(orders.id)).limit(PAGE + 1);
    const page = rows.slice(0, PAGE);
    const ids = page.map((o) => o.id);
    const [lines, stars] = ids.length
      ? await Promise.all([
        db().select({ orderId: orderItems.orderId, name: orderItems.name, qty: orderItems.qty }).from(orderItems).where(inArray(orderItems.orderId, ids)),
        db().select({ orderId: ratings.orderId, stars: ratings.stars }).from(ratings).where(inArray(ratings.orderId, ids)),
      ])
      : [[], []];
    const items: OrderSummary[] = page.map((o) => ({
      id: o.id, number: o.number, outletId: o.outletId, type: o.type, status: o.status, totalPaise: o.totalPaise, createdAt: o.createdAt.toISOString(),
      itemsSummary: lines.filter((l) => l.orderId === o.id).map((l) => `${l.qty} x ${l.name}`).join(', '),
      rating: stars.find((r) => r.orderId === o.id)?.stars ?? null,
    }));
    return { items, nextCursor: rows.length > PAGE ? page.at(-1)!.id : null };
  }
}
