import { OpenAPIRegistry, OpenApiGeneratorV31, type RouteConfig } from '@asteasolutions/zod-to-openapi';
import * as A from './auth.js';
import { ErrorBody } from './errors.js';
import * as T from './tenant.js';
import { z } from './zod.js';

const r = new OpenAPIRegistry();
r.registerComponent('securitySchemes', 'bearer', { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' });

const json = (schema: z.ZodTypeAny) => ({ content: { 'application/json': { schema } } });
const errors = { default: { description: 'Error', ...json(ErrorBody) } };
function path(method: RouteConfig['method'], p: string, opts: { summary: string; body?: z.ZodTypeAny; ok: z.ZodTypeAny | null; status?: number; auth?: boolean }) {
  r.registerPath({
    method,
    path: `/v1${p}`,
    summary: opts.summary,
    ...(opts.auth ? { security: [{ bearer: [] }] } : {}),
    request: opts.body ? { body: json(opts.body) } : undefined,
    responses: { [opts.status ?? 200]: opts.ok ? { description: 'OK', ...json(opts.ok) } : { description: 'No content' }, ...errors },
  });
}

path('post', '/auth/otp', { summary: 'Send a login OTP to a customer phone', body: A.OtpRequest, ok: A.OtpResponse });
path('post', '/auth/verify', { summary: 'Verify the OTP; creates the customer for this brand if new', body: A.OtpVerifyRequest, ok: A.CustomerSession });
path('post', '/auth/staff/login', { summary: 'Staff password step; sends an OTP to the staff phone', body: A.StaffLoginRequest, ok: A.StaffLoginResponse });
path('post', '/auth/staff/verify', { summary: 'Staff OTP step; returns tokens', body: A.StaffVerifyRequest, ok: A.StaffSession });
path('post', '/auth/refresh', { summary: 'Rotate a refresh token', body: A.RefreshRequest, ok: A.TokenPair });
path('post', '/auth/logout', { summary: 'Revoke a refresh token', body: A.LogoutRequest, ok: null, status: 204 });
path('get', '/store/brand', { summary: 'Public brand info for the host or X-Brand-Id', ok: T.PublicBrand });
path('get', '/admin/brand', { summary: 'Brand settings for brand staff', ok: T.AdminBrand, auth: true });
path('patch', '/admin/brand', { summary: 'Update theme and settings', body: T.PatchBrand, ok: T.AdminBrand, auth: true });
path('get', '/platform/brands', { summary: 'List brands', ok: z.object({ items: z.array(T.AdminBrand), nextCursor: z.string().nullable() }), auth: true });
path('post', '/platform/brands', { summary: 'Onboard a brand', body: T.CreateBrand, ok: T.AdminBrand, status: 201, auth: true });
path('put', '/platform/brands/{brandId}/status', { summary: 'Change brand status', body: T.SetBrandStatus, ok: T.AdminBrand, auth: true });
path('post', '/platform/brands/{brandId}/domains', { summary: 'Add a host for a brand', body: T.AddDomain, ok: z.object({ host: z.string(), brandId: z.string() }), status: 201, auth: true });
path('put', '/platform/brands/{brandId}/flags', { summary: 'Set feature flags', body: T.SetFlags, ok: T.SetFlags, auth: true });
path('get', '/health', { summary: 'Liveness', ok: z.object({ ok: z.boolean() }) });

const doc = new OpenApiGeneratorV31(r.definitions).generateDocument({
  openapi: '3.1.0',
  info: { title: 'Restaurant Airtribe API', version: '0.1.0' },
});
process.stdout.write(JSON.stringify(doc, null, 2) + '\n');
