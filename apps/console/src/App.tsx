import { StaffLogin } from '@airtribe/ui/login';
import { Button, Card, ErrorText, Field, Select, Shell, rupees } from '@airtribe/ui';
import type { Schemas } from '@airtribe/api-client';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { io } from 'socket.io-client';
import { api, getSession, message, onSession, refresh, setSession } from './api.js';
import { type Order, PREP_TIMES, REJECT_REASONS, actionsFor, endOfServiceDay, linkState, minutesAgo, needsOwnRider, readCache, writeCache } from './orders.js';

type Menu = Schemas['Menu'];
const BRAND_ROLES = ['platform_admin', 'brand_owner', 'brand_manager'];
// Rewrites don't carry WebSockets on Vercel, so the socket goes straight to the API origin.
const API_ORIGIN = (import.meta.env.VITE_API_ORIGIN as string | undefined) ?? location.origin;
const POLL_MS = 20_000; // fallback while realtime events depend on the worker

export function App() {
  const session = useSyncExternalStore(onSession, getSession);
  const [restoring, setRestoring] = useState(true);
  const [outletId, setOutletId] = useState<string | null>(null);
  const [outlets, setOutlets] = useState<Array<{ id: string; name: string }>>([]);
  const [tab, setTab] = useState(location.hash || '#/orders');
  useEffect(() => { void refresh().finally(() => setRestoring(false)); }, []);
  useEffect(() => { const f = () => setTab(location.hash || '#/orders'); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);

  useEffect(() => {
    if (!session) return;
    if (session.outletIds.length) { setOutletId((id) => id ?? session.outletIds[0]!); return; }
    if (session.roles.some((r) => BRAND_ROLES.includes(r))) {
      void api.GET('/v1/admin/outlets').then(({ data }) => {
        const list = data?.items.map((o) => ({ id: o.id, name: o.name })) ?? [];
        setOutlets(list);
        setOutletId((id) => id ?? list[0]?.id ?? null);
      });
    }
  }, [session]);

  if (restoring) return <p style={{ padding: '2rem' }}>Loading…</p>;
  if (!session) return <StaffLogin title="Outlet console" session={{ api, setSession }} />;

  const signOut = () => { void api.POST('/v1/auth/logout', { body: { refreshToken: session.refreshToken } }); setSession(null); };
  const nav = [{ href: '#/orders', label: 'Orders' }, { href: '#/stock', label: 'Stock' }];
  return (
    <Shell brand="Outlet console" nav={nav} current={tab} onSignOut={signOut}>
      {outlets.length > 1 && (
        <Select label="Outlet" value={outletId ?? ''} onChange={(e) => setOutletId(e.target.value)}>
          {outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </Select>
      )}
      {!outletId ? <p>Your account isn't linked to an outlet yet.</p>
        : tab.startsWith('#/stock') ? <Stock key={outletId} outletId={outletId} />
        : <Orders key={outletId} outletId={outletId} />}
    </Shell>
  );
}

function useMenu(outletId: string) {
  const [menu, setMenu] = useState<Menu | null>(null);
  const load = useCallback(async () => { const { data } = await api.GET('/v1/outlet/{outletId}/menu', { params: { path: { outletId } } }); if (data) setMenu(data); }, [outletId]);
  useEffect(() => { void load(); }, [load]);
  return { menu, load };
}

/** A two-tone beep every few seconds while any order waits to be accepted. Browsers need one tap before audio plays. */
function useAlarm(active: boolean, enabled: boolean) {
  const ctx = useRef<AudioContext | null>(null);
  useEffect(() => {
    if (!active || !enabled) return;
    ctx.current ??= new AudioContext();
    const ac = ctx.current;
    const beep = () => [880, 660].forEach((hz, i) => {
      const o = ac.createOscillator(); const g = ac.createGain();
      o.frequency.value = hz; g.gain.value = 0.3; o.connect(g).connect(ac.destination);
      o.start(ac.currentTime + i * 0.25); o.stop(ac.currentTime + i * 0.25 + 0.2);
    });
    beep();
    const t = setInterval(beep, 4000);
    return () => clearInterval(t);
  }, [active, enabled]);
}

function useOnline() {
  return useSyncExternalStore((cb) => { addEventListener('online', cb); addEventListener('offline', cb); return () => { removeEventListener('online', cb); removeEventListener('offline', cb); }; }, () => navigator.onLine);
}

function Orders({ outletId }: { outletId: string }) {
  const cached = useRef(readCache(outletId));
  const [orders, setOrders] = useState<Order[]>(cached.current?.orders ?? []);
  const [updatedAt, setUpdatedAt] = useState<string | null>(cached.current?.at ?? null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [socketUp, setSocketUp] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sound, setSound] = useState(false);
  const [, tick] = useState(0);
  const online = useOnline();
  const { menu, load: loadMenu } = useMenu(outletId);

  // REST is the truth and socket events are hints (LLD 5.2): every reconnect, return to the tab or network change reloads.
  const load = useCallback(async () => {
    const { data, error } = await api.GET('/v1/outlet/{outletId}/orders', { params: { path: { outletId } } }).catch(() => ({ data: undefined, error: undefined }));
    if (data) { setOrders(data.items); setError(null); setLoadFailed(false); const at = new Date().toISOString(); setUpdatedAt(at); writeCache(outletId, data.items, at); }
    else { setLoadFailed(true); if (error) setError(message(error)); }
  }, [outletId]);

  useEffect(() => {
    void load();
    const poll = setInterval(() => { void load(); tick((n) => n + 1); }, POLL_MS);
    const socket = io(API_ORIGIN, { path: '/rt', transports: ['websocket'], auth: (cb) => cb({ token: getSession()?.accessToken }) });
    socket.on('connect', () => { setSocketUp(true); socket.emit('join', { outletId }); void load(); void loadMenu(); });
    socket.on('disconnect', () => setSocketUp(false));
    socket.on('connect_error', () => { setSocketUp(false); void refresh(); }); // likely an expired token; the auth callback reads the new one on retry
    for (const ev of ['order.new', 'order.updated', 'order.cancelled', 'delivery.exhausted']) socket.on(ev, () => void load());
    socket.on('outlet.status', () => void loadMenu());
    const back = () => { if (document.visibilityState === 'visible') void load(); };
    const reconnect = () => { void load(); if (!socket.connected) socket.connect(); };
    document.addEventListener('visibilitychange', back);
    addEventListener('online', reconnect);
    return () => { clearInterval(poll); socket.close(); document.removeEventListener('visibilitychange', back); removeEventListener('online', reconnect); };
  }, [outletId, load, loadMenu]);

  const link = linkState({ online, socket: socketUp, lastLoadFailed: loadFailed });
  const offline = link === 'offline';
  const waiting = orders.some((o) => o.status === 'PLACED');
  useAlarm(waiting, sound);

  async function setStatus(status: 'open' | 'paused' | 'closed') {
    const pausedUntil = status === 'paused' ? new Date(Date.now() + 30 * 60_000).toISOString() : null;
    const { error } = await api.PUT('/v1/outlet/{outletId}/status', { params: { path: { outletId } }, body: { status, pausedUntil } });
    if (error) setError(message(error)); else void loadMenu();
  }

  const status = menu?.outletStatus;
  return (
    <>
      <div className="status-bar">
        {status && <span className={`badge ${status}`}>{status === 'open' ? 'Open' : status === 'paused' ? 'Paused' : 'Closed'}</span>}
        {status !== 'open' && <Button variant="secondary" disabled={offline} onClick={() => void setStatus('open')}>Open</Button>}
        {status === 'open' && <Button variant="secondary" disabled={offline} onClick={() => void setStatus('paused')}>Pause 30 min</Button>}
        {status !== 'closed' && <Button variant="danger" disabled={offline} onClick={() => void setStatus('closed')}>Close for today</Button>}
        {!sound && <Button onClick={() => setSound(true)}>Enable sound alerts</Button>}
      </div>
      {offline && (
        <p role="alert" className="banner offline">
          No connection. Orders below may be out of date{updatedAt ? ` (last updated ${new Date(updatedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })})` : ''}. Reconnecting…
        </p>
      )}
      {link === 'polling' && <p role="status" className="banner polling">Live updates paused. Checking for new orders every {POLL_MS / 1000} seconds.</p>}
      {!offline && <ErrorText error={error} />}
      {orders.filter(needsOwnRider).map((o) => (
        <p key={o.id} role="alert" className="banner">No delivery partner took order #{o.number}. Send your own rider from its card below.</p>
      ))}
      {orders.length === 0 ? <p>No open orders.</p> : (
        <div className="inbox">{orders.map((o) => <OrderCard key={o.id} order={o} outletId={outletId} onDone={load} offline={offline} />)}</div>
      )}
    </>
  );
}

function OrderCard({ order: o, outletId, onDone, offline }: { order: Order; outletId: string; onDone: () => Promise<void>; offline: boolean }) {
  const [prep, setPrep] = useState(15);
  const [reason, setReason] = useState<keyof typeof REJECT_REASONS | ''>('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [rider, setRider] = useState({ riderName: '', riderPhone: '+91' });
  const path = { outletId, orderId: o.id };

  async function act(run: () => Promise<{ error?: unknown }>) {
    setBusy(true);
    const { error } = await run().catch(() => ({ error: { error: { message: 'No connection. Try again when the console is back online.' } } }));
    setBusy(false);
    if (error) setError(message(error));
    await onDone(); // a version conflict means someone else moved it: reload either way
  }

  const actions = actionsFor(o);
  return (
    <article className={`order${o.status === 'PLACED' ? ' new' : ''}`}>
      <h3><span>#{o.number}</span><span>{rupees(o.totalPaise)}</span></h3>
      <p className="row">
        <span className="badge">{o.status.replace('_', ' ').toLowerCase()}</span>
        <span className="badge">{o.type}</span>
        <span className="badge">{o.paymentMethod === 'cod' ? 'Cash on delivery' : 'Paid online'}</span>
        <span>{minutesAgo(o.createdAt)} min ago</span>
      </p>
      <ul>{o.items.map((it, i) => <li key={i}>{it.qty} × {it.name}{it.modifiers.length > 0 && ` (${it.modifiers.join(', ')})`}</li>)}</ul>
      {o.customerNote && <p className="note">{o.customerNote}</p>}
      {o.delivery && o.delivery.status !== 'cancelled' && o.delivery.status !== 'failed' && (
        <p>Rider: {o.delivery.riderName ? `${o.delivery.riderName} ${o.delivery.riderPhoneMasked ?? ''}` : 'looking for a rider'}{o.delivery.partner === 'own' ? ' (own rider)' : ''}</p>
      )}
      {o.prepTimeMin && o.acceptedAt && <p>Prep {o.prepTimeMin} min, accepted {minutesAgo(o.acceptedAt)} min ago</p>}
      <ErrorText error={error} />
      {actions.includes('accept') && (
        <div className="row">
          <Select label="Prep time" value={prep} onChange={(e) => setPrep(Number(e.target.value))}>
            {PREP_TIMES.map((m) => <option key={m} value={m}>{m} min</option>)}
          </Select>
          <Button disabled={busy || offline} onClick={() => void act(() => api.POST('/v1/outlet/{outletId}/orders/{orderId}/accept', { params: { path }, body: { prepTimeMin: prep, version: o.version } }))}>Accept</Button>
        </div>
      )}
      {actions.includes('reject') && (
        <div className="row">
          <Select label="Reject reason" value={reason} onChange={(e) => setReason(e.target.value as typeof reason)}>
            <option value="">Choose…</option>
            {Object.entries(REJECT_REASONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <Button variant="danger" disabled={busy || offline || !reason} onClick={() => reason && void act(() => api.POST('/v1/outlet/{outletId}/orders/{orderId}/reject', { params: { path }, body: { reason, version: o.version } }))}>Reject</Button>
        </div>
      )}
      {actions.includes('ready') && <Button disabled={busy || offline} onClick={() => void act(() => api.POST('/v1/outlet/{outletId}/orders/{orderId}/ready', { params: { path }, body: { version: o.version } }))}>Mark ready</Button>}
      {actions.includes('handover') && <Button disabled={busy || offline} onClick={() => void act(() => api.POST('/v1/outlet/{outletId}/orders/{orderId}/handover', { params: { path }, body: { version: o.version } }))}>Handed over</Button>}
      {actions.includes('delivered') && <Button disabled={busy || offline} onClick={() => void act(() => api.POST('/v1/outlet/{outletId}/orders/{orderId}/delivered', { params: { path }, body: { version: o.version } }))}>Delivered</Button>}
      {actions.includes('own-rider') && (
        <form className="row" onSubmit={(e) => { e.preventDefault(); void act(() => api.POST('/v1/outlet/{outletId}/orders/{orderId}/own-rider', { params: { path }, body: rider })); }}>
          <Field label="Own rider name" value={rider.riderName} onChange={(e) => setRider({ ...rider, riderName: e.target.value })} required />
          <Field label="Rider phone" type="tel" value={rider.riderPhone} onChange={(e) => setRider({ ...rider, riderPhone: e.target.value })} pattern="\+91[6-9][0-9]{9}" required />
          <Button variant="secondary" disabled={busy || offline}>Send own rider</Button>
        </form>
      )}
    </article>
  );
}

function Stock({ outletId }: { outletId: string }) {
  const { menu, load } = useMenu(outletId);
  const [error, setError] = useState<string | null>(null);

  async function toggle(kind: 'items' | 'modifiers', id: string, inStock: boolean) {
    const until = inStock ? endOfServiceDay() : null;
    const body = kind === 'items' ? { items: [{ itemId: id, outOfStockUntil: until }] } : { modifiers: [{ modifierId: id, outOfStockUntil: until }] };
    const { error } = await api.PATCH('/v1/outlet/{outletId}/stock', { params: { path: { outletId } }, body });
    if (error) setError(message(error)); else void load();
  }

  if (!menu) return <p>Loading…</p>;
  const label = (inStock: boolean) => (inStock ? 'Mark out of stock today' : 'Back in stock');
  return (
    <>
      <ErrorText error={error} />
      {menu.categories.map((c) => (
        <Card key={c.id ?? c.name} title={c.name}>
          <ul className="stock">
            {c.items.map((it) => (
              <li key={it.id}>
                <span>{it.name}{!it.inStock && ' (out of stock)'}</span>
                <Button variant={it.inStock ? 'secondary' : 'primary'} onClick={() => void toggle('items', it.id, it.inStock)}>{label(it.inStock)}</Button>
              </li>
            ))}
            {[...new Map(c.items.flatMap((it) => it.modifierGroups.flatMap((g) => g.modifiers)).map((m) => [m.id, m])).values()].map((m) => (
              <li key={m.id}>
                <span>Add-on: {m.name}{!m.inStock && ' (out of stock)'}</span>
                <Button variant={m.inStock ? 'secondary' : 'primary'} onClick={() => void toggle('modifiers', m.id, m.inStock)}>{label(m.inStock)}</Button>
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </>
  );
}
