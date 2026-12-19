# Load test (T51)

`orders-and-menu.js` runs two scenarios together for 30 minutes:

- **Menu reads:** 3,000 a second. Half of them send `If-None-Match`, the way apps revalidate a cached menu.
- **Orders:** 300 a minute. Each one is a quote and then a COD takeaway order, placed as the demo customer.

Targets are p95 under 200 ms for menu reads, 500 ms for quotes and 800 ms for placing an order, with fewer than 1% failed checks. These are placeholders; replace them with the HLD's numbers if they differ. k6 exits non-zero when a target is missed.

## Before you run it

- **Only run it on staging.** It creates thousands of real orders on the outlet it targets.
- On the target API, set `STORE_RATE_LIMIT` to `1000000` for the run. Store routes are limited to 120 a minute per IP by default, and k6 sends everything from one machine. Remove the variable afterwards.
- `DEMO_STAFF_OTP` must be set on the API. The demo customer `+919000000000` signs in with it.
- The outlet must be open for the whole run. Pick an outlet and an in-stock item without required options.

## Run

From GitHub: **Actions → Load test → Run workflow**. Enter the API URL, brand id and outlet id. The OTP comes from the `DEMO_OTP` repository secret.

Locally, with [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) installed:

```sh
BASE_URL=https://staging-api.example BRAND_ID=<uuid> OUTLET_ID=<uuid> DEMO_OTP=<otp> \
  k6 run --no-usage-report load/orders-and-menu.js
```

For a dry run, set `SCALE=0.1 DURATION=1m`: 10% of the rate for one minute.

## Clean up

Each order carries the note `k6 load test`. These are takeaway COD orders, so they have no payments or delivery jobs. To remove them from staging, connect as the migration user and run:

```sql
begin;
create temp table k6 as select id from orders.orders where customer_note = 'k6 load test';
delete from orders.invoices where order_id in (select id from k6);
delete from orders.order_events where order_id in (select id from k6);
delete from orders.order_items where order_id in (select id from k6);
delete from orders.orders where id in (select id from k6);
commit;
```
