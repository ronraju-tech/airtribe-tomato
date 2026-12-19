import { AddDomain, AdminBrand, CreateBrand, PatchBrand, PublicBrand, SetBrandStatus, SetFlags, Uuid, z } from '@airtribe/contracts';
import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put, Req } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { AccessRule, audit, BRAND_ROLES, db, DomainError, emit, platformDb, type PipelineRequest, Zod } from '../platform/platform.public.js';
import { brandDomains, brands, featureFlags } from './schema.js';
import { getBrand, invalidateBrandCache } from './tenant.service.js';

@Controller('v1/store')
@AccessRule({ brand: 'host', auth: 'none', limit: 'store' })
export class StoreBrandController {
  @Get('brand')
  async brand(@Req() req: PipelineRequest): Promise<PublicBrand> {
    const b = (await getBrand(req.brandId!))!;
    return { id: b.id, slug: b.slug, name: b.name, theme: b.theme, codEnabled: b.settings.codEnabled !== false, features: b.features };
  }
}

const toAdmin = (b: typeof brands.$inferSelect) => AdminBrand.parse({ id: b.id, slug: b.slug, name: b.name, plan: b.plan, status: b.status, theme: b.theme, settings: b.settings });

@Controller('v1/admin/brand')
@AccessRule({ brand: 'token', auth: 'staff', roles: BRAND_ROLES, limit: 'admin' })
export class AdminBrandController {
  @Get()
  async get(@Req() req: PipelineRequest) {
    const [b] = await db().select().from(brands).where(eq(brands.id, req.brandId!));
    if (!b) throw new DomainError('NOT_FOUND');
    return toAdmin(b);
  }

  @Patch()
  async patch(@Req() req: PipelineRequest, @Body(new Zod(PatchBrand)) body: z.infer<typeof PatchBrand>) {
    const [before] = await db().select().from(brands).where(eq(brands.id, req.brandId!));
    if (!before) throw new DomainError('NOT_FOUND');
    const [b] = await db().update(brands).set({
      ...(body.name ? { name: body.name } : {}),
      ...(body.theme ? { theme: { ...before.theme, ...body.theme } } : {}),
      ...(body.settings ? { settings: { ...before.settings, ...body.settings } } : {}),
      updatedAt: new Date(),
    }).where(eq(brands.id, req.brandId!)).returning();
    await emit('brand.updated', b!.id, { brandId: b!.id });
    return toAdmin(b!);
  }
}

/** Platform admin brand management (LLD 4.6). Uses app_platform and audits every write. */
@Controller('v1/platform/brands')
@AccessRule({ brand: 'none', auth: 'staff', roles: ['platform_admin'] })
export class PlatformBrandsController {
  @Get()
  list() {
    return platformDb().select().from(brands).then((rows) => ({ items: rows.map(toAdmin), nextCursor: null }));
  }

  @Post()
  async create(@Req() req: PipelineRequest, @Body(new Zod(CreateBrand)) body: z.infer<typeof CreateBrand>) {
    const id = uuidv7();
    const [b] = await platformDb().insert(brands).values({ id, ...body }).returning();
    await audit({ brandId: id, actorId: req.auth!.sub, actorRole: 'platform_admin', action: 'brand.create', targetType: 'brand', targetId: id, after: b });
    return toAdmin(b!);
  }

  @Put(':brandId/status')
  async status(@Req() req: PipelineRequest, @Param('brandId', new Zod(Uuid)) brandId: string, @Body(new Zod(SetBrandStatus)) body: z.infer<typeof SetBrandStatus>) {
    const [b] = await platformDb().update(brands).set({ status: body.status, updatedAt: new Date() }).where(eq(brands.id, brandId)).returning();
    if (!b) throw new DomainError('NOT_FOUND');
    await this.changed(req, brandId, 'brand.status', body);
    return toAdmin(b);
  }

  @Post(':brandId/domains')
  @HttpCode(201)
  async addDomain(@Req() req: PipelineRequest, @Param('brandId', new Zod(Uuid)) brandId: string, @Body(new Zod(AddDomain)) body: z.infer<typeof AddDomain>) {
    await platformDb().insert(brandDomains).values({ host: body.host, brandId });
    await this.changed(req, brandId, 'brand.domain_add', body);
    return { host: body.host, brandId };
  }

  @Put(':brandId/flags')
  async flags(@Req() req: PipelineRequest, @Param('brandId', new Zod(Uuid)) brandId: string, @Body(new Zod(SetFlags)) body: z.infer<typeof SetFlags>) {
    for (const [key, enabled] of Object.entries(body.flags)) {
      await platformDb().insert(featureFlags).values({ brandId, key, enabled }).onConflictDoUpdate({ target: [featureFlags.brandId, featureFlags.key], set: { enabled } });
    }
    await this.changed(req, brandId, 'brand.flags', body);
    return body;
  }

  private async changed(req: PipelineRequest, brandId: string, action: string, after: unknown) {
    await audit({ brandId, actorId: req.auth!.sub, actorRole: 'platform_admin', action, targetType: 'brand', targetId: brandId, after });
    // Platform writes are outside a brand transaction, so the cache is dropped directly rather than via the outbox.
    await invalidateBrandCache(brandId);
  }
}
