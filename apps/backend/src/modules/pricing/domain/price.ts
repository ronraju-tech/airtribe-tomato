/**
 * Pricing (LLD 5.6) as a pure function: no I/O, no framework. All money is integer paise; every step rounds half up
 * (Math.round is half up for the non-negative values used here).
 */

export type PricedModifier = { id: string; groupId: string; name: string; pricePaise: number; inStock: boolean };
export type PricingGroup = { id: string; minSelect: number; maxSelect: number };
export type PricingItem = {
  id: string; name: string; basePricePaise: number; overridePaise: number | null; taxRateBp: number; packagingPaise: number;
  available: boolean; inStock: boolean; groups: PricingGroup[]; modifiers: PricedModifier[];
};
export type CartLine = { itemId: string; qty: number; modifierIds: string[] };
export type Coupon = {
  code: string; kind: 'flat' | 'percent' | 'free_delivery'; value: number; maxDiscountPaise: number | null; minOrderPaise: number;
  startsAt: Date | null; endsAt: Date | null; status: string; totalLimit: number | null; usedCount: number;
  perCustomerLimit: number; firstOrderOnly: boolean; outletIds: string[] | null;
};
export type PricingInput = {
  outletId: string;
  lines: CartLine[];
  items: Map<string, PricingItem>;
  /** Fee for this address before any free-delivery coupon; 0 for takeaway. */
  deliveryFeePaise: number;
  /** GST on the delivery fee in basis points. 0 until finance decides (LLD open question). */
  deliveryTaxBp: number;
  /** Brand setting: packaging per item (default) or one flat charge per order. */
  packaging: { mode: 'per_item' } | { mode: 'flat'; paise: number };
  coupon: Coupon | null;
  customer: { orderCount: number; couponUses: number } | null;
  now: Date;
};
export type PricedLine = { itemId: string; name: string; qty: number; modifierIds: string[]; unitPricePaise: number; lineTotalPaise: number; discountPaise: number; taxRateBp: number; taxPaise: number };
export type Priced = {
  lines: PricedLine[]; subtotalPaise: number; discountPaise: number; packagingPaise: number; packagingTaxPaise: number;
  deliveryFeePaise: number; deliveryTaxPaise: number; taxPaise: number; totalPaise: number; couponCode: string | null;
};

export type PricingErrorCode = 'ITEM_OUT_OF_STOCK' | 'VALIDATION_FAILED' | 'COUPON_INVALID';
export class PricingError extends Error {
  constructor(readonly code: PricingErrorCode, message: string, readonly details?: Record<string, unknown>) { super(message); }
}

const pct = (paise: number, bp: number) => Math.round((paise * bp) / 10_000);

/** Splits `amount` across `weights` in proportion, largest remainder first, so the parts always add up exactly. */
export function spread(amount: number, weights: number[]): number[] {
  const total = weights.reduce((a, b) => a + b, 0);
  if (!total || !amount) return weights.map(() => 0);
  const raw = weights.map((w) => (amount * w) / total);
  const parts = raw.map(Math.floor);
  let left = amount - parts.reduce((a, b) => a + b, 0);
  for (const i of raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map(([, i]) => i)) {
    if (!left) break;
    parts[i]!++;
    left--;
  }
  return parts;
}

function priceLine(line: CartLine, item: PricingItem | undefined) {
  if (!item || !item.available) throw new PricingError('ITEM_OUT_OF_STOCK', 'An item is no longer on the menu', { itemId: line.itemId });
  if (!item.inStock) throw new PricingError('ITEM_OUT_OF_STOCK', `${item.name} is out of stock`, { itemId: item.id });
  if (!Number.isInteger(line.qty) || line.qty < 1 || line.qty > 50) throw new PricingError('VALIDATION_FAILED', 'Quantity must be 1 to 50', { itemId: item.id });
  if (new Set(line.modifierIds).size !== line.modifierIds.length) throw new PricingError('VALIDATION_FAILED', 'A modifier is repeated', { itemId: item.id });
  const chosen = line.modifierIds.map((id) => {
    const m = item.modifiers.find((x) => x.id === id && item.groups.some((g) => g.id === x.groupId));
    if (!m) throw new PricingError('VALIDATION_FAILED', 'A modifier does not belong to this item', { itemId: item.id, modifierId: id });
    if (!m.inStock) throw new PricingError('ITEM_OUT_OF_STOCK', `${m.name} is out of stock`, { itemId: item.id, modifierId: id });
    return m;
  });
  for (const g of item.groups) {
    const n = chosen.filter((m) => m.groupId === g.id).length;
    if (n < g.minSelect || n > g.maxSelect) throw new PricingError('VALIDATION_FAILED', `Choose ${g.minSelect} to ${g.maxSelect} options`, { itemId: item.id, groupId: g.id });
  }
  const unit = (item.overridePaise ?? item.basePricePaise) + chosen.reduce((a, m) => a + m.pricePaise, 0);
  return { item, unit, total: unit * line.qty };
}

