import { PaymentVerifyRequest, PlaceOrderRequest, Uuid, z } from '@airtribe/contracts';
import { Body, Controller, HttpCode, Param, Post, Req } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { confirmCheckout } from '../payments/payments.public.js';
import { AccessRule, db, DomainError, Idempotent, type PipelineRequest, Zod } from '../platform/platform.public.js';
import { placeOrder } from './place.js';
import { orders } from './schema.js';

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
