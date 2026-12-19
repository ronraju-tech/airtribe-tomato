import createClient, { type ClientOptions } from 'openapi-fetch';
import type { paths } from './schema.js';

export type { paths } from './schema.js';

/** Typed REST client generated from packages/contracts/openapi.json. */
export const createApiClient = (opts: ClientOptions) => createClient<paths>(opts);
