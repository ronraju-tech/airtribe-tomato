import { SetMetadata } from '@nestjs/common';
import type { AccessClaims, StaffRole } from '@airtribe/contracts';
import type { Request } from 'express';

/**
 * How a route resolves its brand and who may call it (LLD 4.1, 7.2).
 * brand: host = Host header or X-Brand-Id (store, customer auth); token = the staff token's brand; none = no brand.
 */
export type Access = {
  brand: 'host' | 'token' | 'none';
  auth: 'none' | 'optional' | 'customer' | 'staff';
  roles?: StaffRole[];
  /** Rate limit bucket applied before auth. */
  limit?: 'store' | 'admin';
};
export const ACCESS = 'access';
export const AccessRule = (a: Access) => SetMetadata(ACCESS, a);

export const BRAND_ROLES: StaffRole[] = ['platform_admin', 'brand_owner', 'brand_manager'];
export const PLATFORM_ROLES: StaffRole[] = ['platform_admin', 'platform_support'];

export type PipelineRequest = Request & { traceId: string; brandId?: string | null; auth?: AccessClaims };
