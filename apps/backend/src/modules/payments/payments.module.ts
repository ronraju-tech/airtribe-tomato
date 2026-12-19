import { Module } from '@nestjs/common';
import { defineHandler, RETRIES } from '../platform/platform.public.js';
import { processWebhook } from './capture.js';
import { HooksController } from './hooks.controller.js';

defineHandler<{ provider: string; eventId: string }>('payments.webhook', RETRIES.webhooks, (p) => processWebhook(p.provider, p.eventId));

@Module({ controllers: [HooksController] })
export class PaymentsModule {}
