import { Phone, Uuid } from './common.js';
import { z } from './zod.js';

/** Brand staff management (LLD 4.5, 7.4): roles are per brand; outlet roles name their outlet. */
export const BrandRoleGrant = z
  .discriminatedUnion('role', [
    z.object({ role: z.enum(['brand_owner', 'brand_manager']) }),
    z.object({ role: z.enum(['outlet_manager', 'outlet_staff']), outletId: Uuid }),
  ])
  .openapi('BrandRoleGrant');
export type BrandRoleGrant = z.infer<typeof BrandRoleGrant>;
const Grants = z.array(BrandRoleGrant).max(50);
export const StaffRolesUpdate = z.object({ roles: Grants }).openapi('StaffRolesUpdate');
export type StaffRolesUpdate = z.infer<typeof StaffRolesUpdate>;
export const StaffInput = z
  .object({ name: z.string().trim().min(1).max(80), email: z.email(), phone: Phone, password: z.string().min(10).max(200), roles: Grants.min(1) })
  .openapi('StaffInput');
export type StaffInput = z.infer<typeof StaffInput>;
export const StaffMember = z
  .object({ id: Uuid, name: z.string(), email: z.string().nullable(), phone: z.string().nullable(), status: z.enum(['active', 'disabled']), roles: z.array(z.object({ role: z.string(), outletId: Uuid.nullable() })) })
  .openapi('StaffMember');
export type StaffMember = z.infer<typeof StaffMember>;
