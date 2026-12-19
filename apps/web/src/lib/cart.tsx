'use client';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { CartLine } from './pricing';

type Cart = { lines: CartLine[]; add: (l: Omit<CartLine, 'qty'>) => void; setQty: (itemId: string, qty: number) => void; clear: () => void };
const CartContext = createContext<Cart | null>(null);
const KEY = 'airtribe.cart';

export function CartProvider({ brandId, children }: { brandId: string; children: ReactNode }) {
  const key = `${KEY}.${brandId}`;
  const [lines, setLines] = useState<CartLine[]>([]);
  useEffect(() => {
    try { setLines(JSON.parse(localStorage.getItem(key) ?? '[]')); } catch { /* corrupt cart: start empty */ }
  }, [key]);
  const save = (next: CartLine[]) => { setLines(next); localStorage.setItem(key, JSON.stringify(next)); };
  const setQty = (itemId: string, qty: number) => save(qty <= 0 ? lines.filter((l) => l.itemId !== itemId) : lines.map((l) => (l.itemId === itemId ? { ...l, qty } : l)));
  const add = (l: Omit<CartLine, 'qty'>) => {
    const found = lines.find((x) => x.itemId === l.itemId);
    save(found ? lines.map((x) => (x === found ? { ...x, qty: x.qty + 1 } : x)) : [...lines, { ...l, qty: 1 }]);
  };
  return <CartContext.Provider value={{ lines, add, setQty, clear: () => save([]) }}>{children}</CartContext.Provider>;
}

export function useCart() {
  const c = useContext(CartContext);
  if (!c) throw new Error('useCart outside CartProvider');
  return c;
}
