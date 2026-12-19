'use client';
import Link from 'next/link';
import { use, useEffect, useState } from 'react';
import { api, ApiError } from '../../../lib/api';
import { rupees } from '../../../lib/pricing';
import type { OrderSnapshot } from '../../checkout/checkout-form';

const STATUS: Record<string, string> = {
  PENDING_PAYMENT: 'Waiting for payment',
  PLACED: 'Sent to the restaurant',
  ACCEPTED: 'The restaurant is preparing it',
  READY: 'Ready',
  PICKED_UP: 'On the way',
  OUT_FOR_DELIVERY: 'On the way',
  DELIVERED: 'Delivered',
  COMPLETED: 'Completed',
  REJECTED: 'The restaurant could not take this order',
  CANCELLED: 'Cancelled',
};
const FINAL = ['DELIVERED', 'COMPLETED', 'REJECTED', 'CANCELLED'];
const RIDER: Record<string, string> = {
  requested: 'Finding a rider', assigned: 'Rider assigned', arrived_pickup: 'Rider is at the restaurant', picked_up: 'Rider is on the way',
  delivered: 'Delivered', cancelled: 'Delivery cancelled', failed: 'Delivery could not be completed',
};
/** GET /v1/store/orders/{id} `delivery`: null until a rider is booked. */
type Delivery = {
  partner: string; status: string; riderName: string | null; riderPhoneMasked: string | null;
  trackingUrl: string | null; etaDropAt: string | null; location: { lat: number; lng: number; at: string } | null;
} | null;
const safeUrl = (u: string | null) => (u && /^https:\/\//.test(u) ? u : null);

export default function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [snap, setSnap] = useState<OrderSnapshot | null | undefined>(undefined);
  const [status, setStatus] = useState<string | null>(null);
  const [delivery, setDelivery] = useState<Delivery>(null);

  useEffect(() => {
    try { setSnap(JSON.parse(sessionStorage.getItem(`airtribe.order.${id}`) ?? 'null')); } catch { setSnap(null); }
  }, [id]);
  useEffect(() => {
    // shortcut: polls every 10 s; switch to the /rt Socket.IO channel once it is proven on the API host.
    let timer: ReturnType<typeof setTimeout>;
    let done = false;
    const tick = async () => {
      try {
        const o = await api<{ status: string; delivery?: Delivery }>(`store/orders/${id}`);
        setStatus(o.status);
        setDelivery(o.delivery ?? null);
        if (FINAL.includes(o.status)) return;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return;
      }
      if (!done) timer = setTimeout(tick, 10000);
    };
    tick();
    return () => { done = true; clearTimeout(timer); };
  }, [id]);

  if (snap === undefined) return null;
  const current = status ?? snap?.order.status ?? null;
  return (
    <section className="panel">
      <h1>{snap ? `Order ${snap.order.number}` : 'Your order'}</h1>
      {current && <p className="status" aria-live="polite"><strong>{STATUS[current] ?? current}</strong></p>}
      {delivery && (
        <div className="rider" aria-live="polite">
          <p><strong>{RIDER[delivery.status] ?? delivery.status}</strong>{delivery.etaDropAt ? ` · arriving around ${new Date(delivery.etaDropAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}` : ''}</p>
          {delivery.riderName && <p>{delivery.riderName}{delivery.riderPhoneMasked ? ` · ${delivery.riderPhoneMasked}` : ''}{delivery.partner === 'own' ? " · the restaurant's own rider" : ''}</p>}
          <p>
            {delivery.location && <a href={`https://www.google.com/maps?q=${delivery.location.lat},${delivery.location.lng}`} target="_blank" rel="noopener noreferrer">See the rider on a map</a>}
            {delivery.location && safeUrl(delivery.trackingUrl) && ' · '}
            {safeUrl(delivery.trackingUrl) && <a href={safeUrl(delivery.trackingUrl)!} target="_blank" rel="noopener noreferrer">Live tracking</a>}
          </p>
        </div>
      )}
      {current === 'PENDING_PAYMENT' && <p className="muted">Online payment was not completed. On this preview, payments are not connected yet, so choose cash on delivery to try a full order.</p>}
      {snap && (
        <>
          <p className="muted">{snap.type === 'delivery' ? 'Delivery' : 'Takeaway'} · {snap.paymentMethod === 'cod' ? 'Cash on delivery' : 'Online payment'}{snap.quote.etaMin ? ` · about ${snap.quote.etaMin} min` : ''}</p>
          <ul className="lines">{snap.quote.lines.map((l, i) => <li key={i}><span>{l.qty} × {l.name}</span><span>{rupees(l.lineTotalPaise)}</span></li>)}</ul>
          <p className="row total"><span>Total</span><span>{rupees(snap.quote.totalPaise)}</span></p>
        </>
      )}
      {!snap && !current && <p>We could not load this order here.</p>}
      <Link className="cta" href="/">Order something else</Link>
    </section>
  );
}
