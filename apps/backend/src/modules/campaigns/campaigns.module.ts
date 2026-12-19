import { Module } from '@nestjs/common';
import { AdminCampaignsController, AdminSegmentsController, SmsHooksController } from './campaigns.controller.js';
import './run.js';

@Module({ controllers: [AdminSegmentsController, AdminCampaignsController, SmsHooksController] })
export class CampaignsModule {}
