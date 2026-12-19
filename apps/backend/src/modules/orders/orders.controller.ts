import { PaymentVerifyRequest, PlaceOrderRequest, Uuid, z, type StoreOrder } from '@airtribe/contracts';
import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
import { confirmCheckout } from '../payments/payments.public.js';
import { AccessRule, db, DomainError, Idempotent, type PipelineRequest, Zod } from '../platform/platform.public.js';
import { deliveryFor } from './delivery.js';
import { placeOrder } from './place.js';
import { orderEvents, orderItems, orders } from './schema.js';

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
