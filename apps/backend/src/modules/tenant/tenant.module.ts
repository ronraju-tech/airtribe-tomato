import { Module } from '@nestjs/common';
import { subscribe } from '../platform/platform.public.js';
import { AdminBrandController, PlatformBrandsController, StoreBrandController } from './tenant.controllers.js';
import { invalidateBrandCache } from './tenant.service.js';

subscribe<{ brandId: string }>('brand.updated', 'tenant.invalidate_brand_cache', (e) => invalidateBrandCache(e.payload.brandId));

@Module({ controllers: [StoreBrandController, AdminBrandController, PlatformBrandsController] })
export class TenantModule {}
