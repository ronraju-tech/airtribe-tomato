import type { Server as HttpServer } from 'node:http';
import type { AccessClaims } from '@airtribe/contracts';
import { createAdapter } from '@socket.io/redis-adapter';
import { Emitter } from '@socket.io/redis-emitter';
import type { Redis } from 'ioredis';
import { Server, type Socket } from 'socket.io';
import { verifyAccess } from '../identity/identity.public.js';
import { orderOwner } from '../orders/orders.public.js';
import { getOutlet, OUTLET_ROLES } from '../outlets/outlets.public.js';
import { DomainError, redis, withBrand } from '../platform/platform.public.js';

/*
 * Real-time hints (LLD 4.8): Socket.IO at /rt, WebSocket transport only (Vercel Functions WebSockets), a Redis
 * adapter so any instance or the worker can reach any room. Events carry ids and status only; REST is the truth,
 * and clients refetch on reconnect (connections end at the function's max duration).
 */
let io: Server | undefined;
let clients: Redis[] = [];
let emitter: Emitter | undefined;

const OUTLET_ONLY = new Set(['outlet_manager', 'outlet_staff']);
const VIEWERS = new Set<string>([...OUTLET_ROLES, 'platform_support']);

/** Checks a join request and returns the room name, or throws a DomainError. */
export async function authorizeRoom(c: AccessClaims, msg: { outletId?: unknown; orderId?: unknown }): Promise<string> {
  if (!c.bid) throw new DomainError('FORBIDDEN', 'Brand token required');
  if (typeof msg.outletId === 'string' && c.typ === 'staff') {
    if (!c.roles.some((r) => VIEWERS.has(r))) throw new DomainError('FORBIDDEN', 'Missing role');
    if (c.roles.every((r) => OUTLET_ONLY.has(r)) && !c.oids.includes(msg.outletId)) throw new DomainError('OUTLET_SCOPE');
    await withBrand(c.bid, () => getOutlet(msg.outletId as string));
    return `outlet:${msg.outletId}`;
  }
  if (typeof msg.orderId === 'string' && c.typ === 'customer') {
    const o = await withBrand(c.bid, () => orderOwner(msg.orderId as string));
    if (o?.customerId !== c.sub) throw new DomainError('NOT_FOUND', 'Order not found');
    return `order:${msg.orderId}`;
  }
  throw new DomainError('VALIDATION_FAILED', 'Join with outletId (staff) or orderId (customer)');
}

/** Redis sorted set outletId -> last time a console was connected (ms), for the console-offline alert (LLD 8.6). */
export const CONSOLE_SEEN_KEY = 'console:seen';
const seen = (outletId: string) => redis().zadd(CONSOLE_SEEN_KEY, Date.now(), outletId).catch(() => 0);

function watchConsole(socket: Socket, outletId: string) {
  void seen(outletId);
  const t = setInterval(() => void seen(outletId), 60_000);
  socket.once('disconnect', () => { clearInterval(t); void seen(outletId); });
}

export function attachRealtime(server: HttpServer) {
  clients = [redis().duplicate(), redis().duplicate()];
  io = new Server(server, { path: '/rt', transports: ['websocket'], serveClient: false, cors: { origin: true }, adapter: createAdapter(clients[0]!, clients[1]!) });
  io.use((socket, next) => {
    verifyAccess(String(socket.handshake.auth?.token ?? '')).then((claims) => { socket.data.claims = claims; next(); }, () => next(new Error('UNAUTHENTICATED')));
  });
  io.on('connection', (socket) => {
    socket.on('join', async (msg: { outletId?: string; orderId?: string }, ack?: (r: unknown) => void) => {
      try {
        const room = await authorizeRoom(socket.data.claims as AccessClaims, msg ?? {});
        await socket.join(room);
        if (room.startsWith('outlet:')) watchConsole(socket, room.slice(7));
        ack?.({ ok: true, room });
      } catch (e) {
        ack?.({ ok: false, error: e instanceof DomainError ? e.code : 'INTERNAL' });
      }
    });
  });
  return io;
}

export async function closeRealtime() {
  await io?.close();
  await Promise.all(clients.map((c) => c.quit().catch(() => undefined)));
  io = undefined;
  clients = [];
}

/** Sends to a room from any process (API instance or worker) through Redis. */
export function publish(room: string, event: string, data: Record<string, unknown>) {
  (emitter ??= new Emitter(redis())).to(room).emit(event, data);
}
export const resetEmitter = () => { emitter = undefined; };

/** WebSocket clients on this process. */
export const wsConnections = () => io?.engine.clientsCount ?? 0;
