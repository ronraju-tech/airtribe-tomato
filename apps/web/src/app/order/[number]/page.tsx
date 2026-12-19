'use client';
import Link from 'next/link';
import { use, useEffect, useState } from 'react';
import { rupees } from '../../../lib/pricing';
import type { PlacedOrder } from '../../checkout/checkout-form';

export default function OrderPage({ params }: { params: Promise<{ number: string }> }) {
  const { number } = use(params);
  const [order, setOrder] = useState<PlacedOrder | null | undefined>(undefined);
  useEffect(() => {
    try { setOrder(JSON.parse(localStorage.getItem(`airtribe.order.${number}`) ?? 'null')); } catch { setOrder(null); }
  }, [number]);

  if (order === undefined) return null;
  if (!order) return <p className="panel">We could not find order {number} in this browser. <Link href="/">Back to the menu</Link></p>;
  return (
    <section className="panel">
      <h1>Order placed</h1>
      <p>Thanks, {order.name}. Your order <strong>{order.number}</strong> is with the kitchen.</p>
      <p className="muted">{order.type === 'delivery' ? `Delivering to ${order.address}` : 'Ready for pickup in about 20 minutes'} · {order.paymentMethod === 'cod' ? 'Cash on delivery' : 'Paid online'}</p>
      <ul className="lines">{order.lines.map((l) => <li key={l.itemId}><span>{l.qty} × {l.name}</span><span>{rupees(l.unitPricePaise * l.qty)}</span></li>)}</ul>
      <p className="row total"><span>Total</span><span>{rupees(order.totals.totalPaise)}</span></p>
      <Link className="cta" href="/">Order something else</Link>
    </section>
  );
}
