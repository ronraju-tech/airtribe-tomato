import { Module } from '@nestjs/common';
import { AdminReportsController } from './reports.controller.js';

@Module({ controllers: [AdminReportsController] })
export class AnalyticsModule {}
