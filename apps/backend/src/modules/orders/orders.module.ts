import { Module } from '@nestjs/common';
import { StoreOrdersController } from './orders.controller.js';

@Module({ controllers: [StoreOrdersController] })
export class OrdersModule {}
