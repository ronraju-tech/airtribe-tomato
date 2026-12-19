// k6 load test (LLD 10, T51): 300 orders a minute and 3,000 menu reads a second for 30 minutes.
// Run against staging, never production: it places real COD takeaway orders as the demo customer.
// See load/README.md for the variables and how to read the result.
/* global __ENV, __ITER, crypto */
import http from 'k6/http';
import { check, fail } from 'k6';

const BASE = __ENV.BASE_URL || 'http://localhost:3000';
const BRAND = __ENV.BRAND_ID;
const OUTLET = __ENV.OUTLET_ID;
const OTP = __ENV.DEMO_OTP;
const DURATION = __ENV.DURATION || '30m';
const SCALE = Number(__ENV.SCALE || 1); // 0.1 for a quick dry run
if (!BRAND || !OUTLET || !OTP) fail('Set BRAND_ID, OUTLET_ID and DEMO_OTP');

const brandHeaders = { 'X-Brand-Id': BRAND, 'Content-Type': 'application/json' };
const rate = (n) => Math.max(1, Math.round(n * SCALE));

export const options = {
  scenarios: {
    menu: { executor: 'constant-arrival-rate', exec: 'menu', rate: rate(3000), timeUnit: '1s', duration: DURATION, preAllocatedVUs: rate(300), maxVUs: rate(1500) },
    orders: { executor: 'constant-arrival-rate', exec: 'order', rate: rate(300), timeUnit: '1m', duration: DURATION, preAllocatedVUs: 10, maxVUs: 100 },
  },
  // shortcut: p95 targets are placeholders until checked against the HLD's numbers.
  thresholds: {
    'http_req_duration{name:menu}': ['p(95)<200'],
    'http_req_duration{name:quote}': ['p(95)<500'],
    'http_req_duration{name:place}': ['p(95)<800'],
    'checks{name:menu}': ['rate>0.99'],
    'checks{name:order}': ['rate>0.99'],
  },
};

/** Signs in the demo customer and finds an in-stock item without required options. */
export function setup() {
  const otp = http.post(`${BASE}/v1/auth/otp`, JSON.stringify({ phone: '+919000000000' }), { headers: brandHeaders });
  if (otp.status !== 200) fail(`OTP request returned ${otp.status}`);
  const session = http.post(`${BASE}/v1/auth/verify`, JSON.stringify({ requestId: otp.json('requestId'), otp: OTP, deviceId: 'k6' }), { headers: brandHeaders });
  if (session.status !== 200) fail(`OTP verify returned ${session.status}`);
  const menu = http.get(`${BASE}/v1/store/outlets/${OUTLET}/menu`, { headers: brandHeaders });
  if (menu.status !== 200) fail(`Menu returned ${menu.status}`);
  const item = menu.json('categories').flatMap((c) => c.items).find((i) => i.inStock && i.modifierGroups.every((g) => g.minSelect === 0));
  if (!item) fail('No in-stock item without required options on this outlet');
  return { token: session.json('accessToken'), itemId: item.id, etag: menu.headers.Etag || menu.headers.ETag };
}

// Half the readers have the menu cached and revalidate, as apps do after the first load.
export function menu(data) {
  const headers = __ITER % 2 && data.etag ? { ...brandHeaders, 'If-None-Match': data.etag } : brandHeaders;
  const r = http.get(`${BASE}/v1/store/outlets/${OUTLET}/menu`, { headers, tags: { name: 'menu' } });
  check(r, { 'menu ok': (x) => x.status === 200 || x.status === 304 }, { name: 'menu' });
}

export function order(data) {
  const headers = { ...brandHeaders, Authorization: `Bearer ${data.token}` };
  const q = http.post(`${BASE}/v1/store/quotes`, JSON.stringify({ outletId: OUTLET, type: 'takeaway', items: [{ itemId: data.itemId, qty: 1 }] }), { headers, tags: { name: 'quote' } });
  if (!check(q, { 'quote ok': (x) => x.status === 200 }, { name: 'order' })) return;
  const p = http.post(`${BASE}/v1/store/orders`, JSON.stringify({ quoteId: q.json('quoteId'), signature: q.json('signature'), paymentMethod: 'cod', customerNote: 'k6 load test' }),
    { headers: { ...headers, 'Idempotency-Key': crypto.randomUUID() }, tags: { name: 'place' } });
  check(p, { 'order placed': (x) => x.status === 201 }, { name: 'order' });
}
