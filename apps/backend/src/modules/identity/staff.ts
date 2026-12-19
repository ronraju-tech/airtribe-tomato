import type { StaffRole } from '@airtribe/contracts';
import * as argon2 from 'argon2';
import { eq } from 'drizzle-orm';
import { DomainError, platformDb } from '../platform/platform.public.js';
import { staffRoles, staffUsers } from './schema.js';

// Verified against when the user is unknown, so timing does not reveal which emails exist.
const DUMMY_HASH = argon2.hash('not-a-password', { type: argon2.argon2id });

export const hashPassword = (p: string) => argon2.hash(p, { type: argon2.argon2id });

/** Password step of staff login. Returns the staff id and phone for the OTP step. */
/** Every seeded demo staff email ends with this; DEMO_STAFF_OTP only ever applies to these accounts. */
export const DEMO_STAFF_DOMAIN = '@demo.airtribe.test';
/** Staging only: this customer phone gets DEMO_STAFF_OTP as its code, so the web store can be tried without SMS. */
export const DEMO_CUSTOMER_PHONE = '+919000000000';

export async function checkStaffPassword(by: { email?: string; phone?: string }, password: string) {
  const [u] = await platformDb().select().from(staffUsers).where(by.email ? eq(staffUsers.email, by.email.toLowerCase()) : eq(staffUsers.phone, by.phone!));
  const ok = await argon2.verify(u?.passwordHash ?? (await DUMMY_HASH), password);
  if (!u || !ok || u.status !== 'active' || !u.phone) throw new DomainError('UNAUTHENTICATED', 'Wrong credentials');
  return { staffId: u.id, phone: u.phone, email: u.email };
}

export type StaffGrant = { brandId: string | null; roles: StaffRole[]; outletIds: string[] };

/**
 * Roles for one brand (or platform roles when brandId is null). With no brandId given, a staff member
 * with platform roles gets a platform token and one with a single brand gets that brand.
 */
export async function staffGrant(staffId: string, brandId?: string | null): Promise<StaffGrant> {
  const [u] = await platformDb().select().from(staffUsers).where(eq(staffUsers.id, staffId));
  if (!u || u.status !== 'active') throw new DomainError('UNAUTHENTICATED', 'Staff account disabled');
  const rows = await platformDb().select().from(staffRoles).where(eq(staffRoles.staffId, staffId));
  const platform = rows.filter((r) => r.brandId === null);
  if (brandId === undefined) {
    const brands = [...new Set(rows.map((r) => r.brandId).filter((b): b is string => !!b))];
    if (platform.length) brandId = null;
    else if (brands.length === 1) brandId = brands[0]!;
    else throw new DomainError('VALIDATION_FAILED', 'Choose a brand', { brandIds: brands });
  }
  if (brandId === null) {
    if (!platform.length) throw new DomainError('FORBIDDEN', 'No platform role');
    return { brandId: null, roles: platform.map((r) => r.role), outletIds: [] };
  }
  const own = rows.filter((r) => r.brandId === brandId);
  // Platform staff entering a brand (impersonation) is a separate, audited flow (T49).
  if (!own.length) throw new DomainError('FORBIDDEN', 'No role on this brand');
  return { brandId, roles: [...new Set(own.map((r) => r.role))], outletIds: [...new Set(own.map((r) => r.outletId).filter((o): o is string => !!o))] };
}
