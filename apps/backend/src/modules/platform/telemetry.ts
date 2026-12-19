import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { NodeSDK } from '@opentelemetry/sdk-node';
import * as Sentry from '@sentry/node';

/** Import first in every entry point. Both are off unless their env vars are set. */
if (process.env.OTEL_EXPORTER_OTLP_ENDPOINT) {
  new NodeSDK({ serviceName: `airtribe-${process.env.MODE ?? 'api'}`, instrumentations: [getNodeAutoInstrumentations()] }).start();
}
if (process.env.SENTRY_DSN) {
  Sentry.init({ dsn: process.env.SENTRY_DSN, environment: process.env.NODE_ENV, tracesSampleRate: 0 });
}
