import { createApiClient } from '@airtribe/api-client';

export type Session = { accessToken: string; refreshToken: string; roles: string[]; brandId: string | null };

const KEY = 'airtribe.admin.refresh';
let session: Session | null = null;
const listeners = new Set<() => void>();

const claims = (jwt: string) => JSON.parse(atob(jwt.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/'))) as { roles: string[]; bid: string | null };

export const getSession = () => session;
export const onSession = (f: () => void) => { listeners.add(f); return () => listeners.delete(f); };

export function setSession(s: { accessToken: string; refreshToken: string } | null) {
  if (s) {
    const c = claims(s.accessToken);
    session = { ...s, roles: c.roles, brandId: c.bid };
    // shortcut: refresh token in localStorage (XSS-readable); move to an httpOnly cookie on the API domain before go-live.
    localStorage.setItem(KEY, s.refreshToken);
  } else {
    session = null;
    localStorage.removeItem(KEY);
  }
  listeners.forEach((f) => f());
}

let refreshing: Promise<boolean> | null = null;
/** Rotates the stored refresh token. One rotation at a time, since each token is single-use. */
export function refresh(): Promise<boolean> {
  const token = session?.refreshToken ?? localStorage.getItem(KEY);
  if (!token) return Promise.resolve(false);
  refreshing ??= fetch('/v1/auth/refresh', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ refreshToken: token }) })
    .then(async (r) => { if (!r.ok) { setSession(null); return false; } setSession(await r.json()); return true; })
    .catch(() => false)
    .finally(() => { refreshing = null; });
  return refreshing;
}

const withAuth = (req: Request) => {
  if (session) req.headers.set('authorization', `Bearer ${session.accessToken}`);
  return req;
};

/** Typed API client; retries once after refreshing when the access token has expired. */
export const api = createApiClient({
  baseUrl: '',
  fetch: async (req: Request) => {
    const res = await fetch(withAuth(req.clone()));
    if (res.status !== 401 || !session) return res;
    return (await refresh()) ? fetch(withAuth(req)) : res;
  },
});

/** The API's error message, or a generic one. */
export const message = (e: unknown) => (e as { error?: { message?: string } } | undefined)?.error?.message ?? 'Something went wrong';
