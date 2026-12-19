import { Module } from '@nestjs/common';
import { subscribe, withBrand } from '../platform/platform.public.js';
import { AdminCouponsController } from './coupons.controller.js';
import { completeOrder, releaseCoupon } from './crm.public.js';
import { StoreMeController } from './me.controller.js';

for (const type of ['order.rejected', 'order.cancelled']) {
  subscribe(type, `crm.release-coupon:${type}`, (e) => withBrand(e.brandId, () => releaseCoupon(e.aggregateId)));
}

type Done = { customerId: string; totalPaise: number };
for (const type of ['order.delivered', 'order.completed']) {
  subscribe<Done>(type, `crm.complete-order:${type}`, (e) => withBrand(e.brandId, () => completeOrder(e.aggregateId, e.payload.customerId, e.payload.totalPaise)));
}

@Module({ controllers: [StoreMeController, AdminCouponsController] })
export class CrmModule {}
