import { PlaceOrderRequest, z } from '@airtribe/contracts';
import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import { AccessRule, Idempotent, type PipelineRequest, Zod } from '../platform/platform.public.js';
import { placeOrder } from './place.js';

@Controller('v1/store/orders')
@AccessRule({ brand: 'host', auth: 'customer', limit: 'store' })
export class StoreOrdersController {
  @Post()
  @HttpCode(201)
  @Idempotent()
  place(@Req() req: PipelineRequest, @Body(new Zod(PlaceOrderRequest)) body: z.infer<typeof PlaceOrderRequest>) {
    return placeOrder(body, req.auth!.sub, req.header('idempotency-key')!);
  }
}
