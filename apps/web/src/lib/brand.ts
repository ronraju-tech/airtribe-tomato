import type { PublicBrand } from '@airtribe/contracts';
import { headers } from 'next/headers';

export const DEMO_BRAND: PublicBrand = { id: '00000000-0000-0000-0000-000000000000', slug: 'demo', name: 'Masala Zone (demo)', theme: { primaryColor: '#c2410c' }, codEnabled: true, features: [] };

/**
 * GET a store API path for this site's brand; null when the API is unset, down or says no.
 * The API picks the brand from X-Brand-Id when STORE_BRAND_ID is set (a single-brand deploy such as *.vercel.app),
 * else from the visitor's host (masala-zone.localhost:3001 locally).
 */
export async function storeGet<T>(path: string): Promise<T | null> {
  const api = process.env.API_URL;
  if (!api) return null;
  const brandId = process.env.STORE_BRAND_ID;
  const h = brandId ? null : await headers();
  try {
    const res = await fetch(`${api}/v1/store${path}`, {
      headers: brandId ? { 'x-brand-id': brandId } : { 'x-forwarded-host': h!.get('x-forwarded-host') ?? h!.get('host') ?? '' },
      next: { revalidate: 30 },
      signal: AbortSignal.timeout(5000),
    });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

/** Falls back to a demo brand so the site still opens when the API is down or the host has no brand. */
export async function loadBrand(): Promise<{ brand: PublicBrand; live: boolean }> {
  const brand = await storeGet<PublicBrand>('/brand');
  return brand ? { brand, live: true } : { brand: DEMO_BRAND, live: false };
}
