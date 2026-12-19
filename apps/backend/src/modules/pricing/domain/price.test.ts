import { describe, expect, it } from 'vitest';
import { type Coupon, type PricingInput, type PricingItem, price, PricingError, spread } from './price.js';

const now = new Date('2026-12-19T12:00:00Z');
const item = (id: string, base: number, o: Partial<PricingItem> = {}): PricingItem => ({
  id, name: id, basePricePaise: base, overridePaise: null, taxRateBp: 500, packagingPaise: 0, available: true, inStock: true, groups: [], modifiers: [], ...o,
});
const spice: Partial<PricingItem> = {
  groups: [{ id: 'g-spice', minSelect: 1, maxSelect: 1 }, { id: 'g-extra', minSelect: 0, maxSelect: 2 }],
  modifiers: [
    { id: 'mild', groupId: 'g-spice', name: 'Mild', pricePaise: 0, inStock: true },
    { id: 'hot', groupId: 'g-spice', name: 'Hot', pricePaise: 1000, inStock: true },
    { id: 'cheese', groupId: 'g-extra', name: 'Cheese', pricePaise: 3000, inStock: true },
    { id: 'olives', groupId: 'g-extra', name: 'Olives', pricePaise: 2000, inStock: false },
    { id: 'mayo', groupId: 'g-extra', name: 'Mayo', pricePaise: 1500, inStock: true },
    { id: 'orphan', groupId: 'g-other', name: 'Orphan', pricePaise: 100, inStock: true },
  ],
};
const MENU = [
  item('paneer', 24900), item('naan', 6000, { packagingPaise: 500 }), item('cola', 4000, { taxRateBp: 1200, packagingPaise: 0 }),
  item('pizza', 39900, { ...spice, packagingPaise: 2000 }), item('thali', 30000, { overridePaise: 27500 }),
  item('gone', 10000, { available: false }), item('soldout', 10000, { inStock: false }), item('odd', 333),
];
const coupon = (o: Partial<Coupon>): Coupon => ({ code: 'C', kind: 'flat', value: 5000, maxDiscountPaise: null, minOrderPaise: 0, startsAt: null, endsAt: null, status: 'active', totalLimit: null, usedCount: 0, perCustomerLimit: 1, firstOrderOnly: false, outletIds: null, ...o });
const run = (o: Partial<PricingInput> & { cart: Array<[string, number, string[]?]> }) => price({
  outletId: 'o1', items: new Map(MENU.map((i) => [i.id, i])), deliveryFeePaise: 0, deliveryTaxBp: 0, packaging: { mode: 'per_item' },
  coupon: null, customer: { orderCount: 3, couponUses: 0 }, now, ...o,
  lines: o.cart.map(([itemId, qty, modifierIds = []]) => ({ itemId, qty, modifierIds })),
});

