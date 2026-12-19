/** Cart lines keyed by item and modifiers. Prices are for display; the API's quote is what is charged. */
export type CartLine = { key: string; itemId: string; name: string; modifierIds: string[]; unitPricePaise: number; qty: number };
export type Cart = Record<string, CartLine>;

export const lineKey = (itemId: string, modifierIds: string[]) => [itemId, ...[...modifierIds].sort()].join('+');

/** Adds delta (may be negative) to a line; a line at zero is removed. Quantities stop at 50, the API's limit. */
export function change(cart: Cart, line: Omit<CartLine, 'key' | 'qty'>, delta: number): Cart {
  const key = lineKey(line.itemId, line.modifierIds);
  const qty = Math.min(50, (cart[key]?.qty ?? 0) + delta);
  const { [key]: _, ...rest } = cart;
  return qty > 0 ? { ...rest, [key]: { ...line, key, qty } } : rest;
}

export const count = (cart: Cart) => Object.values(cart).reduce((n, l) => n + l.qty, 0);
export const total = (cart: Cart) => Object.values(cart).reduce((n, l) => n + l.qty * l.unitPricePaise, 0);
export const quoteItems = (cart: Cart) => Object.values(cart).map((l) => ({ itemId: l.itemId, qty: l.qty, modifierIds: l.modifierIds }));
export const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
