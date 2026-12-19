import { ReconciliationQuery } from '@airtribe/contracts';
import { Controller, Get, Query } from '@nestjs/common';
import { AccessRule, PLATFORM_ROLES, Zod } from '../platform/platform.public.js';
import { reconciliationReport } from './reconcile.js';

@Controller('v1/platform/reconciliation')
@AccessRule({ brand: 'none', auth: 'staff', roles: PLATFORM_ROLES })
export class ReconciliationController {
  @Get()
  report(@Query(new Zod(ReconciliationQuery)) q: { date: string }) {
    return reconciliationReport(q.date);
  }
}
