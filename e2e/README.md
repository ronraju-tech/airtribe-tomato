# End-to-end tests (T55)

**Playwright** (`e2e/tests`) drives the real apps against a migrated, demo-seeded API:

- `order-flow.spec.ts`: a customer orders takeaway on the web store, the outlet manager accepts it, marks it ready and hands it over in the console, and the customer's order page follows along.
- `admin.spec.ts`: a brand owner opens Reports, and a platform admin opens the Support tools.

The "E2E" workflow runs them on every PR and push to main. To run them locally, start the API with `DEMO_STAFF_OTP`, then:

- the web store with `API_URL`, `STORE_BRAND_ID` and `STORE_OUTLET_ID`, on port 3001
- the console on port 5175
- the admin app on port 5174

```sh
SEED_STAFF_PASSWORD=<demo staff password> DEMO_OTP=<otp> pnpm --filter @airtribe/e2e e2e
```

**Maestro** (`apps/mobile/.maestro/order-flow.yaml`) covers the same order in the Expo app. It needs a device or emulator with a dev build, so it is not in CI yet:

```sh
maestro test apps/mobile/.maestro/order-flow.yaml -e OTP=<otp>
```
