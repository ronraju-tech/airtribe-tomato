/** Outbox event envelope (LLD 8.1). */
export type DomainEvent<T extends string = string, P = unknown> = {
  id: string;
  type: T;
  brandId: string | null;
  aggregateId: string;
  occurredAt: string;
  traceId: string;
  payload: P;
  version: 1;
};
