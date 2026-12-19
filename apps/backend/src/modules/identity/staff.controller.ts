import { StaffInput, StaffRolesUpdate, Uuid, type BrandRoleGrant, type StaffMember } from '@airtribe/contracts';
import { Body, Controller, Get, HttpCode, Param, Post, Put, Req } from '@nestjs/common';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { brandOutletIds } from '../outlets/outlets.public.js';
import { AccessRule, DomainError, platformDb, type PipelineRequest, Zod } from '../platform/platform.public.js';
import { refreshTokens, staffRoles, staffUsers } from './schema.js';
import { hashPassword } from './staff.js';

type Db = Pick<ReturnType<typeof platformDb>, 'insert'>;
type User = typeof staffUsers.$inferSelect;
const toMember = (u: User, roles: Array<{ role: string; outletId: string | null }>): StaffMember =>
  ({ id: u.id, name: u.name, email: u.email, phone: u.phone, status: u.status, roles });

/** Identity is outside RLS (app_platform only), so every query here names the brand itself. */
async function members(brandId: string, staffIds?: string[]): Promise<StaffMember[]> {
  const roles = await platformDb().select().from(staffRoles)
    .where(and(eq(staffRoles.brandId, brandId), staffIds ? inArray(staffRoles.staffId, staffIds) : undefined));
  const ids = [...new Set(roles.map((r) => r.staffId))];
  if (!ids.length) return [];
  const users = await platformDb().select().from(staffUsers).where(inArray(staffUsers.id, ids));
  return users
    .map((u) => toMember(u, roles.filter((r) => r.staffId === u.id).map((r) => ({ role: r.role, outletId: r.outletId }))))
    .sort((a, b) => a.name.localeCompare(b.name));
}

async function checkOutlets(roles: BrandRoleGrant[]) {
  const own = new Set(await brandOutletIds());
  if (roles.some((r) => 'outletId' in r && !own.has(r.outletId))) throw new DomainError('VALIDATION_FAILED', 'Unknown outlet in roles');
}

async function grant(tx: Db, brandId: string, staffId: string, roles: BrandRoleGrant[]) {
  const unique = [...new Map(roles.map((r) => [`${r.role}:${'outletId' in r ? r.outletId : ''}`, r])).values()];
  if (unique.length) {
    await tx.insert(staffRoles).values(unique.map((r) => ({ id: uuidv7(), staffId, brandId, role: r.role, outletId: 'outletId' in r ? r.outletId : null })));
  }
}

/** Staff and roles for brand owners (LLD 7.4: only owners manage staff). */
@Controller('v1/admin/staff')
@AccessRule({ brand: 'token', auth: 'staff', roles: ['platform_admin', 'brand_owner'], limit: 'admin' })
export class AdminStaffController {
  @Get()
  async list(@Req() req: PipelineRequest) {
    return { items: await members(req.brandId!), nextCursor: null };
  }

  /** shortcut: new accounts only; adding someone who already has a login elsewhere needs an invite flow. */
  @Post()
  @HttpCode(201)
  async create(@Req() req: PipelineRequest, @Body(new Zod(StaffInput)) b: StaffInput) {
    await checkOutlets(b.roles);
    const id = uuidv7();
    const passwordHash = await hashPassword(b.password);
    await platformDb().transaction(async (tx) => {
      const [u] = await tx.insert(staffUsers).values({ id, name: b.name, email: b.email.toLowerCase(), phone: b.phone, passwordHash }).onConflictDoNothing().returning();
      if (!u) throw new DomainError('VALIDATION_FAILED', 'This email or phone already has a staff login');
      await grant(tx, req.brandId!, id, b.roles);
    });
    return (await members(req.brandId!, [id]))[0]!;
  }

  @Put(':staffId/roles')
  async roles(@Req() req: PipelineRequest, @Param('staffId', new Zod(Uuid)) staffId: string, @Body(new Zod(StaffRolesUpdate)) b: StaffRolesUpdate) {
    const brandId = req.brandId!;
    if (!(await members(brandId, [staffId])).length) throw new DomainError('NOT_FOUND', 'Staff member not found');
    if (staffId === req.auth!.sub && !b.roles.some((r) => r.role === 'brand_owner')) throw new DomainError('VALIDATION_FAILED', 'You cannot remove your own owner role');
    await checkOutlets(b.roles);
    await platformDb().transaction(async (tx) => {
      await tx.delete(staffRoles).where(and(eq(staffRoles.staffId, staffId), eq(staffRoles.brandId, brandId)));
      await grant(tx, brandId, staffId, b.roles);
      // Sign them out of this brand so the new roles apply at the next login; access tokens lapse on their own.
      await tx.update(refreshTokens).set({ revokedAt: new Date() })
        .where(and(eq(refreshTokens.subjectType, 'staff'), eq(refreshTokens.subjectId, staffId), eq(refreshTokens.brandId, brandId), isNull(refreshTokens.revokedAt)));
    });
    const [u] = await platformDb().select().from(staffUsers).where(eq(staffUsers.id, staffId));
    return (await members(brandId, [staffId]))[0] ?? toMember(u!, []);
  }
}
