# Monitoring (T53)

- `GET /v1/metrics` on the API serves Prometheus text. It is computed from Postgres and Redis at scrape time, so it is correct on Vercel's serverless instances. It answers 404 unless the request carries `Authorization: Bearer $METRICS_TOKEN`.
- `prometheus/alerts.yml` holds the on-call alerts from LLD 8.6. `prometheus/alerts.test.yml` tests each one, and the "Alert rules" workflow runs those tests when the rules change.
- `grafana/overview.json` is the dashboard.
- `../docs/runbooks.md` has one section per alert.

## Set up Grafana Cloud

1. Generate a token (`openssl rand -hex 32`) and add it as `METRICS_TOKEN` in the API's Vercel environment variables. Do the same on the worker host.
2. In Grafana Cloud, go to **Connections → Add new connection → Metrics Endpoint**:
   - URL `https://<api host>/v1/metrics`
   - Scrape interval 1 minute
   - Authentication: Bearer, with the token
   - Job name `airtribe-api`
3. Go to **Alerting → Alert rules → Import** (Prometheus format) and upload `prometheus/alerts.yml`. Route `severity=page` to on-call (SMS or phone) and `severity=ticket` to email.
4. Go to **Dashboards → New → Import** and upload `grafana/overview.json`. Pick the Grafana Cloud Prometheus data source.

## What is not covered yet

- **HTTP rate, errors and p95 per route:** use Vercel's Observability tab. In-process histograms are unreliable on serverless.
- **`rider_assign_seconds`:** delivery jobs don't record an assigned time yet.
- **SMS to the outlet manager when a console is offline:** this needs a DLT-registered template.
- **Circuit breaker state:** it is mirrored to Redis by whichever process opens the breaker, so the API's metrics can see breakers opened in the worker.
