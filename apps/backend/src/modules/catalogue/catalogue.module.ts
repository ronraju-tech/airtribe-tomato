import { Module } from '@nestjs/common';
import { subscribe } from '../platform/platform.public.js';
import { AdminCatalogueController, OutletStockController, StoreMenuController } from './catalogue.controllers.js';
import { invalidateMenus } from './menu.js';

for (const type of ['menu.updated', 'stock.changed']) {
  subscribe<{ outletIds: string[] }>(type, `catalogue.invalidate_menu.${type}`, (e) => invalidateMenus(e.payload.outletIds));
}

@Module({ controllers: [AdminCatalogueController, OutletStockController, StoreMenuController] })
export class CatalogueModule {}
