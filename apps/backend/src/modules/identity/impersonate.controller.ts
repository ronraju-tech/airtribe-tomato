import { ImpersonateRequest } from '@airtribe/contracts';
import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import { AccessRule, audit, DomainError, type PipelineRequest, Zod } from '../platform/platform.public.js';
import { getBrand } from '../tenant/tenant.public.js';
import { signAccess } from './tokens.js';

const TTL_MS = 30 * 60_000;

/**
 * Support enters a brand (LLD 4.6): a 30 minute access token with brand manager rights and no refresh token.
 * The imp claim names the platform admin, and the grant is audited.
 */
@Controller('v1/platform')
@AccessRule({ brand: 'none', auth: 'staff', roles: ['platform_admin'] })
export class ImpersonateController {
  @Post('impersonate')
  @HttpCode(200)
  async impersonate(@Req() req: PipelineRequest, @Body(new Zod(ImpersonateRequest)) b: { brandId: string; reason: string }) {
    const brand = await getBrand(b.brandId);
    if (!brand) throw new DomainError('NOT_FOUND', 'Brand not found');
    const admin = req.auth!.sub;
    const accessToken = await signAccess({ sub: admin, typ: 'staff', bid: brand.id, roles: ['brand_manager'], oids: [], imp: admin });
    await audit({ brandId: brand.id, actorId: admin, actorRole: 'platform_admin', action: 'brand.impersonate', targetType: 'brand', targetId: brand.id, after: { reason: b.reason } });
    return { accessToken, expiresAt: new Date(Date.now() + TTL_MS).toISOString() };
  }
}
