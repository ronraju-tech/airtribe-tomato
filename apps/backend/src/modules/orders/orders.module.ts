import { Module } from '@nestjs/common';
import { OutletOrdersController } from './console.controller.js';
import { StoreOrderHistoryController, StoreOrdersController } from './orders.controller.js';
import { PlatformOrdersController } from './platform.controller.js';
import './timers.js'; // registers timer handlers and the sweeper
import './invoices.js'; // issues invoices on order.delivered and order.completed

@Module({ controllers: [StoreOrdersController, StoreOrderHistoryController, OutletOrdersController, PlatformOrdersController] })
export class OrdersModule {}
