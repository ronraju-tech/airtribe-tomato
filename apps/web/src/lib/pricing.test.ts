import { describe, expect, it } from 'vitest';
import { quote, rupees } from './pricing.js';

describe('quote', () => {
  const lines = [{ itemId: 'a', name: 'A', unitPricePaise: 24900, qty: 2 }, { itemId: 'b', name: 'B', unitPricePaise: 6900, qty: 1 }];

  it('adds packaging, tax and delivery', () => {
    expect(quote(lines, 'delivery')).toEqual({ subtotalPaise: 56700, packagingPaise: 3000, deliveryFeePaise: 3000, taxPaise: 2985, totalPaise: 65685 });
  });
  it('drops the delivery fee for pickup and for an empty cart', () => {
    expect(quote(lines, 'pickup').deliveryFeePaise).toBe(0);
    expect(quote([], 'delivery').totalPaise).toBe(0);
  });
  it('formats rupees', () => {
    expect(rupees(65685)).toBe('₹656.85');
    expect(rupees(24900)).toBe('₹249');
  });
});
