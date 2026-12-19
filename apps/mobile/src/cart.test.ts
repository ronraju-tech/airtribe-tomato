import { describe, expect, it } from 'vitest';
import { change, count, quoteItems, total } from './cart';

const thali = { itemId: 'a', name: 'Thali', modifierIds: [], unitPricePaise: 19900 };
describe('cart', () => {
  it('adds, merges modifier order, caps at 50 and removes at zero', () => {
    let c = change({}, thali, 1);
    c = change(c, { ...thali, modifierIds: ['y', 'x'] }, 2);
    c = change(c, { ...thali, modifierIds: ['x', 'y'] }, 1);
    expect(count(c)).toBe(4);
    expect(total(c)).toBe(4 * 19900);
    expect(quoteItems(c)).toEqual([{ itemId: 'a', qty: 1, modifierIds: [] }, { itemId: 'a', qty: 3, modifierIds: ['x', 'y'] }]);
    expect(count(change(c, thali, 100))).toBe(53);
    expect(count(change(c, thali, -1))).toBe(3);
  });
});