type Case = [string, Parameters<typeof run>[0], { subtotal?: number; discount?: number; packaging?: number; delivery?: number; tax?: number; total?: number; error?: string }];
const CASES: Case[] = [
  // Lines and modifiers
  ['one item', { cart: [['paneer', 1]] }, { subtotal: 24900, tax: 1245, total: 26145 }],
  ['quantity multiplies', { cart: [['paneer', 3]] }, { subtotal: 74700, tax: 3735, total: 78435 }],
  ['two lines', { cart: [['paneer', 1], ['naan', 2]] }, { subtotal: 36900, packaging: 1000, tax: 1245 + 600 + 50, total: 36900 + 1000 + 1895 }],
  ['outlet override price', { cart: [['thali', 1]] }, { subtotal: 27500, tax: 1375, total: 28875 }],
  ['required modifier with no price', { cart: [['pizza', 1, ['mild']]] }, { subtotal: 39900, packaging: 2000 }],
  ['priced modifier adds to unit', { cart: [['pizza', 1, ['hot']]] }, { subtotal: 40900 }],
  ['two optional extras', { cart: [['pizza', 2, ['hot', 'cheese', 'mayo']]] }, { subtotal: 2 * (39900 + 1000 + 3000 + 1500), packaging: 4000 }],
  ['missing required modifier', { cart: [['pizza', 1]] }, { error: 'VALIDATION_FAILED' }],
  ['too many in a group', { cart: [['pizza', 1, ['mild', 'hot']]] }, { error: 'VALIDATION_FAILED' }],
  ['modifier from another group', { cart: [['pizza', 1, ['mild', 'orphan']]] }, { error: 'VALIDATION_FAILED' }],
  ['modifier not on the item', { cart: [['paneer', 1, ['cheese']]] }, { error: 'VALIDATION_FAILED' }],
  ['repeated modifier', { cart: [['pizza', 1, ['mild', 'cheese', 'cheese']]] }, { error: 'VALIDATION_FAILED' }],
  ['out-of-stock modifier', { cart: [['pizza', 1, ['mild', 'olives']]] }, { error: 'ITEM_OUT_OF_STOCK' }],
  ['hidden item', { cart: [['gone', 1]] }, { error: 'ITEM_OUT_OF_STOCK' }],
  ['out-of-stock item', { cart: [['soldout', 1]] }, { error: 'ITEM_OUT_OF_STOCK' }],
  ['unknown item', { cart: [['nope', 1]] }, { error: 'ITEM_OUT_OF_STOCK' }],
  ['zero quantity', { cart: [['paneer', 0]] }, { error: 'VALIDATION_FAILED' }],
  ['fractional quantity', { cart: [['paneer', 1.5]] }, { error: 'VALIDATION_FAILED' }],
  ['quantity over 50', { cart: [['paneer', 51]] }, { error: 'VALIDATION_FAILED' }],
  ['empty cart', { cart: [] }, { error: 'VALIDATION_FAILED' }],
  // Tax and rounding
  ['12% line taxed at its own rate', { cart: [['cola', 1]] }, { tax: 480 }],
  ['tax rounds half up', { cart: [['odd', 1]] }, { tax: 17 }], // 333 × 5% = 16.65
  ['tax rounds down below half', { cart: [['odd', 2]] }, { tax: 33 }], // 666 × 5% = 33.3
  ['packaging taxed at the highest food rate', { cart: [['naan', 1], ['cola', 1]] }, { packaging: 500, tax: 300 + 480 + 60 }],
  ['flat packaging per order', { cart: [['naan', 4]], packaging: { mode: 'flat', paise: 1500 } }, { packaging: 1500, tax: 1200 + 75 }],
  // Delivery
  ['delivery fee added', { cart: [['paneer', 1]], deliveryFeePaise: 3000 }, { delivery: 3000, total: 26145 + 3000 }],
  ['delivery GST when configured', { cart: [['paneer', 1]], deliveryFeePaise: 3000, deliveryTaxBp: 1800 }, { tax: 1245 + 540, total: 24900 + 3000 + 1785 }],
  ['takeaway has no fee', { cart: [['paneer', 1]], deliveryFeePaise: 0, deliveryTaxBp: 1800 }, { delivery: 0, tax: 1245 }],
  // Coupons
  ['flat coupon', { cart: [['paneer', 2]], coupon: coupon({}) }, { discount: 5000, tax: pctOf(49800 - 5000), total: 49800 - 5000 + pctOf(44800) }],
  ['flat coupon capped at subtotal', { cart: [['naan', 1]], coupon: coupon({ value: 99999 }) }, { discount: 6000, tax: 25, total: 500 + 25 }],
  ['percent coupon', { cart: [['paneer', 2]], coupon: coupon({ kind: 'percent', value: 1000 }) }, { discount: 4980 }],
  ['percent coupon rounds half up', { cart: [['odd', 1]], coupon: coupon({ kind: 'percent', value: 1500 }) }, { discount: 50 }], // 49.95
  ['percent coupon capped', { cart: [['paneer', 4]], coupon: coupon({ kind: 'percent', value: 5000, maxDiscountPaise: 10000 }) }, { discount: 10000 }],
  ['free delivery coupon', { cart: [['paneer', 1]], deliveryFeePaise: 3000, deliveryTaxBp: 1800, coupon: coupon({ kind: 'free_delivery', value: 0 }) }, { discount: 3000, delivery: 3000, tax: 1245, total: 26145 }],
  ['coupon below minimum', { cart: [['naan', 1]], coupon: coupon({ minOrderPaise: 20000 }) }, { error: 'COUPON_INVALID' }],
  ['coupon not started', { cart: [['paneer', 1]], coupon: coupon({ startsAt: new Date('2026-12-20T00:00:00Z') }) }, { error: 'COUPON_INVALID' }],
  ['coupon expired', { cart: [['paneer', 1]], coupon: coupon({ endsAt: now }) }, { error: 'COUPON_INVALID' }],
  ['coupon paused', { cart: [['paneer', 1]], coupon: coupon({ status: 'paused' }) }, { error: 'COUPON_INVALID' }],
  ['coupon for other outlets', { cart: [['paneer', 1]], coupon: coupon({ outletIds: ['o2'] }) }, { error: 'COUPON_INVALID' }],
  ['coupon at listed outlet', { cart: [['paneer', 1]], coupon: coupon({ outletIds: ['o1', 'o2'] }) }, { discount: 5000 }],
  ['coupon used up', { cart: [['paneer', 1]], coupon: coupon({ totalLimit: 10, usedCount: 10 }) }, { error: 'COUPON_INVALID' }],
  ['customer limit reached', { cart: [['paneer', 1]], coupon: coupon({}), customer: { orderCount: 3, couponUses: 1 } }, { error: 'COUPON_INVALID' }],
  ['first order coupon on a repeat customer', { cart: [['paneer', 1]], coupon: coupon({ firstOrderOnly: true }) }, { error: 'COUPON_INVALID' }],
  ['first order coupon on a first order', { cart: [['paneer', 1]], coupon: coupon({ firstOrderOnly: true }), customer: { orderCount: 0, couponUses: 0 } }, { discount: 5000 }],
  ['coupon needs sign-in', { cart: [['paneer', 1]], coupon: coupon({}), customer: null }, { error: 'COUPON_INVALID' }],
];
function pctOf(paise: number) { return Math.round(paise * 0.05); }

