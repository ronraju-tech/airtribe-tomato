import { Module } from '@nestjs/common';
import { subscribe, withBrand } from '../platform/platform.public.js';
import { releaseCoupon } from './crm.public.js';
import { StoreMeController } from './me.controller.js';

for (const type of ['order.rejected', 'order.cancelled']) {
  subscribe(type, `crm.release-coupon:${type}`, (e) => withBrand(e.brandId, () => releaseCoupon(e.aggregateId)));
}

@Module({ controllers: [StoreMeController] })
export class CrmModule {}
