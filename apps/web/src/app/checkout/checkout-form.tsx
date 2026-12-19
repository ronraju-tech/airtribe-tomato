'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { useCart } from '../../lib/cart';
import { quote, rupees } from '../../lib/pricing';

export type PlacedOrder = {
  number: string; placedAt: string; name: string; phone: string; type: 'delivery' | 'pickup'; address: string; note: string;
  paymentMethod: 'cod' | 'online'; lines: ReturnType<typeof useCart>['lines']; totals: ReturnType<typeof quote>;
};

export function CheckoutForm({ codEnabled, prefix }: { codEnabled: boolean; prefix: string }) {
  const { lines, clear } = useCart();
  const router = useRouter();
  const [type, setType] = useState<'delivery' | 'pickup'>('delivery');
  const totals = quote(lines, type);

  if (!lines.length) return <p className="panel">Your cart is empty. <Link href="/">Back to the menu</Link></p>;

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    // shortcut: order kept in this browser only, replace with POST /v1/store/orders (+ Razorpay Checkout for online) when the orders module ships (T20).
    const order: PlacedOrder = {
      number: `${prefix}-${Math.floor(100000 + Math.random() * 900000)}`, placedAt: new Date().toISOString(),
      name: String(f.get('name')), phone: String(f.get('phone')), type, address: String(f.get('address') ?? ''), note: String(f.get('note') ?? ''),
      paymentMethod: f.get('payment') === 'online' ? 'online' : 'cod', lines, totals,
    };
    localStorage.setItem(`airtribe.order.${order.number}`, JSON.stringify(order));
    clear();
    router.push(`/order/${order.number}`);
  }

  return (
    <form className="checkout panel" onSubmit={submit}>
      <h1>Checkout</h1>
      <fieldset>
        <legend>How do you want it?</legend>
        <label><input type="radio" name="type" checked={type === 'delivery'} onChange={() => setType('delivery')} /> Delivery</label>
        <label><input type="radio" name="type" checked={type === 'pickup'} onChange={() => setType('pickup')} /> Pickup</label>
      </fieldset>
      <label>Name<input name="name" required autoComplete="name" maxLength={80} /></label>
      <label>Mobile number<input name="phone" required type="tel" inputMode="numeric" pattern="[6-9][0-9]{9}" title="10 digit Indian mobile number" autoComplete="tel-national" /></label>
      {type === 'delivery' && <label>Delivery address<textarea name="address" required rows={3} maxLength={500} autoComplete="street-address" /></label>}
      <label>Note for the kitchen (optional)<input name="note" maxLength={200} placeholder="Less spicy" /></label>
      <fieldset>
        <legend>Payment</legend>
        {codEnabled && <label><input type="radio" name="payment" value="cod" defaultChecked /> Cash on delivery</label>}
        <label><input type="radio" name="payment" value="online" defaultChecked={!codEnabled} /> Pay online (simulated in this preview)</label>
      </fieldset>
      <dl className="totals">
        <dt>Subtotal</dt><dd>{rupees(totals.subtotalPaise)}</dd>
        <dt>Packaging</dt><dd>{rupees(totals.packagingPaise)}</dd>
        {type === 'delivery' && <><dt>Delivery fee</dt><dd>{rupees(totals.deliveryFeePaise)}</dd></>}
        <dt>GST (5%)</dt><dd>{rupees(totals.taxPaise)}</dd>
        <dt className="total">Total</dt><dd className="total">{rupees(totals.totalPaise)}</dd>
      </dl>
      <button className="cta" type="submit">Place order · {rupees(totals.totalPaise)}</button>
    </form>
  );
}
