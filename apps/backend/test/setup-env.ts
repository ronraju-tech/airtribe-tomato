import { inject } from 'vitest';

Object.assign(process.env, inject('env'));
// Fake Blob store token: client tokens are signed locally, nothing is uploaded in tests.
process.env.BLOB_READ_WRITE_TOKEN ??= 'vercel_blob_rw_teststore_secret';
