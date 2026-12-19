import type { Customer } from '@airtribe/contracts';
import { and, eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { ctx, db, DomainError, emit } from '../platform/platform.public.js';
import { customers } from './schema.js';

const toCustomer = (c: typeof customers.$inferSelect): Customer => ({ id: c.id, phone: c.phone, name: c.name, email: c.email, marketingConsent: c.marketingConsent });

/** Finds the customer for this phone in the current brand, creating it on first login. */
export async function findOrCreateCustomer(phone: string): Promise<Customer> {
  const brandId = ctx()?.brandId;
  if (!brandId) throw new Error('findOrCreateCustomer needs a brand transaction');
  const [created] = await db().insert(customers).values({ id: uuidv7(), brandId, phone }).onConflictDoNothing().returning();
  if (created) {
    await emit('customer.registered', created.id, { customerId: created.id });
    return toCustomer(created);
  }
  const [c] = await db().select().from(customers).where(and(eq(customers.brandId, brandId), eq(customers.phone, phone)));
  if (!c || c.deletedAt) throw new DomainError('FORBIDDEN', 'Account was deleted');
  return toCustomer(c);
}

export async function getCustomer(id: string): Promise<Customer | null> {
  const [c] = await db().select().from(customers).where(eq(customers.id, id));
  return c && !c.deletedAt ? toCustomer(c) : null;
}
