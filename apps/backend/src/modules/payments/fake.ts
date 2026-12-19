import { v7 as uuidv7 } from 'uuid';
import { hmacHex, RazorpayPayments } from './razorpay.js';

/**
 * Stands in for Razorpay until there is an account. Signatures use a secret only the server knows, so nobody
 * outside can mark a payment paid; tests and staging tools sign with `sign`.
 */
export class FakePayments extends RazorpayPayments {
  override readonly name: string = 'fake';
  readonly captured = new Map<string, { providerPaymentId: string; amountPaise: number }>();
  constructor(private readonly secret: string) { super('rzp_test_fake', secret, secret); }

  override async createOrder() {
    return { providerOrderId: `order_fake_${uuidv7().replaceAll('-', '')}` };
  }

  readonly refunds: { providerPaymentId: string; amountPaise: number; receipt: string }[] = [];
  override async refund(i: { providerPaymentId: string; amountPaise: number; receipt: string }) {
    this.refunds.push(i);
    return { providerRefundId: `rfnd_fake_${uuidv7().replaceAll('-', '')}` };
  }

  override async fetchPayment(providerOrderId: string) {
    const c = this.captured.get(providerOrderId);
    return { captured: !!c, providerPaymentId: c?.providerPaymentId ?? null, amountPaise: c?.amountPaise ?? 0 };
  }

  sign(data: string | Buffer) {
    return hmacHex(this.secret, data);
  }
}
