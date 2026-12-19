# Runbooks

One section per alert in `ops/prometheus/alerts.yml`. Times are IST. The admin app's **Support (platform)** page needs a platform staff login. It has stuck orders, failed jobs and settlement reconciliation.

## PaymentSuccessLow

Fewer than 85% of online payments were captured in the last 10 minutes.

1. Check the [Razorpay status page](https://status.razorpay.com) and the dashboard's payments panel. A drop across all brands usually means the gateway or a payment method (UPI) is down.
2. If only one brand is affected, check that brand's gateway account in Razorpay: KYC, linked account status, and whether the account was suspended.
3. If the gateway is down for long, ask brands to switch customers to cash on delivery, and tell support.
4. No data is lost. Unpaid orders expire after the payment timeout. Payments that land late are reconciled or refunded automatically.

## OrderPastTimer

An open order has sat in one status longer than its expected time for 5 minutes. Examples: PLACED for over 5 minutes, or READY for over 45 minutes.

1. Open **Support → Stuck orders** to see the brand, outlet, status and how long the order has been stuck.
2. PLACED: the outlet hasn't accepted. Call the outlet manager, and check the console isn't offline (see OutletConsoleOffline).
3. RIDER_ASSIGNED or PICKED_UP: check the delivery partner's tracking. If the order was delivered, use **Force status → delivered**.
4. If the order can't be completed, use **Force status → cancelled** with a reason. Online payments are refunded automatically. Every override is audited.

## PartnerCircuitOpen

Five calls to a vendor failed within 30 seconds, so calls to that vendor pause for 60 seconds before one is let through to test it.

1. Check the vendor's status page or contact, and the worker logs for that vendor's `vendor call` lines.
2. For a delivery partner, new jobs go to the next partner and outlets see the own-rider fallback. Nothing needs doing unless every partner is open.
3. The breaker closes by itself on the first successful call. If it keeps reopening for more than 30 minutes, tell the affected brands.

## OutboxLag

The oldest unpublished domain event is more than 30 seconds old. Consoles stop updating and timers stop firing.

1. The worker is not running or not keeping up. Check the worker host: is the process up, and are there `worker loop error` lines in its log?
2. Restart the worker. It resumes from the outbox, so no events are lost.
3. If the worker is healthy but lagging, check Postgres CPU and slow queries.

## QueueJobAge

A job handler has work waiting for more than 2 minutes.

1. If every handler is late, treat it as OutboxLag: the worker is down.
2. If one handler is late (for example `delivery.book` or `notify.*`), that vendor is slow or failing. Check PartnerCircuitOpen and the worker log for that handler.
3. Jobs retry with backoff. Ones that use up their retries show under **Support → Failed jobs**.

## OutletConsoleOffline

An outlet that is open by its hours has had no console connected for 5 minutes. New orders may go unseen.

1. Call the outlet manager. The tablet may be off, offline or logged out.
2. Orders still alert the outlet by SMS and IVR call after 90 seconds (the accept alert).
3. If the outlet is actually closed, ask the manager to set the outlet to closed in the console or admin app, so customers can't order.

## DeadJobs

A job used up its retries.

1. Open **Support → Failed jobs**, read the last error, and fix the cause: vendor credentials, bad data, or a bug.
2. Press **Retry** to run the job again. Retries are idempotent.
3. Refund and booking jobs need attention the same day. Notification jobs can be left.

## MetricsScrapeDown

Grafana Cloud cannot read `/v1/metrics`, so every other alert is blind.

1. Open `https://<api host>/v1/health`. If it is down, the API is down; check Vercel deployments.
2. If health is fine, check the `METRICS_TOKEN` in Vercel matches the scrape job's bearer token. A 404 means the token is wrong or missing.

## Restore production data

1. **Recent mistake (inside the Neon restore window):** in the Neon console, create a branch from `main` at a time
   before the mistake, check the data there, then either copy the rows back or restore `main` to that time.
   Restoring `main` drops later writes, so stop the worker first and note the paid orders after that time.
2. **Older, or Neon unavailable:** download the newest *Backup production database* artifact, then:
   ```sh
   gpg --decrypt airtribe-<time>.dump.gpg > airtribe.dump     # asks for BACKUP_PASSPHRASE
   pg_restore --no-owner --clean --if-exists -d "<target owner url>" airtribe.dump
   ```
   Restore into a new Neon branch first and point a preview at it before touching `main`. After a restore into a
   new database, run the migrate workflow so `app_user` and `app_platform` get their passwords again.
3. Test this once a quarter on a scratch branch and record the time it took.