/** Coupon rules; returns the reason it does not apply, or null. */
export function couponProblem(c: Coupon, i: { outletId: string; subtotalPaise: number; customer: PricingInput['customer']; now: Date }): string | null {
  if (c.status !== 'active') return 'This coupon is not active';
  if (c.startsAt && i.now < c.startsAt) return 'This coupon has not started yet';
  if (c.endsAt && i.now >= c.endsAt) return 'This coupon has expired';
  if (c.outletIds?.length && !c.outletIds.includes(i.outletId)) return 'This coupon is not valid at this outlet';
  if (i.subtotalPaise < c.minOrderPaise) return 'Order total is below the coupon minimum';
  if (c.totalLimit !== null && c.usedCount >= c.totalLimit) return 'This coupon has been fully used';
  if ((c.firstOrderOnly || c.perCustomerLimit > 0) && !i.customer) return 'Sign in to use this coupon';
  if (c.firstOrderOnly && i.customer!.orderCount > 0) return 'This coupon is for first orders only';
  if (i.customer && i.customer.couponUses >= c.perCustomerLimit) return 'You have already used this coupon';
  return null;
}

export function price(input: PricingInput): Priced {
  if (!input.lines.length) throw new PricingError('VALIDATION_FAILED', 'The cart is empty');
  const priced = input.lines.map((l) => ({ line: l, ...priceLine(l, input.items.get(l.itemId)) }));
  const subtotal = priced.reduce((a, p) => a + p.total, 0);

  let discount = 0;
  let deliveryDiscount = 0;
  const c = input.coupon;
  if (c) {
    const problem = couponProblem(c, { outletId: input.outletId, subtotalPaise: subtotal, customer: input.customer, now: input.now });
    if (problem) throw new PricingError('COUPON_INVALID', problem, { code: c.code });
    if (c.kind === 'flat') discount = Math.min(c.value, subtotal);
    else if (c.kind === 'percent') discount = Math.min(pct(subtotal, c.value), c.maxDiscountPaise ?? Infinity, subtotal);
    else deliveryDiscount = input.deliveryFeePaise;
  }
  // The food discount is spread over the lines so GST is charged on the discounted value.
  const lineDiscounts = spread(discount, priced.map((p) => p.total));
  const lines: PricedLine[] = priced.map((p, i) => ({
    itemId: p.item.id, name: p.item.name, qty: p.line.qty, modifierIds: p.line.modifierIds,
    unitPricePaise: p.unit, lineTotalPaise: p.total, discountPaise: lineDiscounts[i]!,
    taxRateBp: p.item.taxRateBp, taxPaise: pct(p.total - lineDiscounts[i]!, p.item.taxRateBp),
  }));

  const packaging = input.packaging.mode === 'flat' ? input.packaging.paise : priced.reduce((a, p) => a + p.item.packagingPaise * p.line.qty, 0);
  const packagingTax = pct(packaging, Math.max(...lines.map((l) => l.taxRateBp)));
  const deliveryTax = pct(input.deliveryFeePaise - deliveryDiscount, input.deliveryTaxBp);
  const tax = lines.reduce((a, l) => a + l.taxPaise, 0) + packagingTax + deliveryTax;
  const totalDiscount = discount + deliveryDiscount;
  return {
    lines, subtotalPaise: subtotal, discountPaise: totalDiscount, packagingPaise: packaging, packagingTaxPaise: packagingTax,
    deliveryFeePaise: input.deliveryFeePaise, deliveryTaxPaise: deliveryTax, taxPaise: tax,
    totalPaise: subtotal - totalDiscount + packaging + input.deliveryFeePaise + tax, couponCode: c?.code ?? null,
  };
}
