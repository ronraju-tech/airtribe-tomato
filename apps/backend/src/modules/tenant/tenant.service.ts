import { and, eq, sql } from 'drizzle-orm';
import { ctx, db, DomainError, platformDb, redis } from '../platform/platform.public.js';
import { brandDomains, brands, featureFlags } from './schema.js';

export type ResolvedBrand = {
  id: string;
  slug: string;
  name: string;
  status: 'onboarding' | 'live' | 'suspended';
  theme: Record<string, unknown>;
  settings: Record<string, unknown>;
  features: string[];
};

const TTL_S = 300;
const hostKey = (host: string) => `brand:host:${host}`;
const idKey = (id: string) => `brand:id:${id}`;

async function load(id: string): Promise<ResolvedBrand | null> {
  const [b] = await platformDb().select().from(brands).where(eq(brands.id, id));
  if (!b) return null;
  const flags = await platformDb().select().from(featureFlags).where(and(eq(featureFlags.brandId, id), eq(featureFlags.enabled, true)));
  return { id: b.id, slug: b.slug, name: b.name, status: b.status, theme: b.theme, settings: b.settings, features: flags.map((f) => f.key) };
}

async function cached(key: string, fetch: () => Promise<ResolvedBrand | null>) {
  const hit = await redis().get(key);
  if (hit) return JSON.parse(hit) as ResolvedBrand;
  const b = await fetch();
  if (b) await redis().set(key, JSON.stringify(b), 'EX', TTL_S);
  return b;
}

export function normaliseHost(host: string) {
  return host.toLowerCase().replace(/:\d+$/, '');
}

/** Host → brand, cached 5 minutes (LLD 8.4). */
export function resolveBrandByHost(host: string) {
  const h = normaliseHost(host);
  return cached(hostKey(h), async () => {
    const [d] = await platformDb().select().from(brandDomains).where(eq(brandDomains.host, h));
    return d ? load(d.brandId) : null;
  });
}

export function getBrand(id: string) {
  return cached(idKey(id), () => load(id));
}

/** Resolves a brand and rejects unknown or suspended ones (TenantGuard). */
export async function requireActiveBrand(b: ResolvedBrand | null): Promise<ResolvedBrand> {
  if (!b) throw new DomainError('NOT_FOUND', 'Unknown brand');
  if (b.status === 'suspended') throw new DomainError('FORBIDDEN', 'Brand is suspended');
  return b;
}

export async function getBrandSettings(id: string) {
  return (await getBrand(id))?.settings ?? {};
}

export async function isFeatureOn(id: string, key: string) {
  return !!(await getBrand(id))?.features.includes(key);
}

export async function invalidateBrandCache(id: string) {
  const domains = await platformDb().select({ host: brandDomains.host }).from(brandDomains).where(eq(brandDomains.brandId, id));
  await redis().del(idKey(id), ...domains.map((d) => hostKey(d.host)));
}

/** Allocates the next order number for the current brand, e.g. MZ-100001, in the caller's transaction (LLD 5.3). */
export async function nextOrderNumber(): Promise<{ number: string; gatewayAccountId: string | null }> {
  const brandId = ctx()?.brandId;
  if (!brandId) throw new Error('nextOrderNumber needs a brand transaction');
  const [b] = await db().update(brands).set({ orderSeq: sql`${brands.orderSeq} + 1` }).where(eq(brands.id, brandId)).returning({ seq: brands.orderSeq, prefix: brands.orderPrefix, gatewayAccountId: brands.gatewayAccountId });
  if (!b) throw new Error('Brand not found');
  return { number: `${b.prefix}-${b.seq}`, gatewayAccountId: b.gatewayAccountId };
}
