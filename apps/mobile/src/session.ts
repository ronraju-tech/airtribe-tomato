import { createApiClient } from '@airtribe/api-client';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { brand } from './brand';

const KEY = `airtribe.${brand.slug}.refresh`;
// expo-secure-store has no web build; the web export is only for local checks.
const store = Platform.OS === 'web'
  ? { get: async () => localStorage.getItem(KEY), set: async (v: string | null) => (v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY)) }
  : { get: () => SecureStore.getItemAsync(KEY), set: (v: string | null) => (v ? SecureStore.setItemAsync(KEY, v) : SecureStore.deleteItemAsync(KEY)) };

let access: string | null = null;
let refreshing: Promise<boolean> | null = null;
const listeners = new Set<() => void>();

export const signedIn = () => !!access;
export const onSession = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export async function setTokens(t: { accessToken: string; refreshToken: string } | null) {
  access = t?.accessToken ?? null;
  await store.set(t?.refreshToken ?? null);
  listeners.forEach((f) => f());
}

/** Rotates the stored refresh token; false when there is none or it was revoked. */
export function refresh() {
  refreshing ??= (async () => {
    const token = await store.get();
    if (!token) return false;
    const res = await fetch(`${brand.apiUrl}/v1/auth/refresh`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-brand-id': brand.brandId }, body: JSON.stringify({ refreshToken: token }) });
    if (!res.ok) { await setTokens(null); return false; }
    await setTokens(await res.json());
    return true;
  })().finally(() => { refreshing = null; });
  return refreshing;
}

/** Store API client: every request names the brand; one retry after refreshing an expired access token. */
export const api = createApiClient({ baseUrl: brand.apiUrl });
api.use({
  onRequest({ request }) {
    request.headers.set('x-brand-id', brand.brandId);
    if (access) request.headers.set('authorization', `Bearer ${access}`);
    return request;
  },
  async onResponse({ request, response }) {
    if (response.status !== 401 || !access || request.url.endsWith('/v1/auth/refresh')) return response;
    if (!(await refresh())) return response;
    const retry = request.clone();
    retry.headers.set('authorization', `Bearer ${access}`);
    return fetch(retry);
  },
});

/** The API's error message, or a generic one. */
export const message = (e: unknown) => (e as { error?: { message?: string } } | undefined)?.error?.message ?? 'Something went wrong. Try again.';
