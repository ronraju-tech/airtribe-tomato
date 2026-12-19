import { inject } from 'vitest';

Object.assign(process.env, inject('env'));
// Fake Blob store token: client tokens are signed locally, nothing is uploaded in tests.
process.env.BLOB_READ_WRITE_TOKEN ??= 'vercel_blob_rw_teststore_secret';
// Fixed staff OTP for the seeded demo accounts only (see demo-seed.test.ts).
process.env.DEMO_STAFF_OTP ??= '246810';
// Scrape token for /v1/metrics (see metrics.test.ts).
process.env.METRICS_TOKEN ??= 'test-metrics-token-0123456789';
