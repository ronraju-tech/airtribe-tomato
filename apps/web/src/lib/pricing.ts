export type CartLine = { itemId: string; name: string; unitPricePaise: number; qty: number };

export const DELIVERY_FEE_PAISE = 3000;
export const PACKAGING_PER_ITEM_PAISE = 1000;
export const TAX_BP = 500; // 5% GST on restaurant food

/**
 * Mirrors the quote response of POST /v1/store/quotes (LLD 4.3) so the screens won't change when it ships.
 * shortcut: priced in the browser with flat fees, swap for the real quote call once the pricing module exists (T18).
 */
export function quote(lines: CartLine[], type: 'delivery' | 'pickup') {
  const subtotalPaise = lines.reduce((s, l) => s + l.unitPricePaise * l.qty, 0);
  const packagingPaise = lines.reduce((s, l) => s + l.qty, 0) * PACKAGING_PER_ITEM_PAISE;
  const deliveryFeePaise = type === 'delivery' && lines.length ? DELIVERY_FEE_PAISE : 0;
  const taxPaise = Math.round(((subtotalPaise + packagingPaise) * TAX_BP) / 10000);
  return { subtotalPaise, packagingPaise, deliveryFeePaise, taxPaise, totalPaise: subtotalPaise + packagingPaise + deliveryFeePaise + taxPaise };
}

export const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
