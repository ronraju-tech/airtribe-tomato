'use client';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { useCart } from '../lib/cart';
import type { MenuItem } from '../lib/menu';
import { choiceProblem, lineKey, rupees } from '../lib/pricing';

export function AddButton({ item }: { item: MenuItem }) {
  const { lines, add, setQty } = useCart();
  const dialog = useRef<HTMLDialogElement>(null);
  if (item.modifierGroups.length) {
    return (
      <>
        <button className="add" onClick={() => dialog.current?.showModal()}>Add</button>
        <dialog ref={dialog} className="picker" aria-label={`Customise ${item.name}`}>
          <Picker item={item} onDone={() => dialog.current?.close()} />
        </dialog>
      </>
    );
  }
  const key = lineKey(item.id, []);
  const qty = lines.find((l) => l.key === key)?.qty ?? 0;
  if (!qty) return <button className="add" onClick={() => add({ key, itemId: item.id, name: item.name, modifierIds: [], modifierNames: [], unitPricePaise: item.pricePaise })}>Add</button>;
  return <Stepper name={item.name} qty={qty} onChange={(q) => setQty(key, q)} />;
}

function Picker({ item, onDone }: { item: MenuItem; onDone: () => void }) {
  const { add } = useCart();
  const [chosen, setChosen] = useState<string[]>([]);
  const [tried, setTried] = useState(false);
  const mods = item.modifierGroups.flatMap((g) => g.modifiers);
  const problem = choiceProblem(item.modifierGroups, chosen);
  const price = item.pricePaise + mods.filter((m) => chosen.includes(m.id)).reduce((s, m) => s + m.pricePaise, 0);

  function toggle(groupMax: number, groupIds: string[], id: string) {
    if (groupMax === 1) setChosen((c) => [...c.filter((x) => !groupIds.includes(x)), id]);
    else setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  }
  function confirm() {
    setTried(true);
    if (problem) return;
    add({ key: lineKey(item.id, chosen), itemId: item.id, name: item.name, modifierIds: chosen, modifierNames: mods.filter((m) => chosen.includes(m.id)).map((m) => m.name), unitPricePaise: price });
    setChosen([]);
    setTried(false);
    onDone();
  }

  return (
    <form method="dialog" onSubmit={(e) => { e.preventDefault(); confirm(); }}>
      <h2>{item.name}</h2>
      {item.modifierGroups.map((g) => (
        <fieldset key={g.id}>
          <legend>{g.name} <span className="muted">{g.minSelect ? 'required' : 'optional'}{g.maxSelect > 1 ? `, up to ${g.maxSelect}` : ''}</span></legend>
          {g.modifiers.map((m) => (
            <label key={m.id}>
              <input type={g.maxSelect === 1 ? 'radio' : 'checkbox'} name={g.id} disabled={!m.inStock} checked={chosen.includes(m.id)}
                onChange={() => toggle(g.maxSelect, g.modifiers.map((x) => x.id), m.id)} />
              {m.name}{m.pricePaise ? ` +${rupees(m.pricePaise)}` : ''}{m.inStock ? '' : ' (sold out)'}
            </label>
          ))}
        </fieldset>
      ))}
      {tried && problem && <p className="error" role="alert">{problem}</p>}
      <div className="picker-actions">
        <button type="button" className="link" onClick={onDone}>Cancel</button>
        <button type="submit" className="cta">Add · {rupees(price)}</button>
      </div>
    </form>
  );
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

export function CartPanel({ ordering }: { ordering: boolean }) {
  const { lines, setQty } = useCart();
  const subtotal = lines.reduce((s, l) => s + l.unitPricePaise * l.qty, 0);
  return (
    <aside className="cart" aria-label="Cart">
      <h2>Your cart</h2>
      {!lines.length ? <p className="muted">Add something tasty from the menu.</p> : (
        <>
          <ul>
            {lines.map((l) => (
              <li key={l.key}>
                <span>{l.name}{l.modifierNames.length > 0 && <small className="muted"><br />{l.modifierNames.join(', ')}</small>}</span>
                <Stepper name={l.name} qty={l.qty} onChange={(n) => setQty(l.key, n)} />
                <span>{rupees(l.unitPricePaise * l.qty)}</span>
              </li>
            ))}
          </ul>
          <p className="row"><span>Subtotal</span><span>{rupees(subtotal)}</span></p>
          {ordering ? <Link className="cta" href="/checkout">Checkout</Link> : <p className="muted">Ordering opens once this store&apos;s menu is connected.</p>}
        </>
      )}
    </aside>
  );
}
