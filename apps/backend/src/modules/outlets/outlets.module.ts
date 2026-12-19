import { Module } from '@nestjs/common';
import { AdminOutletsController, OutletConsoleController, StoreOutletsController } from './outlets.controllers.js';

@Module({ controllers: [AdminOutletsController, OutletConsoleController, StoreOutletsController] })
export class OutletsModule {}
