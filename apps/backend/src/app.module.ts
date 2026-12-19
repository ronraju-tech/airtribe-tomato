import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { HealthController } from './http/health.controller.js';
import { MetricsController } from './http/metrics.controller.js';
import { DeadJobsController } from './http/ops.controller.js';
import { PipelineGuard } from './http/pipeline.guard.js';
import { OrdersModule } from './modules/orders/orders.module.js';
import { PaymentsModule } from './modules/payments/payments.module.js';
import { DeliveryModule } from './modules/delivery/delivery.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { CampaignsModule } from './modules/campaigns/campaigns.module.js';
import { AnalyticsModule } from './modules/analytics/analytics.module.js';
import { RealtimeModule } from './modules/realtime/realtime.module.js';
import { CrmModule } from './modules/crm/crm.module.js';
import { PrivacyModule } from './modules/privacy/privacy.module.js';
import { CatalogueModule } from './modules/catalogue/catalogue.module.js';
import { IdentityModule } from './modules/identity/identity.module.js';
import { OutletsModule } from './modules/outlets/outlets.module.js';
import { PricingModule } from './modules/pricing/pricing.module.js';
import { DbContextInterceptor } from './modules/platform/db-context.interceptor.js';
import { ErrorFilter } from './modules/platform/error.filter.js';
import { TenantModule } from './modules/tenant/tenant.module.js';

@Module({
  imports: [TenantModule, IdentityModule, OutletsModule, CatalogueModule, PricingModule, CrmModule, PrivacyModule, OrdersModule, PaymentsModule, DeliveryModule, NotificationsModule, CampaignsModule, AnalyticsModule, RealtimeModule],
  controllers: [HealthController, DeadJobsController, MetricsController],
  providers: [
    { provide: APP_GUARD, useClass: PipelineGuard },
    { provide: APP_INTERCEPTOR, useClass: DbContextInterceptor },
    { provide: APP_FILTER, useClass: ErrorFilter },
  ],
})
export class AppModule {}
