import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { verifyAccess } from '../modules/identity/identity.public.js';
import { type Access, DomainError, type PipelineRequest, rateLimit } from '../modules/platform/platform.public.js';
import { getBrand, requireActiveBrand, resolveBrandByHost } from '../modules/tenant/tenant.public.js';
import { config } from '../config.js';

const OUTLET_ROLES = new Set(['outlet_manager', 'outlet_staff']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The request pipeline of LLD 7.2, in order: TenantGuard, AuthGuard, RoleGuard, OutletScopeGuard.
 * Every route must declare an @AccessRule; one without is refused, so nothing is public by accident.
 */
@Injectable()
export class PipelineGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const access = this.reflector.getAllAndOverride<Access | undefined>('access', [context.getHandler(), context.getClass()]);
    if (!access) throw new DomainError('FORBIDDEN', 'Route has no access rule');
    const req = context.switchToHttp().getRequest<PipelineRequest>();
    const ip = req.ip ?? 'unknown';
    if (access.limit === 'store') await rateLimit(`store:${ip}`, config().STORE_RATE_LIMIT, 60);

    // TenantGuard
    if (access.brand === 'host') {
      const header = req.header('x-brand-id');
      const brand = header && UUID.test(header) ? await getBrand(header) : await resolveBrandByHost(req.header('x-forwarded-host') ?? req.hostname ?? '');
      req.brandId = (await requireActiveBrand(brand)).id;
    } else {
      req.brandId = null;
    }

    // AuthGuard
    const bearer = req.header('authorization')?.match(/^Bearer (.+)$/i)?.[1];
    if (access.auth !== 'none' && (bearer || access.auth !== 'optional')) {
      if (!bearer) throw new DomainError('UNAUTHENTICATED');
      const claims = await verifyAccess(bearer);
      const wanted = access.auth === 'optional' ? claims.typ : access.auth;
      if (claims.typ !== wanted) throw new DomainError('FORBIDDEN', 'Wrong token type');
      if (access.brand === 'host' && claims.bid !== req.brandId) throw new DomainError('FORBIDDEN', 'Token is for another brand');
      if (access.brand === 'token') {
        if (!claims.bid) throw new DomainError('FORBIDDEN', 'Brand token required');
        req.brandId = (await requireActiveBrand(await getBrand(claims.bid))).id;
      }
      req.auth = claims;
    }
    if (access.limit === 'admin' && req.brandId) await rateLimit(`admin:${req.brandId}`, 600, 60);

    // RoleGuard
    if (access.roles && !req.auth?.roles.some((r) => access.roles!.includes(r))) throw new DomainError('FORBIDDEN', 'Missing role');

    // OutletScopeGuard: outlet roles only reach their own outlets. Order routes check the order's outlet in the use case.
    const outletId = req.params?.outletId as string | undefined;
    if (outletId && req.auth && req.auth.roles.every((r) => OUTLET_ROLES.has(r)) && !req.auth.oids.includes(outletId)) {
      throw new DomainError('OUTLET_SCOPE');
    }
    return true;
  }
}
