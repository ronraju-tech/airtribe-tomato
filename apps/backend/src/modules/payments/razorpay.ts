import { createHmac, timingSafeEqual } from 'node:crypto';
import { ProviderError, vendorFetch } from '../platform/platform.public.js';
import type { PaymentEvent, PaymentProvider, SettlementLine } from './ports.js';

export const hmacHex = (secret: string, data: string | Buffer) => createHmac('sha256', secret).update(data).digest('hex');
export const sameHex = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

type RzpPayment = { id: string; order_id: string; amount: number; method?: string; status: string; error_code?: string | null };

/**
 * Razorpay Orders API with auto-capture, Checkout signature and webhooks (LLD 6.1). Route transfers pay the
 * restaurant's linked account directly when the brand has one.
 * shortcut: untested against the live API (no Razorpay account yet); run it in test mode before go-live.
 */
export class RazorpayPayments implements PaymentProvider {
  readonly name: string = 'razorpay';
  constructor(readonly keyId: string, private readonly keySecret: string, private readonly webhookSecret: string) {}

  private async call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    // Only reads are retried in the wrapper; a retried POST could create a second order or refund.
    const res = await vendorFetch('razorpay', `https://api.razorpay.com/v1${path}`, {
      method,
      headers: { authorization: `Basic ${Buffer.from(`${this.keyId}:${this.keySecret}`).toString('base64')}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }, { retries: method === 'GET' ? 2 : 0 });
    if (!res.ok) throw new ProviderError('razorpay', false, `${method} ${path} returned ${res.status}`);
    return (await res.json()) as T;
  }

  async createOrder(i: { orderId: string; amountPaise: number; linkedAccountId: string | null; platformFeePaise: number }) {
    const transfers = i.linkedAccountId
      ? [{ account: i.linkedAccountId, amount: i.amountPaise - i.platformFeePaise, currency: 'INR', notes: { orderId: i.orderId } }]
      : undefined;
    const o = await this.call<{ id: string }>('POST', '/orders', { amount: i.amountPaise, currency: 'INR', receipt: i.orderId, notes: { orderId: i.orderId }, transfers });
    return { providerOrderId: o.id };
  }

  verifyCheckout(i: { providerOrderId: string; providerPaymentId: string; signature: string }) {
    return sameHex(hmacHex(this.keySecret, `${i.providerOrderId}|${i.providerPaymentId}`), i.signature);
  }

  verifyWebhook(rawBody: Buffer, signature: string) {
    return sameHex(hmacHex(this.webhookSecret, rawBody), signature);
  }

  parseWebhook(body: unknown): PaymentEvent {
    const b = body as { event?: string; payload?: { payment?: { entity?: RzpPayment }; refund?: { entity?: { id: string } } } };
    const p = b.payload?.payment?.entity;
    if (b.event === 'payment.captured' && p) return { kind: 'captured', providerOrderId: p.order_id, providerPaymentId: p.id, amountPaise: p.amount, method: p.method ?? null };
    if (b.event === 'payment.failed' && p) return { kind: 'failed', providerOrderId: p.order_id, providerPaymentId: p.id, failureCode: p.error_code ?? null };
    const r = b.payload?.refund?.entity;
    if (b.event === 'refund.processed' && r) return { kind: 'refund_processed', providerRefundId: r.id };
    if (b.event === 'refund.failed' && r) return { kind: 'refund_failed', providerRefundId: r.id };
    return { kind: 'ignored', type: b.event ?? 'unknown' };
  }

  // shortcut: no reverse_all yet; add it once the Route spike settles how transfers unwind (HLD open question 1).
  async refund(i: { providerPaymentId: string; amountPaise: number; receipt: string }) {
    const r = await this.call<{ id: string }>('POST', `/payments/${encodeURIComponent(i.providerPaymentId)}/refund`, { amount: i.amountPaise, speed: 'normal', receipt: i.receipt });
    return { providerRefundId: r.id };
  }

  async fetchPayment(providerOrderId: string) {
    const { items } = await this.call<{ items: RzpPayment[] }>('GET', `/orders/${encodeURIComponent(providerOrderId)}/payments`);
    const c = items.find((p) => p.status === 'captured');
    return { captured: !!c, providerPaymentId: c?.id ?? null, amountPaise: c?.amount ?? 0 };
  }

  async fetchSettlements(date: string) {
    const [year, month, day] = date.split('-').map(Number);
    const out: SettlementLine[] = [];
    for (let skip = 0; ; skip += 1000) {
      const { items } = await this.call<{ items: { type: string; entity_id: string; amount: number; fee: number | null; settlement_id: string | null }[] }>(
        'GET', `/settlements/recon/combined?year=${year}&month=${month}&day=${day}&count=1000&skip=${skip}`);
      out.push(...items.map((i) => ({ kind: i.type, providerEntityId: i.entity_id, amountPaise: i.amount, feePaise: i.fee ?? 0, providerSettlementId: i.settlement_id })));
      if (items.length < 1000) return out;
    }
  }
}
