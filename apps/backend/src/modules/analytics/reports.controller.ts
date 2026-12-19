import { CouponsReport, DeliveryReport, HourlyReport, ItemsReport, ReportQuery, RepeatReport, SalesReport, type StaffRole } from '@airtribe/contracts';
import { Controller, Get, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { AccessRule, DomainError, type PipelineRequest, Zod } from '../platform/platform.public.js';
import * as R from './reports.js';

const ROLES: StaffRole[] = ['platform_admin', 'platform_support', 'brand_owner', 'brand_manager', 'outlet_manager'];
const OUTLET_ROLES = new Set(['outlet_manager', 'outlet_staff']);
const REPORTS = {
  sales: [R.sales, SalesReport], hourly: [R.hourly, HourlyReport], items: [R.items, ItemsReport],
  coupons: [R.coupons, CouponsReport], delivery: [R.delivery, DeliveryReport], repeat: [R.repeat, RepeatReport],
} as const;
type Name = keyof typeof REPORTS;

/** Brand reports (LLD 4.5). Outlet managers see only their own outlets and must name one. */
@Controller('v1/admin/reports')
@AccessRule({ brand: 'token', auth: 'staff', roles: ROLES, limit: 'admin' })
export class AdminReportsController {
  private async run(req: PipelineRequest, name: Name, q: ReportQuery, res: Response) {
    const auth = req.auth!;
    if (auth.roles.every((r) => OUTLET_ROLES.has(r)) && (!q.outletId || !auth.oids.includes(q.outletId))) throw new DomainError('OUTLET_SCOPE');
    const [run, schema] = REPORTS[name];
    const items = (await run(q)) as Array<Record<string, unknown>>;
    if (q.format !== 'csv') return { items };
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${name}-${q.from}-${q.to}.csv"`);
    return R.toCsv(Object.keys(schema.shape.items.element.shape), items);
  }

  @Get('sales') sales(@Req() req: PipelineRequest, @Query(new Zod(ReportQuery)) q: ReportQuery, @Res({ passthrough: true }) res: Response) { return this.run(req, 'sales', q, res); }
  @Get('hourly') hourly(@Req() req: PipelineRequest, @Query(new Zod(ReportQuery)) q: ReportQuery, @Res({ passthrough: true }) res: Response) { return this.run(req, 'hourly', q, res); }
  @Get('items') items(@Req() req: PipelineRequest, @Query(new Zod(ReportQuery)) q: ReportQuery, @Res({ passthrough: true }) res: Response) { return this.run(req, 'items', q, res); }
  @Get('coupons') coupons(@Req() req: PipelineRequest, @Query(new Zod(ReportQuery)) q: ReportQuery, @Res({ passthrough: true }) res: Response) { return this.run(req, 'coupons', q, res); }
  @Get('delivery') delivery(@Req() req: PipelineRequest, @Query(new Zod(ReportQuery)) q: ReportQuery, @Res({ passthrough: true }) res: Response) { return this.run(req, 'delivery', q, res); }
  @Get('repeat') repeat(@Req() req: PipelineRequest, @Query(new Zod(ReportQuery)) q: ReportQuery, @Res({ passthrough: true }) res: Response) { return this.run(req, 'repeat', q, res); }
}
