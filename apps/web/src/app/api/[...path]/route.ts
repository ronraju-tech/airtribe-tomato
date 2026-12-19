import { cookies } from 'next/headers';
import { type NextRequest, NextResponse } from 'next/server';
import { allowedPath, brandHeaders } from '../../../lib/proxy';

/**
 * Forwards browser calls to the API (which sends no CORS headers) and keeps the customer's tokens in httpOnly
 * cookies, so page scripts never see them. A 401 with a refresh cookie refreshes once and retries.
 */
const AT = 'at';
const RT = 'rt';
const cookieOpts = { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' as const, path: '/' };

async function forward(req: NextRequest, path: string, body: string | undefined, accessToken: string | undefined) {
  const headers: Record<string, string> = { ...brandHeaders(req.headers.get('x-forwarded-host') ?? req.headers.get('host')) };
  if (body !== undefined) headers['content-type'] = 'application/json';
  const idem = req.headers.get('idempotency-key');
  if (idem) headers['idempotency-key'] = idem;
  if (accessToken) headers.authorization = `Bearer ${accessToken}`;
  return fetch(`${process.env.API_URL}/v1/${path}${req.nextUrl.search}`, { method: req.method, headers, body, cache: 'no-store', signal: AbortSignal.timeout(15000) });
}

async function handle(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const path = (await params).path.join('/');
  if (!process.env.API_URL || !allowedPath(path)) return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Not found' } }, { status: 404 });
  const jar = await cookies();
  const body = ['GET', 'HEAD'].includes(req.method) ? undefined : await req.text();

  if (path === 'auth/logout') {
    const rt = jar.get(RT)?.value;
    if (rt) await forward(req, path, JSON.stringify({ refreshToken: rt }), undefined).catch(() => undefined);
    const res = new NextResponse(null, { status: 204 });
    res.cookies.delete(AT);
    res.cookies.delete(RT);
    return res;
  }

  let at = jar.get(AT)?.value;
  let refreshed: { accessToken: string; refreshToken: string } | null = null;
  // shortcut: two requests refreshing at once can race on the rotated token and sign the customer out; move refresh to a single client-side lock if that shows up.
  let upstream = await forward(req, path, body, at);
  const rt = jar.get(RT)?.value;
  if (upstream.status === 401 && rt && !path.startsWith('auth/')) {
    const r = await fetch(`${process.env.API_URL}/v1/auth/refresh`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ refreshToken: rt }), cache: 'no-store' });
    if (r.ok) {
      refreshed = (await r.json()) as { accessToken: string; refreshToken: string };
      at = refreshed.accessToken;
      upstream = await forward(req, path, body, at);
    }
  }

  let text = await upstream.text();
  let session: { accessToken: string; refreshToken: string } | null = refreshed;
  if (path === 'auth/verify' && upstream.ok) {
    const s = JSON.parse(text) as { accessToken: string; refreshToken: string; customer: unknown };
    session = s;
    text = JSON.stringify({ customer: s.customer });
  }
  const res = new NextResponse(upstream.status === 204 ? null : text, { status: upstream.status, headers: { 'content-type': upstream.headers.get('content-type') ?? 'application/json' } });
  if (session) {
    res.cookies.set(AT, session.accessToken, { ...cookieOpts, maxAge: 15 * 60 });
    res.cookies.set(RT, session.refreshToken, { ...cookieOpts, maxAge: 60 * 60 * 24 * 30 });
  } else if (upstream.status === 401 && rt && !path.startsWith('auth/')) {
    // Refresh failed: the session is over.
    res.cookies.delete(AT);
    res.cookies.delete(RT);
  }
  return res;
}

export { handle as GET, handle as POST, handle as PATCH, handle as DELETE };
