import createClient, { type ClientOptions } from 'openapi-fetch';
import type { paths } from './schema.js';

export type { components, paths } from './schema.js';
/** Response and request shapes as the API documents them. */
export type Schemas = import('./schema.js').components['schemas'];

/** Typed REST client generated from packages/contracts/openapi.json. */
export const createApiClient = (opts: ClientOptions) => createClient<paths>(opts);
