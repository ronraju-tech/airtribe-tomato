'use client';
import type { Address, Customer, PlacedOrder, Quote } from '@airtribe/contracts';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../../lib/api';
import { useCart } from '../../lib/cart';
import { rupees } from '../../lib/pricing';
import { AddressPicker } from './address';
import { Login } from './login';
import { payOnline } from './razorpay';

/** What the order page shows until GET /v1/store/orders/{id} answers. */
export type OrderSnapshot = { order: PlacedOrder; quote: Quote; type: 'delivery' | 'takeaway'; paymentMethod: 'cod' | 'online' };

const MESSAGES: Record<string, string> = {
  NOT_SERVICEABLE: "Sorry, we don't deliver to this address yet. Try another address or takeaway.",
  OUTLET_CLOSED: 'The restaurant is closed right now.',
  ITEM_OUT_OF_STOCK: 'Something in your cart just sold out. Please remove it and try again.',
  BELOW_MIN_ORDER: 'Your order is below the minimum for delivery. Add a little more.',
};
const explain = (e: unknown) => (e instanceof ApiError && MESSAGES[e.code]) || (e as Error).message;

export function CheckoutForm({ brandName, codEnabled, takeawayOutletId }: { brandName: string; codEnabled: boolean; takeawayOutletId: string }) {
  const { lines, clear } = useCart();
  const router = useRouter();
  const [me, setMe] = useState<Customer | null | undefined>(undefined);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [addressId, setAddressId] = useState<string | null>(null);
  const [type, setType] = useState<'delivery' | 'takeaway'>('delivery');
  const [quote, setQuote] = useState<Quote | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [payment, setPayment] = useState<'cod' | 'online'>(codEnabled ? 'cod' : 'online');
  const [note, setNote] = useState('');
  const [placing, setPlacing] = useState(false);
  // One key per quote: a retry of the same quote is the same order, never a second one.
  const idempotencyKey = useMemo(() => (quote ? crypto.randomUUID() : ''), [quote]);

  useEffect(() => { api<Customer>('store/me').then(setMe, () => setMe(null)); }, []);
  useEffect(() => {
    if (!me) return;
    api<{ items: Address[] }>('store/me/addresses').then(({ items: a }) => { setAddresses(a); setAddressId((cur) => cur ?? a[0]?.id ?? null); }, (e) => setProblem(explain(e)));
  }, [me]);

  const address = addresses.find((a) => a.id === addressId);
  const cartKey = JSON.stringify(lines.map((l) => [l.itemId, l.qty, l.modifierIds]));
  useEffect(() => {
    if (!me || !lines.length || (type === 'delivery' && !address)) { setQuote(null); return; }
    let stale = false;
    setProblem(null);
    (async () => {
      const outletId = type === 'takeaway' ? takeawayOutletId : (await api<{ outletId: string }>('store/serviceability', { body: address!.location })).outletId;
      const q = await api<Quote>('store/quotes', { body: { outletId, type, addressId: type === 'delivery' ? address!.id : undefined, items: lines.map((l) => ({ itemId: l.itemId, qty: l.qty, modifierIds: l.modifierIds })) } });
      if (!stale) setQuote(q);
    })().catch((e) => { if (!stale) { setQuote(null); setProblem(explain(e)); } });
    return () => { stale = true; };
  }, [me, type, address?.id, cartKey, takeawayOutletId]); // cartKey stands for lines

  async function place() {
    if (!quote) return;
    setPlacing(true);
    setProblem(null);
    try {
      if (new Date(quote.expiresAt) < new Date()) throw new ApiError(409, 'QUOTE_EXPIRED', 'Prices were refreshed. Please check the total and place the order again.');
      const order = await api<PlacedOrder>('store/orders', { body: { quoteId: quote.quoteId, signature: quote.signature, paymentMethod: payment, customerNote: note.trim() || undefined }, idempotencyKey });
      sessionStorage.setItem(`airtribe.order.${order.orderId}`, JSON.stringify({ order, quote, type, paymentMethod: payment } satisfies OrderSnapshot));
      if (order.payment?.provider === 'razorpay') await payOnline(order, { brandName, phone: me!.phone });
      clear();
      router.push(`/order/${order.orderId}`);
    } catch (e) {
      if (e instanceof ApiError && (e.code === 'QUOTE_EXPIRED' || e.code === 'QUOTE_CHANGED')) setQuote(null);
      setProblem(explain(e));
      setPlacing(false);
    }
  }

  if (!lines.length) return <p className="panel">Your cart is empty. <Link href="/">Back to the menu</Link></p>;
  if (me === undefined) return <p className="panel muted">Loading…</p>;

  return (
    <div className="checkout panel">
      <h1>Checkout</h1>
      {!me ? <Login onDone={setMe} /> : (
        <>
          <p className="muted">Signed in as {me.phone}. <button type="button" className="link" onClick={() => api('auth/logout', { method: 'POST' }).then(() => setMe(null))}>Sign out</button></p>
          <fieldset>
            <legend>How do you want it?</legend>
            <label><input type="radio" name="type" checked={type === 'delivery'} onChange={() => setType('delivery')} /> Delivery</label>
            <label><input type="radio" name="type" checked={type === 'takeaway'} onChange={() => setType('takeaway')} /> Takeaway</label>
          </fieldset>
          {type === 'delivery' && <AddressPicker addresses={addresses} selected={addressId} onSelect={setAddressId} onAdded={(a) => { setAddresses((x) => [...x, a]); setAddressId(a.id); }} />}
          <label>Note for the kitchen (optional)<input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Less spicy" /></label>
          <fieldset>
            <legend>Payment</legend>
            {codEnabled && <label><input type="radio" name="payment" checked={payment === 'cod'} onChange={() => setPayment('cod')} /> Cash on delivery</label>}
            <label><input type="radio" name="payment" checked={payment === 'online'} onChange={() => setPayment('online')} /> Pay online</label>
          </fieldset>
          {quote && (
            <dl className="totals">
              {quote.lines.map((l, i) => <div key={i} className="contents"><dt>{l.qty} × {l.name}</dt><dd>{rupees(l.lineTotalPaise)}</dd></div>)}
              <dt>Subtotal</dt><dd>{rupees(quote.subtotalPaise)}</dd>
              {quote.discountPaise > 0 && <><dt>Discount</dt><dd>−{rupees(quote.discountPaise)}</dd></>}
              {quote.packagingPaise > 0 && <><dt>Packaging</dt><dd>{rupees(quote.packagingPaise)}</dd></>}
              {type === 'delivery' && <><dt>Delivery fee</dt><dd>{quote.deliveryFeePaise ? rupees(quote.deliveryFeePaise) : 'Free'}</dd></>}
              <dt>Taxes</dt><dd>{rupees(quote.taxPaise)}</dd>
              <dt className="total">Total</dt><dd className="total">{rupees(quote.totalPaise)}</dd>
              {quote.etaMin && <><dt className="muted">Ready in about</dt><dd className="muted">{quote.etaMin} min</dd></>}
            </dl>
          )}
          {problem && <p className="error" role="alert">{problem}</p>}
          <button className="cta" disabled={!quote || placing} onClick={place}>{placing ? 'Placing order…' : quote ? `Place order · ${rupees(quote.totalPaise)}` : 'Working out your total…'}</button>
        </>
      )}
    </div>
  );
}
