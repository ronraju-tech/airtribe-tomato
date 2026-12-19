import { OpenAPIRegistry, OpenApiGeneratorV31, type RouteConfig } from '@asteasolutions/zod-to-openapi';
import * as A from './auth.js';
import * as K from './console.js';
import * as C from './catalogue.js';
import * as D from './delivery.js';
import * as CP from './coupons.js';
import * as CM from './campaigns.js';
import * as RP from './reports.js';
import * as PL from './platform.js';
import * as S from './staff.js';
import * as M from './me.js';
import * as O from './outlets.js';
import * as R from './orders.js';
import * as Q from './quotes.js';
import { Page } from './common.js';
import { ErrorBody } from './errors.js';
import * as T from './tenant.js';
import { z } from './zod.js';

const r = new OpenAPIRegistry();
r.registerComponent('securitySchemes', 'bearer', { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' });

const json = (schema: z.ZodTypeAny) => ({ content: { 'application/json': { schema } } });
const errors = { default: { description: 'Error', ...json(ErrorBody) } };
function path(method: RouteConfig['method'], p: string, opts: { summary: string; body?: z.ZodTypeAny; query?: z.ZodObject; ok: z.ZodTypeAny | null | 'pdf' | 'text'; status?: number; auth?: boolean }) {
  r.registerPath({
    method,
    path: `/v1${p}`,
    summary: opts.summary,
    ...(opts.auth ? { security: [{ bearer: [] }] } : {}),
    request: {
      ...(opts.body ? { body: json(opts.body) } : {}),
      ...(opts.query ? { query: opts.query } : {}),
      // {somethingId} path parameters are uuids, except job ids; others ({action}) are plain strings.
      ...(p.includes('{') ? { params: z.object(Object.fromEntries([...p.matchAll(/\{(\w+)\}/g)].map((m) => [m[1]!, m[1]!.endsWith('Id') && m[1] !== 'jobId' ? z.uuid() : z.string()]))) } : {}),
    },
    responses: {
      [opts.status ?? 200]: opts.ok === 'pdf' ? { description: 'PDF', content: { 'application/pdf': { schema: { type: 'string', format: 'binary' } } } }
        : opts.ok === 'text' ? { description: 'Text', content: { 'text/plain': { schema: { type: 'string' } } } }
        : opts.ok ? { description: 'OK', ...json(opts.ok) } : { description: 'No content' },
      ...errors,
    },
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
path('get', '/platform/fake-3pl/jobs', { summary: 'Fake 3PL jobs, newest first', ok: z.object({ items: z.array(D.FakeDeliveryJob) }), auth: true });
path('post', '/platform/fake-3pl/jobs/{partnerJobId}/{action}', { summary: 'Move a fake 3PL job: assign, arrive, pickup, deliver or fail', body: D.DriveFakeJob, ok: D.FakeDeliveryJob, auth: true });
path('put', '/platform/brands/{brandId}/flags', { summary: 'Set feature flags', body: T.SetFlags, ok: T.SetFlags, auth: true });
path('get', '/metrics', { summary: 'Prometheus metrics; needs the METRICS_TOKEN bearer token', ok: 'text', auth: true });
path('get', '/platform/stuck-orders', { summary: 'Open orders past their expected time, across brands', ok: z.object({ items: z.array(PL.StuckOrder) }), auth: true });
path('post', '/platform/orders/{orderId}/force-status', { summary: 'Support override with a reason; audited', body: PL.ForceStatusRequest, ok: z.object({ status: z.string() }), auth: true });
path('post', '/platform/impersonate', { summary: 'A 30 minute brand manager token for support; audited', body: PL.ImpersonateRequest, ok: PL.ImpersonationToken, auth: true });
path('get', '/platform/dead-jobs', { summary: 'Jobs that used up their retries', ok: z.object({ items: z.array(PL.DeadJob) }), auth: true });
path('post', '/platform/dead-jobs/{jobId}/replay', { summary: 'Run a dead job again; audited', ok: null, status: 204, auth: true });
path('get', '/platform/reconciliation', { summary: 'Gateway settlements for an IST day matched against our payments', query: PL.ReconciliationQuery, ok: PL.Reconciliation, auth: true });
path('get', '/admin/outlets', { summary: 'List outlets', ok: Page(O.Outlet), auth: true });
path('post', '/admin/outlets', { summary: 'Create an outlet', body: O.OutletInput, ok: O.Outlet, status: 201, auth: true });
path('patch', '/admin/outlets/{outletId}', { summary: 'Update an outlet', body: O.OutletPatch, ok: O.Outlet, auth: true });
path('put', '/admin/outlets/{outletId}/hours', { summary: 'Replace opening hours (IST)', body: O.OutletHours, ok: O.OutletHours, auth: true });
path('get', '/admin/outlets/{outletId}/zones', { summary: 'List delivery zones', ok: Page(O.Zone), auth: true });
path('post', '/admin/outlets/{outletId}/zones', { summary: 'Add a delivery zone', body: O.ZoneInput, ok: O.Zone, status: 201, auth: true });
path('delete', '/admin/outlets/{outletId}/zones/{zoneId}', { summary: 'Delete a delivery zone', ok: null, status: 204, auth: true });
path('put', '/admin/outlets/{outletId}/items/{itemId}', { summary: 'Set an outlet price override or hide an item', body: C.OutletItemOverride, ok: C.OutletItemOverride, auth: true });
path('get', '/admin/categories', { summary: 'List categories', ok: Page(C.Category), auth: true });
path('post', '/admin/categories', { summary: 'Create a category', body: C.CategoryInput, ok: C.Category, status: 201, auth: true });
path('patch', '/admin/categories/{categoryId}', { summary: 'Update a category', body: C.CategoryPatch, ok: C.Category, auth: true });
path('delete', '/admin/categories/{categoryId}', { summary: 'Archive a category', ok: null, status: 204, auth: true });
path('get', '/admin/coupons', { summary: 'List coupons (archived ones left out)', ok: Page(CP.Coupon), auth: true });
path('post', '/admin/coupons', { summary: 'Create a coupon', body: CP.CouponInput, ok: CP.Coupon, status: 201, auth: true });
path('patch', '/admin/coupons/{couponId}', { summary: 'Edit, pause or resume a coupon', body: CP.CouponPatch, ok: CP.Coupon, auth: true });
path('delete', '/admin/coupons/{couponId}', { summary: 'Archive a coupon', ok: null, status: 204, auth: true });
path('get', '/admin/coupons/{couponId}/stats', { summary: 'Coupon uses and discount given', ok: CP.CouponStats, auth: true });
// The refines live on ReportQuery; the spec shows its plain fields.
const RQ = z.object({ from: z.string(), to: z.string(), outletId: z.uuid().optional(), format: z.enum(['json', 'csv']).optional() });
path('get', '/admin/reports/sales', { summary: 'Orders and sales per outlet per IST day; format=csv returns text/csv', query: RQ, ok: RP.SalesReport, auth: true });
path('get', '/admin/reports/hourly', { summary: 'Orders and sales per IST hour; format=csv returns text/csv', query: RQ, ok: RP.HourlyReport, auth: true });
path('get', '/admin/reports/items', { summary: 'Items sold in completed orders; format=csv returns text/csv', query: RQ, ok: RP.ItemsReport, auth: true });
path('get', '/admin/reports/coupons', { summary: 'Redemptions and discount per coupon; format=csv returns text/csv', query: RQ, ok: RP.CouponsReport, auth: true });
path('get', '/admin/reports/delivery', { summary: 'Delivery jobs per partner with assign and drop times; format=csv returns text/csv', query: RQ, ok: RP.DeliveryReport, auth: true });
path('get', '/admin/reports/repeat', { summary: 'New and repeat customers per month; format=csv returns text/csv', query: RQ, ok: RP.RepeatReport, auth: true });
path('get', '/admin/segments', { summary: 'List customer segments', ok: Page(CM.Segment), auth: true });
path('post', '/admin/segments', { summary: 'Create a segment', body: CM.SegmentInput, ok: CM.Segment, status: 201, auth: true });
path('put', '/admin/segments/{segmentId}', { summary: 'Replace a segment', body: CM.SegmentInput, ok: CM.Segment, auth: true });
path('delete', '/admin/segments/{segmentId}', { summary: 'Delete a segment no campaign uses', ok: null, status: 204, auth: true });
path('get', '/admin/segments/{segmentId}/preview', { summary: 'How many customers the segment reaches now', ok: CM.SegmentPreview, auth: true });
path('get', '/admin/campaigns', { summary: 'List campaigns', ok: Page(CM.Campaign), auth: true });
path('post', '/admin/campaigns', { summary: 'Create a draft campaign', body: CM.CampaignInput, ok: CM.Campaign, status: 201, auth: true });
path('get', '/admin/campaigns/{campaignId}', { summary: 'A campaign with live delivery stats', ok: CM.Campaign, auth: true });
path('patch', '/admin/campaigns/{campaignId}', { summary: 'Edit a draft campaign', body: CM.CampaignPatch, ok: CM.Campaign, auth: true });
path('delete', '/admin/campaigns/{campaignId}', { summary: 'Delete a draft campaign', ok: null, status: 204, auth: true });
path('post', '/admin/campaigns/{campaignId}/schedule', { summary: 'Schedule a draft; sends inside 9 AM to 9 PM IST only', body: CM.CampaignSchedule, ok: CM.Campaign, auth: true });
path('post', '/admin/campaigns/{campaignId}/cancel', { summary: 'Cancel a scheduled or sending campaign', ok: CM.Campaign, auth: true });
path('get', '/admin/staff', { summary: 'Staff with a role in this brand', ok: Page(S.StaffMember), auth: true });
path('post', '/admin/staff', { summary: 'Add a staff member with roles in this brand', body: S.StaffInput, ok: S.StaffMember, status: 201, auth: true });
path('put', '/admin/staff/{staffId}/roles', { summary: 'Replace a staff member\'s roles in this brand; empty removes them from the brand', body: S.StaffRolesUpdate, ok: S.StaffMember, auth: true });
path('get', '/admin/items', { summary: 'List items', ok: Page(C.Item), auth: true });
path('post', '/admin/items', { summary: 'Create an item', body: C.ItemInput, ok: C.Item, status: 201, auth: true });
path('patch', '/admin/items/{itemId}', { summary: 'Update an item', body: C.ItemPatch, ok: C.Item, auth: true });
path('delete', '/admin/items/{itemId}', { summary: 'Archive an item', ok: null, status: 204, auth: true });
path('post', '/admin/items/{itemId}/photo-upload', { summary: 'Get a client token to upload an item photo to Vercel Blob', body: C.PhotoUploadRequest, ok: C.PhotoUpload, auth: true });
path('put', '/admin/items/{itemId}/photo', { summary: 'Save (or clear) the uploaded photo URL on an item', body: C.SetPhoto, ok: C.Item, auth: true });
path('put', '/admin/items/{itemId}/modifier-groups', { summary: 'Set the modifier groups of an item, in order', body: C.ItemModifierGroups, ok: C.ItemModifierGroups, auth: true });
path('get', '/admin/modifier-groups', { summary: 'List modifier groups', ok: Page(C.ModifierGroup), auth: true });
path('post', '/admin/modifier-groups', { summary: 'Create a modifier group', body: C.ModifierGroupInput, ok: C.ModifierGroup, status: 201, auth: true });
path('post', '/admin/modifiers', { summary: 'Create a modifier', body: C.ModifierInput, ok: C.Modifier, status: 201, auth: true });
path('put', '/outlet/{outletId}/status', { summary: 'Open, pause or close an outlet', body: O.OutletStatusInput, ok: O.Outlet, auth: true });
path('get', '/outlet/{outletId}/menu', { summary: 'Outlet menu with stock flags, for the console', ok: C.Menu, auth: true });
path('patch', '/outlet/{outletId}/stock', { summary: 'Mark items and modifiers out of stock or back in stock', body: C.StockUpdate, ok: C.StockUpdate, auth: true });
path('get', '/outlet/{outletId}/orders', { summary: 'Console inbox: paid orders not yet finished, newest first', ok: Page(K.ConsoleOrder), auth: true });
path('get', '/outlet/{outletId}/orders/{orderId}', { summary: 'Order detail for the console', ok: K.ConsoleOrderDetail, auth: true });
path('post', '/outlet/{outletId}/orders/{orderId}/accept', { summary: 'Accept with a prep time', body: K.AcceptRequest, ok: K.ConsoleOrder, auth: true });
path('post', '/outlet/{outletId}/orders/{orderId}/reject', { summary: 'Reject with a reason; a paid order is refunded', body: K.RejectRequest, ok: K.ConsoleOrder, auth: true });
path('post', '/outlet/{outletId}/orders/{orderId}/ready', { summary: 'Mark ready for pickup', body: K.VersionRequest, ok: K.ConsoleOrder, auth: true });
path('post', '/outlet/{outletId}/orders/{orderId}/handover', { summary: 'Takeaway collected, or own-rider delivery picked up', body: K.VersionRequest, ok: K.ConsoleOrder, auth: true });
path('post', '/outlet/{outletId}/orders/{orderId}/own-rider', { summary: 'Switch delivery to the brand\'s own rider; cancels any 3PL job', body: D.OwnRiderRequest, ok: D.OrderDelivery, auth: true });
path('post', '/outlet/{outletId}/orders/{orderId}/delivered', { summary: 'Own-rider delivery confirmed', body: K.VersionRequest, ok: K.ConsoleOrder, auth: true });
path('get', '/outlet/{outletId}/summary', { summary: "Today's orders and sales (IST); ?date=YYYY-MM-DD for another day", ok: K.OutletSummary, auth: true });
path('post', '/store/serviceability', { summary: 'Find the outlet that delivers to a location, with fee and ETA', body: O.ServiceabilityRequest, ok: O.Serviceability });
path('get', '/store/outlets/{outletId}/menu', { summary: 'Outlet menu; supports If-None-Match', ok: C.Menu });
path('post', '/store/quotes', { summary: 'Price a cart; returns a quote signed for 10 minutes', body: Q.QuoteRequest, ok: Q.Quote, auth: true });
path('post', '/store/orders', { summary: 'Place an order from a signed quote; needs an Idempotency-Key header', body: R.PlaceOrderRequest, ok: R.PlacedOrder, status: 201, auth: true });
path('get', '/store/orders/{orderId}', { summary: 'The signed-in customer\'s order with lines and status timeline', ok: R.StoreOrder, auth: true });
path('get', '/store/orders/{orderId}/invoice', { summary: 'GST invoice PDF for a delivered or completed order', ok: 'pdf', auth: true });
path('get', '/outlet/{outletId}/orders/{orderId}/invoice', { summary: 'GST invoice PDF, for reprints', ok: 'pdf', auth: true });
path('get', '/store/me/orders', { summary: 'The signed-in customer\'s orders, newest first', query: z.object({ cursor: z.string().optional() }), ok: Page(R.OrderSummary), auth: true });
path('post', '/store/orders/{orderId}/reorder', { summary: 'Cart from a past order, minus items no longer available', ok: R.ReorderCart, auth: true });
path('post', '/store/orders/{orderId}/rating', { summary: 'Rate a delivered or collected order, once', body: R.RatingRequest, ok: null, status: 204, auth: true });
path('post', '/store/orders/{orderId}/payment/verify', { summary: 'Checkout success callback; places the order before the webhook arrives', body: R.PaymentVerifyRequest, ok: R.OrderStatusResponse, auth: true });
path('post', '/hooks/razorpay', { summary: 'Razorpay webhook (X-Razorpay-Signature over the raw body)', ok: z.object({ ok: z.boolean() }) });
path('post', '/hooks/sms', { summary: 'SMS delivery receipt (X-Webhook-Secret header)', body: z.object({ messageId: z.string(), status: z.enum(['delivered', 'failed']) }), ok: null, status: 204 });
path('get', '/store/me', { summary: 'The signed-in customer', ok: A.Customer, auth: true });
path('patch', '/store/me', { summary: 'Update name, email or marketing consent', body: M.MePatch, ok: A.Customer, auth: true });
path('post', '/store/me/devices', { summary: 'Register a push token for the signed-in customer', body: M.DeviceRegistration, ok: null, status: 204, auth: true });
path('get', '/store/me/addresses', { summary: 'Saved addresses', ok: Page(M.Address), auth: true });
path('post', '/store/me/addresses', { summary: 'Save an address', body: M.AddressInput, ok: M.Address, status: 201, auth: true });
path('patch', '/store/me/addresses/{addressId}', { summary: 'Edit a saved address', body: M.AddressPatch, ok: M.Address, auth: true });
path('delete', '/store/me/addresses/{addressId}', { summary: 'Delete a saved address', ok: null, status: 204, auth: true });
path('post', '/store/me/data-requests', { summary: 'DPDP: export my data, or delete my account (anonymised; orders kept for tax)', body: M.DataRequest, ok: M.DataRequestResult, auth: true });
path('get', '/health', { summary: 'Liveness', ok: z.object({ ok: z.boolean() }) });

const doc = new OpenApiGeneratorV31(r.definitions).generateDocument({
  openapi: '3.1.0',
  info: { title: 'Restaurant Airtribe API', version: '0.1.0' },
});
process.stdout.write(JSON.stringify(doc, null, 2) + '\n');
