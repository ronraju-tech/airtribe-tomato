/** Payment gateway port (LLD 6.1). */
export type PaymentEvent =
  | { kind: 'captured'; providerOrderId: string; providerPaymentId: string; amountPaise: number; method: string | null }
  | { kind: 'failed'; providerOrderId: string; providerPaymentId: string; failureCode: string | null }
  | { kind: 'refund_processed'; providerRefundId: string }
  | { kind: 'refund_failed'; providerRefundId: string }
  | { kind: 'ignored'; type: string };

/** One row of the gateway's settlement report for a day. */
export type SettlementLine = { kind: string; providerEntityId: string; amountPaise: number; feePaise: number; providerSettlementId: string | null };

export interface PaymentProvider {
  readonly name: string;
  /** Public key the checkout widget needs. */
  readonly keyId: string;
  createOrder(i: { orderId: string; amountPaise: number; linkedAccountId: string | null; platformFeePaise: number }): Promise<{ providerOrderId: string }>;
  verifyCheckout(i: { providerOrderId: string; providerPaymentId: string; signature: string }): boolean;
  verifyWebhook(rawBody: Buffer, signature: string): boolean;
  parseWebhook(body: unknown): PaymentEvent;
  /** Whether any payment on this gateway order is captured, and for how much. */
  refund(i: { providerPaymentId: string; amountPaise: number; receipt: string }): Promise<{ providerRefundId: string }>;
  fetchPayment(providerOrderId: string): Promise<{ captured: boolean; providerPaymentId: string | null; amountPaise: number }>;
  /** Everything the gateway settled on an IST day (YYYY-MM-DD). */
  fetchSettlements(date: string): Promise<SettlementLine[]>;
}
