import { Module } from '@nestjs/common';
import { StoreQuotesController } from './pricing.controller.js';

@Module({ controllers: [StoreQuotesController] })
export class PricingModule {}
