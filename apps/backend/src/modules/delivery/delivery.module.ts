import { Module } from '@nestjs/common';
import './booking.js';
import { FakeDeliveryController } from './fake.controller.js';
import { OwnRiderController } from './own-rider.controller.js';

@Module({ controllers: [FakeDeliveryController, OwnRiderController] })
export class DeliveryModule {}
