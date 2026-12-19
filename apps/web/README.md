# Web store (`@airtribe/web`)

Next.js customer ordering site for every brand: brand header, menu, cart and checkout.

```sh
API_URL=http://localhost:3000 pnpm --filter @airtribe/web dev -- -p 3001
# open http://masala-zone.localhost:3001 so the API resolves the brand from the host
```

| Env | Meaning |
|---|---|
| `API_URL` | Backend base URL. Unset: demo brand and sample menu. |
| `STORE_BRAND_ID` | Sends `X-Brand-Id` instead of the visitor's host, for one-brand deploys such as `*.vercel.app`. |
| `STORE_OUTLET_ID` | Loads this outlet's live menu from `GET /v1/store/outlets/{id}/menu`. Unset: sample menu. |

Browser calls go through `/api/*` (`src/app/api/[...path]/route.ts`), which forwards only store and customer-login
routes to the API, adds the brand header, and keeps the customer's tokens in httpOnly cookies.

Checkout: phone OTP login, saved addresses (location from the browser or typed), the outlet that serves the address
(`POST /v1/store/serviceability`, takeaway uses `STORE_OUTLET_ID`), a real quote, then `POST /v1/store/orders` with an
Idempotency-Key. Online payment opens Razorpay Checkout when the API's provider is `razorpay`; on staging it is `fake`,
so use cash on delivery. The order page polls `GET /v1/store/orders/{id}` every 10 s.

Staging sign-in: phone `9000000000` takes the `DEMO_STAFF_OTP` code (only when that variable is set on the API).
Spice Route Kitchen on staging: `STORE_BRAND_ID=990fa874-b31b-5c8e-beac-21fa6923424e`,
`STORE_OUTLET_ID=9d424e40-6ee9-5e84-8fcf-f57232334ffa` (Indiranagar, delivers within 5 km of 12.9719, 77.6412).

Vercel: a project with root directory `apps/web`; `vercel.json` builds it from the monorepo root.
