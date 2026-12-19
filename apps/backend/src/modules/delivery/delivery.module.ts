import { Module } from '@nestjs/common';
import './booking.js';
import { FakeDeliveryController } from './fake.controller.js';

@Module({ controllers: [FakeDeliveryController] })
export class DeliveryModule {}
