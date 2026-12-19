import { OutletHours, OutletInput, OutletPatch, OutletStatusInput, ServiceabilityRequest, Uuid, ZoneInput, z, type StaffRole } from '@airtribe/contracts';
import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Req } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { AccessRule, BRAND_ROLES, db, DomainError, emit, type PipelineRequest, Zod } from '../platform/platform.public.js';
import { findServingOutlet, getOutlet, listOutlets, toOutlet } from './outlets.service.js';
import { deliveryZones, outletHours, outlets } from './schema.js';

const OutletId = new Zod(Uuid);
export const OUTLET_ROLES: StaffRole[] = [...BRAND_ROLES, 'outlet_manager', 'outlet_staff'];

/** Outlet setup for brand staff (LLD 4.3, T16). */
@Controller('v1/admin/outlets')
@AccessRule({ brand: 'token', auth: 'staff', roles: BRAND_ROLES, limit: 'admin' })
export class AdminOutletsController {
  @Get()
  async list() {
    return { items: await listOutlets(), nextCursor: null };
  }

  @Post()
  @HttpCode(201)
  async create(@Req() req: PipelineRequest, @Body(new Zod(OutletInput)) body: z.infer<typeof OutletInput>) {
    const id = uuidv7();
    await db().insert(outlets).values({ id, brandId: req.brandId!, ...body });
    return toOutlet(await getOutlet(id));
  }

  @Patch(':outletId')
  async patch(@Param('outletId', OutletId) id: string, @Body(new Zod(OutletPatch)) body: z.infer<typeof OutletPatch>) {
    await getOutlet(id);
    await db().update(outlets).set({ ...body, updatedAt: new Date() }).where(eq(outlets.id, id));
    return toOutlet(await getOutlet(id));
  }

  @Put(':outletId/hours')
  async hours(@Req() req: PipelineRequest, @Param('outletId', OutletId) id: string, @Body(new Zod(OutletHours)) body: z.infer<typeof OutletHours>) {
    await getOutlet(id);
    await db().delete(outletHours).where(eq(outletHours.outletId, id));
    if (body.hours.length) await db().insert(outletHours).values(body.hours.map((h) => ({ ...h, outletId: id, brandId: req.brandId! })));
    await emit('outlet.status_changed', id, { outletIds: [id] });
    return body;
  }

  @Get(':outletId/zones')
  async zones(@Param('outletId', OutletId) id: string) {
    await getOutlet(id);
    const rows = await db().select({
      id: deliveryZones.id, outletId: deliveryZones.outletId, name: deliveryZones.name, feeRule: deliveryZones.feeRule,
      minOrderPaise: deliveryZones.minOrderPaise, priority: deliveryZones.priority,
      area: sql<{ type: 'Polygon'; coordinates: [number, number][][] }>`st_asgeojson(area::geometry)::json`,
    }).from(deliveryZones).where(eq(deliveryZones.outletId, id));
    return { items: rows, nextCursor: null };
  }

  @Post(':outletId/zones')
  @HttpCode(201)
  async addZone(@Req() req: PipelineRequest, @Param('outletId', OutletId) outletId: string, @Body(new Zod(ZoneInput)) body: z.infer<typeof ZoneInput>) {
    await getOutlet(outletId);
    const geo = JSON.stringify(body.area);
    const { rows: [check] } = await db().execute<{ ok: boolean; why: string }>(sql`select st_isvalid(g) as ok, st_isvalidreason(g) as why from st_geomfromgeojson(${geo}) g`);
    if (!check?.ok) throw new DomainError('VALIDATION_FAILED', 'Invalid zone polygon', { reason: check?.why });
    const id = uuidv7();
    await db().execute(sql`
      insert into outlets.delivery_zones (id, brand_id, outlet_id, name, area, fee_rule, min_order_paise, priority)
      values (${id}, ${req.brandId}, ${outletId}, ${body.name ?? null}, st_geomfromgeojson(${geo})::geography,
              ${JSON.stringify(body.feeRule)}::jsonb, ${body.minOrderPaise}, ${body.priority})`);
    return { id, outletId, ...body };
  }

  @Delete(':outletId/zones/:zoneId')
  @HttpCode(204)
  async deleteZone(@Param('outletId', OutletId) outletId: string, @Param('zoneId', OutletId) zoneId: string) {
    const gone = await db().delete(deliveryZones).where(and(eq(deliveryZones.id, zoneId), eq(deliveryZones.outletId, outletId))).returning({ id: deliveryZones.id });
    if (!gone.length) throw new DomainError('NOT_FOUND', 'Zone not found');
  }
}

/** Outlet console: open, pause or close (LLD 5.6). Outlet roles are limited to their outlets by the pipeline. */
@Controller('v1/outlet/:outletId')
@AccessRule({ brand: 'token', auth: 'staff', roles: OUTLET_ROLES, limit: 'admin' })
export class OutletConsoleController {
  @Put('status')
  async status(@Param('outletId', OutletId) id: string, @Body(new Zod(OutletStatusInput)) body: z.infer<typeof OutletStatusInput>) {
    await getOutlet(id);
    const pausedUntil = body.status === 'paused' && body.pausedUntil ? new Date(body.pausedUntil) : null;
    await db().update(outlets).set({ status: body.status, pausedUntil, updatedAt: new Date() }).where(eq(outlets.id, id));
    await emit('outlet.status_changed', id, { outletIds: [id], status: body.status });
    return toOutlet(await getOutlet(id));
  }
}

@Controller('v1/store')
@AccessRule({ brand: 'host', auth: 'none', limit: 'store' })
export class StoreOutletsController {
  @Post('serviceability')
  @HttpCode(200)
  serviceability(@Body(new Zod(ServiceabilityRequest)) body: z.infer<typeof ServiceabilityRequest>) {
    return findServingOutlet(body);
  }
}