describe('pricing table', () => {
  it('has at least 40 cases', () => expect(CASES.length).toBeGreaterThanOrEqual(40));
  for (const [name, input, want] of CASES) {
    it(name, () => {
      if (want.error) {
        expect(() => run(input)).toThrow(PricingError);
        try { run(input); } catch (e) { expect((e as PricingError).code).toBe(want.error); }
        return;
      }
      const p = run(input);
      const got = { subtotal: p.subtotalPaise, discount: p.discountPaise, packaging: p.packagingPaise, delivery: p.deliveryFeePaise, tax: p.taxPaise, total: p.totalPaise };
      expect(got).toMatchObject(want);
      // Invariants on every priced cart.
      expect(p.totalPaise).toBe(p.subtotalPaise - p.discountPaise + p.packagingPaise + p.deliveryFeePaise + p.taxPaise);
      expect(p.lines.reduce((a, l) => a + l.lineTotalPaise, 0)).toBe(p.subtotalPaise);
    });
  }
});

describe('spread', () => {
  it('always adds up to the amount', () => {
    expect(spread(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(spread(5000, [24900, 6000, 4000])).toEqual([3567, 860, 573]);
    expect(spread(0, [5, 5])).toEqual([0, 0]);
  });
  it('spreads a coupon over lines so each line is taxed on its discounted value', () => {
    const p = run({ cart: [['paneer', 1], ['naan', 1], ['cola', 1]], coupon: coupon({}) });
    expect(p.lines.map((l) => l.discountPaise)).toEqual([3567, 860, 573]);
    expect(p.lines.map((l) => l.taxPaise)).toEqual([Math.round((24900 - 3567) * 0.05), Math.round((6000 - 860) * 0.05), Math.round((4000 - 573) * 0.12)]);
  });
});
