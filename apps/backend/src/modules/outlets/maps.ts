import { config } from '../../config.js';
import { logger, ProviderError, redis } from '../platform/platform.public.js';

/** Maps port (LLD 6.4). Google adapter when GOOGLE_MAPS_API_KEY is set; otherwise straight-line distance with a road factor. */
export interface MapsProvider {
  geocode(address: string): Promise<{ lat: number; lng: number } | null>;
  distanceKm(from: { lat: number; lng: number }, to: { lat: number; lng: number }): Promise<number>;
}

const ROAD_FACTOR = 1.3;
export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

// shortcut: straight line x 1.3 instead of road distance; fine for fee bands until a Maps key is configured.
export class EstimateMaps implements MapsProvider {
  async geocode() { return null; }
  async distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) { return Math.round(haversineKm(a, b) * ROAD_FACTOR * 100) / 100; }
}

export class GoogleMaps implements MapsProvider {
  constructor(private readonly key: string) {}
  private async get(path: string, params: Record<string, string>) {
    const url = new URL(`https://maps.googleapis.com/maps/api/${path}/json`);
    for (const [k, v] of Object.entries({ ...params, key: this.key })) url.searchParams.set(k, v);
    const res = await fetch(url, { signal: AbortSignal.timeout(3000) }).catch((e) => { throw new ProviderError('google_maps', true, 'network error', e); });
    if (!res.ok) throw new ProviderError('google_maps', res.status >= 500, `HTTP ${res.status}`);
    return res.json() as Promise<any>;
  }
  async geocode(address: string) {
    const r = await this.get('geocode', { address, region: 'in' });
    const loc = r.results?.[0]?.geometry?.location;
    return loc ? { lat: loc.lat, lng: loc.lng } : null;
  }
  async distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
    const r = await this.get('distancematrix', { origins: `${a.lat},${a.lng}`, destinations: `${b.lat},${b.lng}`, mode: 'driving' });
    const m = r.rows?.[0]?.elements?.[0]?.distance?.value;
    if (typeof m !== 'number') throw new ProviderError('google_maps', false, `no route (${r.status})`);
    return Math.round(m / 10) / 100;
  }
}

let provider: MapsProvider | undefined;
const maps = () => (provider ??= config().GOOGLE_MAPS_API_KEY ? new GoogleMaps(config().GOOGLE_MAPS_API_KEY!) : new EstimateMaps());

/** Standard geohash, used for the distance cache key. */
export function geohash(lat: number, lng: number, precision = 7) {
  const base32 = '0123456789bcdefghjkmnpqrstuvwxyz';
  let [latLo, latHi, lngLo, lngHi] = [-90, 90, -180, 180];
  let out = '', bits = 0, ch = 0, even = true;
  while (out.length < precision) {
    if (even) { const mid = (lngLo + lngHi) / 2; if (lng >= mid) { ch = (ch << 1) | 1; lngLo = mid; } else { ch <<= 1; lngHi = mid; } }
    else { const mid = (latLo + latHi) / 2; if (lat >= mid) { ch = (ch << 1) | 1; latLo = mid; } else { ch <<= 1; latHi = mid; } }
    even = !even;
    if (++bits === 5) { out += base32[ch]; bits = 0; ch = 0; }
  }
  return out;
}

/** Distance from an outlet, cached 24 h by (outlet, geohash7) to keep Maps cost down (LLD 8.4). Falls back to the estimate if Maps fails. */
export async function outletDistanceKm(outletId: string, outlet: { lat: number; lng: number }, to: { lat: number; lng: number }) {
  const key = `dist:${outletId}:${geohash(to.lat, to.lng)}`;
  const hit = await redis().get(key);
  if (hit) return Number(hit);
  let km: number;
  try {
    km = await maps().distanceKm(outlet, to);
  } catch (e) {
    logger.warn({ err: e }, 'maps distance failed; using estimate');
    return new EstimateMaps().distanceKm(outlet, to);
  }
  await redis().set(key, String(km), 'EX', 86_400);
  return km;
}
