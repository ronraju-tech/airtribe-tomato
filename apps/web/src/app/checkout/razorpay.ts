import type { PlacedOrder } from '@airtribe/contracts';
import { api } from '../../lib/api';

type RazorpayResult = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
type RazorpayCtor = new (o: Record<string, unknown>) => { open(): void };

function loadScript(): Promise<RazorpayCtor> {
  const w = window as unknown as { Razorpay?: RazorpayCtor };
  if (w.Razorpay) return Promise.resolve(w.Razorpay);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => (w.Razorpay ? resolve(w.Razorpay) : reject(new Error('Payment page did not load')));
    s.onerror = () => reject(new Error('Payment page did not load. Check your connection.'));
    document.head.appendChild(s);
  });
}

/**
 * Opens Razorpay Checkout for a PENDING_PAYMENT order and confirms it with the API on success.
 * Resolves either way: if the customer closes it, the order page shows it waiting for payment.
 */
export async function payOnline(order: PlacedOrder, who: { brandName: string; phone: string }) {
  const Razorpay = await loadScript();
  await new Promise<void>((resolve) => {
    new Razorpay({
      key: order.payment!.keyId, order_id: order.payment!.providerOrderId, amount: order.payment!.amountPaise, currency: 'INR',
      name: who.brandName, description: `Order ${order.number}`, prefill: { contact: who.phone },
      handler: (r: RazorpayResult) => {
        api(`store/orders/${order.orderId}/payment/verify`, { body: { razorpayOrderId: r.razorpay_order_id, razorpayPaymentId: r.razorpay_payment_id, signature: r.razorpay_signature } })
          .catch(() => undefined) // the webhook confirms it anyway
          .finally(resolve);
      },
      modal: { ondismiss: resolve },
    }).open();
  });
}
