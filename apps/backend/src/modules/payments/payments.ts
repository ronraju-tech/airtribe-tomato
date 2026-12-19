import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { config } from '../../config.js';
import { db, DomainError, logger, ProviderError } from '../platform/platform.public.js';
import { FakePayments } from './fake.js';
import type { PaymentProvider } from './ports.js';
import { RazorpayPayments } from './razorpay.js';
import { payments } from './schema.js';

let provider: PaymentProvider | undefined;
export function paymentProvider(): PaymentProvider {
  if (!provider) {
    const c = config();
    if (c.RAZORPAY_KEY_ID && c.RAZORPAY_KEY_SECRET && c.RAZORPAY_WEBHOOK_SECRET) {
      provider = new RazorpayPayments(c.RAZORPAY_KEY_ID, c.RAZORPAY_KEY_SECRET, c.RAZORPAY_WEBHOOK_SECRET);
    } else {
      if (c.NODE_ENV === 'production') logger.warn('Razorpay keys missing: online payments use the fake provider and cannot be paid');
      provider = new FakePayments(createHash('sha256').update(`fake-payments:${c.OTP_SECRET}`).digest('hex'));
    }
  }
  return provider;
}
/** Tests swap the provider. */
export const setPaymentProvider = (p: PaymentProvider | undefined) => { provider = p; };

/**
 * Creates the payment row and the gateway order for an online order, in the caller's transaction.
 * shortcut: the gateway call runs inside the order transaction so a failure rolls the whole order back and the
 * client can retry with the same Idempotency-Key; move it after commit if gateway latency holds locks too long.
 */
export async function startPayment(i: { brandId: string; orderId: string; amountPaise: number; linkedAccountId: string | null; platformFeePaise: number }) {
  const p = paymentProvider();
  let providerOrderId: string;
  try {
    ({ providerOrderId } = await p.createOrder(i));
  } catch (e) {
    if (e instanceof ProviderError) throw new DomainError('PROVIDER_UNAVAILABLE', 'Payment gateway is unavailable, please retry');
    throw e;
  }
  await db().insert(payments).values({ id: uuidv7(), brandId: i.brandId, orderId: i.orderId, provider: p.name, providerOrderId, amountPaise: i.amountPaise, status: 'created' });
  return { provider: p.name, providerOrderId, amountPaise: i.amountPaise, keyId: p.keyId };
}

export async function paymentsForOrder(orderId: string) {
  return db().select().from(payments).where(eq(payments.orderId, orderId));
}
