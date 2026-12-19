import { OwnRiderRequest, Uuid } from '@airtribe/contracts';
import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import { orderForDelivery } from '../orders/orders.public.js';
import { AccessRule, DomainError, Zod } from '../platform/platform.public.js';
import { assignOwnRider } from './booking.js';

/** Outlet console: hand a delivery to the brand's own rider (LLD 4.4). Same roles as the other kitchen actions. */
@Controller('v1/outlet/:outletId/orders/:orderId/own-rider')
@AccessRule({ brand: 'token', auth: 'staff', roles: ['platform_admin', 'platform_support', 'outlet_manager', 'outlet_staff'], limit: 'admin' })
export class OwnRiderController {
  @Post()
  @HttpCode(200)
  async assign(@Param('outletId', new Zod(Uuid)) outletId: string, @Param('orderId', new Zod(Uuid)) orderId: string, @Body(new Zod(OwnRiderRequest)) b: OwnRiderRequest) {
    if ((await orderForDelivery(orderId))?.outletId !== outletId) throw new DomainError('NOT_FOUND', 'Order not found');
    return assignOwnRider(orderId, b);
  }
}
