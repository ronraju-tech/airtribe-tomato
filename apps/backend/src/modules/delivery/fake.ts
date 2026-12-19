import { v7 as uuidv7 } from 'uuid';
import { DomainError, redis } from '../platform/platform.public.js';
import type { DeliveryProvider, DeliveryRequest, DeliveryStatus, DeliveryUpdate } from './ports.js';

/** The fake partner's own view of a job, kept in Redis so the API and the worker see the same state. */
export type FakeJob = {
  partnerJobId: string;
  clientRef: string;
  status: 'requested' | DeliveryStatus;
  pickup: { name: string; lat: number; lng: number };
  drop: { address: string; lat: number; lng: number };
  codAmountPaise: number;
  reason: string | null;
  createdAt: string;
  updatedAt: string;
};
export type FakeAction = 'assign' | 'arrive' | 'pickup' | 'deliver' | 'fail';

const KEY = (id: string) => `fake3pl:job:${id}`;
const INDEX = 'fake3pl:jobs';
const TTL_S = 2 * 86_400;
const FEE_PAISE = 4000;

/** Which partner statuses each driver action may start from. */
const MOVES: Record<FakeAction, { from: FakeJob['status'][]; to: DeliveryStatus }> = {
  assign: { from: ['requested'], to: 'assigned' },
  arrive: { from: ['assigned'], to: 'arrived_pickup' },
  pickup: { from: ['assigned', 'arrived_pickup'], to: 'picked_up' },
  deliver: { from: ['picked_up'], to: 'delivered' },
  fail: { from: ['requested', 'assigned', 'arrived_pickup', 'picked_up'], to: 'failed' },
};

async function load(id: string): Promise<FakeJob> {
  const raw = await redis().get(KEY(id));
  if (!raw) throw new DomainError('NOT_FOUND', 'No such fake delivery job');
  return JSON.parse(raw) as FakeJob;
}
async function save(j: FakeJob) {
  await redis().multi().set(KEY(j.partnerJobId), JSON.stringify(j), 'EX', TTL_S).zadd(INDEX, Date.parse(j.createdAt), j.partnerJobId)
    .zremrangebyscore(INDEX, 0, Date.now() - TTL_S * 1000).exec();
}

/** Where the rider is, by status: at the outlet, halfway, then at the door. */
function location(j: FakeJob) {
  if (j.status === 'picked_up') return { lat: (j.pickup.lat + j.drop.lat) / 2, lng: (j.pickup.lng + j.drop.lng) / 2 };
  if (j.status === 'delivered') return { lat: j.drop.lat, lng: j.drop.lng };
  return { lat: j.pickup.lat, lng: j.pickup.lng };
}

/**
 * Stands in for a 3PL (LLD 8: local runs, staging demos, end-to-end tests). Nothing moves on its own: the platform
 * admin drives each job with `drive`, and the booking job sees the change on its next poll.
 */
export class FakeDelivery implements DeliveryProvider {
  readonly key: string = 'fake';

  async quote() {
    return { feePaise: FEE_PAISE, pickupEtaMin: 10 };
  }

  async createJob(i: DeliveryRequest & { clientRef: string }) {
    const now = new Date().toISOString();
    const j: FakeJob = {
      partnerJobId: `fake_${uuidv7().replaceAll('-', '')}`, clientRef: i.clientRef, status: 'requested',
      pickup: { name: i.pickup.name, lat: i.pickup.lat, lng: i.pickup.lng }, drop: { address: i.drop.address, lat: i.drop.lat, lng: i.drop.lng },
      codAmountPaise: i.codAmountPaise, reason: null, createdAt: now, updatedAt: now,
    };
    await save(j);
    return { partnerJobId: j.partnerJobId, feePaise: FEE_PAISE };
  }

  async cancelJob(partnerJobId: string, reason: string) {
    const j = await load(partnerJobId);
    if (j.status === 'delivered' || j.status === 'cancelled') return;
    await save({ ...j, status: 'cancelled', reason, updatedAt: new Date().toISOString() });
  }

  async getStatus(partnerJobId: string): Promise<DeliveryUpdate | null> {
    const j = await load(partnerJobId);
    if (j.status === 'requested') return null;
    return {
      status: j.status,
      rider: j.status === 'failed' || j.status === 'cancelled' ? undefined : { name: 'Test Rider', phoneMasked: '+91XXXXXX0000' },
      location: location(j),
      reason: j.reason ?? undefined,
      at: new Date(j.updatedAt),
    };
  }

  /** The fake never sends webhooks. */
  verifyWebhook() {
    return false;
  }
  parseWebhook(): never {
    throw new Error('the fake 3PL sends no webhooks');
  }

  async drive(partnerJobId: string, action: FakeAction, reason?: string): Promise<FakeJob> {
    const j = await load(partnerJobId);
    const move = MOVES[action];
    if (!move.from.includes(j.status)) throw new DomainError('INVALID_TRANSITION', `Cannot ${action} a ${j.status} job`);
    const next: FakeJob = { ...j, status: move.to, reason: action === 'fail' ? (reason ?? 'Rider unavailable') : j.reason, updatedAt: new Date().toISOString() };
    await save(next);
    return next;
  }

  async list(limit = 50): Promise<FakeJob[]> {
    const ids = await redis().zrevrange(INDEX, 0, limit - 1);
    if (!ids.length) return [];
    const raws = await redis().mget(ids.map(KEY));
    return raws.filter((r): r is string => !!r).map((r) => JSON.parse(r) as FakeJob);
  }
}
