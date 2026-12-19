import { Module } from '@nestjs/common';
import { DataRequestsController } from './privacy.controller.js';

@Module({ controllers: [DataRequestsController] })
export class PrivacyModule {}
