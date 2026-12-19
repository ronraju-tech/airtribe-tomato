/** Payment gateway port (LLD 6.1). Refunds and settlements join it with T30. */
export type PaymentEvent =
  | { kind: 'captured'; providerOrderId: string; providerPaymentId: string; amountPaise: number; method: string | null }
  | { kind: 'failed'; providerOrderId: string; providerPaymentId: string; failureCode: string | null }
  | { kind: 'ignored'; type: string };

export interface PaymentProvider {
  readonly name: string;
  /** Public key the checkout widget needs. */
  readonly keyId: string;
  createOrder(i: { orderId: string; amountPaise: number; linkedAccountId: string | null; platformFeePaise: number }): Promise<{ providerOrderId: string }>;
  verifyCheckout(i: { providerOrderId: string; providerPaymentId: string; signature: string }): boolean;
  verifyWebhook(rawBody: Buffer, signature: string): boolean;
  parseWebhook(body: unknown): PaymentEvent;
  /** Whether any payment on this gateway order is captured, and for how much. */
  fetchPayment(providerOrderId: string): Promise<{ captured: boolean; providerPaymentId: string | null; amountPaise: number }>;
}
