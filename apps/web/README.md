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

Still simulated (marked in the code with `shortcut:`): pricing is done in the browser instead of `POST /v1/store/quotes`,
and placing an order stores it in the browser instead of calling `POST /v1/store/orders` and Razorpay. There is no
login, location step or modifier picker yet.

Vercel: a project with root directory `apps/web`; `vercel.json` builds it from the monorepo root.
