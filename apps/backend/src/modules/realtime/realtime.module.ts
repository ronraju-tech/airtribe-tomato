import { Module, type OnApplicationShutdown } from '@nestjs/common';
import { subscribe } from '../platform/platform.public.js';
import { closeRealtime, publish } from './realtime.js';

type OrderEvent = { orderId: string; outletId: string; to: string };
const OUTLET_EVENT: Record<string, string> = {
  'order.placed': 'order.new',
  'order.cancelled': 'order.cancelled', 'order.rejected': 'order.cancelled',
  ...Object.fromEntries(['order.accepted', 'order.rider_assigned', 'order.ready', 'order.picked_up', 'order.delivered', 'order.completed'].map((t) => [t, 'order.updated'])),
};
for (const [type, outletEvent] of Object.entries(OUTLET_EVENT)) {
  subscribe<OrderEvent>(type, `realtime:${type}`, async ({ payload: p }) => {
    publish(`outlet:${p.outletId}`, outletEvent, { orderId: p.orderId, status: p.to });
    publish(`order:${p.orderId}`, 'order.status', { orderId: p.orderId, status: p.to });
  });
}
subscribe<{ outletIds: string[]; status: string }>('outlet.status_changed', 'realtime:outlet.status', async ({ payload: p }) => {
  for (const id of p.outletIds) publish(`outlet:${id}`, 'outlet.status', { outletId: id, status: p.status });
});
subscribe<{ outletIds: string[] }>('stock.changed', 'realtime:stock.changed', async ({ payload: p }) => {
  for (const id of p.outletIds) publish(`outlet:${id}`, 'stock.changed', { outletId: id });
});
// Rider status and position for the customer's tracking view (LLD 4.8). shortcut: one message per poll (30 s), so no throttle yet.
subscribe<{ orderId: string }>('delivery.update', 'realtime:delivery.update', async ({ payload: p }) => {
  publish(`order:${p.orderId}`, 'delivery.update', p);
});
// The console's red banner: no partner left, use your own rider (LLD 5.4).
subscribe<{ orderId: string; outletId: string }>('delivery.exhausted', 'realtime:delivery.exhausted', async ({ payload: p }) => {
  publish(`outlet:${p.outletId}`, 'delivery.exhausted', { orderId: p.orderId });
});

@Module({})
export class RealtimeModule implements OnApplicationShutdown {
  async onApplicationShutdown() {
    await closeRealtime();
  }
}
