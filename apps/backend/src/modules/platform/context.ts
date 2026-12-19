import { AsyncLocalStorage } from 'node:async_hooks';
import type { AccessClaims } from '@airtribe/contracts';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

export type RequestContext = {
  traceId: string;
  brandId: string | null;
  auth?: AccessClaims;
  /** The request transaction, opened by DbContextInterceptor. */
  tx?: NodePgDatabase;
  /** Work to run once the transaction commits. */
  afterCommit: Array<() => void | Promise<void>>;
};

export const als = new AsyncLocalStorage<RequestContext>();
export const ctx = (): RequestContext | undefined => als.getStore();
