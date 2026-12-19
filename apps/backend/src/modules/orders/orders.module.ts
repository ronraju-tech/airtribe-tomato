import { Module } from '@nestjs/common';
import { StoreOrdersController } from './orders.controller.js';
import './timers.js'; // registers timer handlers and the sweeper

@Module({ controllers: [StoreOrdersController] })
export class OrdersModule {}
