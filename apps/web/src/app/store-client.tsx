'use client';
import Link from 'next/link';
import { useCart } from '../lib/cart';
import { quote, rupees, type CartLine } from '../lib/pricing';

export function AddButton({ item }: { item: Omit<CartLine, 'qty'> }) {
  const { lines, add, setQty } = useCart();
  const qty = lines.find((l) => l.itemId === item.itemId)?.qty ?? 0;
  if (!qty) return <button className="add" onClick={() => add(item)}>Add</button>;
  return <Stepper name={item.name} qty={qty} onChange={(q) => setQty(item.itemId, q)} />;
}

export function Stepper({ name, qty, onChange }: { name: string; qty: number; onChange: (q: number) => void }) {
  return (
    <span className="stepper">
      <button aria-label={`Remove one ${name}`} onClick={() => onChange(qty - 1)}>−</button>
      <span aria-live="polite">{qty}</span>
      <button aria-label={`Add one ${name}`} onClick={() => onChange(qty + 1)}>+</button>
    </span>
  );
}

export function CartPanel() {
  const { lines, setQty } = useCart();
  const q = quote(lines, 'delivery');
  return (
    <aside className="cart" aria-label="Cart">
      <h2>Your cart</h2>
      {!lines.length ? <p className="muted">Add something tasty from the menu.</p> : (
        <>
          <ul>
            {lines.map((l) => (
              <li key={l.itemId}>
                <span>{l.name}</span>
                <Stepper name={l.name} qty={l.qty} onChange={(n) => setQty(l.itemId, n)} />
                <span>{rupees(l.unitPricePaise * l.qty)}</span>
              </li>
            ))}
          </ul>
          <p className="row"><span>Subtotal</span><span>{rupees(q.subtotalPaise)}</span></p>
          <Link className="cta" href="/checkout">Checkout</Link>
        </>
      )}
    </aside>
  );
}
