import { describe, expect, it } from 'vitest';
import { choiceProblem, lineKey, rupees } from './pricing.js';
import { allowedPath } from './proxy.js';

describe('cart helpers', () => {
  it('keys a line by item and modifiers in any order', () => {
    expect(lineKey('i', ['b', 'a'])).toBe(lineKey('i', ['a', 'b']));
    expect(lineKey('i', [])).not.toBe(lineKey('i', ['a']));
  });
  it('checks modifier min and max', () => {
    const groups = [{ name: 'Spice level', minSelect: 1, maxSelect: 1, modifiers: [{ id: 'm' }, { id: 'h' }] }];
    expect(choiceProblem(groups, [])).toBe('Choose one for Spice level');
    expect(choiceProblem(groups, ['m', 'h'])).toBe('Choose at most 1 for Spice level');
    expect(choiceProblem(groups, ['h'])).toBeNull();
  });
  it('formats rupees', () => {
    expect(rupees(65685)).toBe('₹656.85');
    expect(rupees(24900)).toBe('₹249');
  });
});

describe('proxy allowlist', () => {
  it('lets through store routes and customer login only', () => {
    expect(allowedPath('store/quotes')).toBe(true);
    expect(allowedPath('store/me/addresses/abc')).toBe(true);
    expect(allowedPath('auth/verify')).toBe(true);
    expect(allowedPath('auth/staff/login')).toBe(false);
    expect(allowedPath('auth/refresh')).toBe(false);
    expect(allowedPath('admin/brand')).toBe(false);
    expect(allowedPath('store/../admin/brand')).toBe(false);
  });
});
