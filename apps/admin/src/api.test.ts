import { beforeEach, expect, it, vi } from 'vitest';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
const { getSession, refresh, setSession } = await import('./api.js');

const jwt = (claims: object) => `x.${btoa(JSON.stringify(claims)).replace(/=+$/, '')}.y`;
beforeEach(() => { store.clear(); setSession(null); });

it('reads roles and brand from the access token and keeps the refresh token', () => {
  setSession({ accessToken: jwt({ roles: ['brand_owner'], bid: 'b1' }), refreshToken: 'r1' });
  expect(getSession()).toMatchObject({ roles: ['brand_owner'], brandId: 'b1' });
  expect(store.get('airtribe.admin.refresh')).toBe('r1');
});

it('rotates the refresh token once even when several calls race', async () => {
  store.set('airtribe.admin.refresh', 'r1');
  const fetch = vi.fn(async () => new Response(JSON.stringify({ accessToken: jwt({ roles: [], bid: null }), refreshToken: 'r2' })));
  vi.stubGlobal('fetch', fetch);
  expect(await Promise.all([refresh(), refresh(), refresh()])).toEqual([true, true, true]);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(store.get('airtribe.admin.refresh')).toBe('r2');
});

it('signs out when the refresh token is refused', async () => {
  store.set('airtribe.admin.refresh', 'old');
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })));
  expect(await refresh()).toBe(false);
  expect(store.has('airtribe.admin.refresh')).toBe(false);
});
