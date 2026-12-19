import { Module } from '@nestjs/common';
import { OutletOrdersController } from './console.controller.js';
import { StoreOrdersController } from './orders.controller.js';
import './timers.js'; // registers timer handlers and the sweeper

@Module({ controllers: [StoreOrdersController, OutletOrdersController] })
export class OrdersModule {}
