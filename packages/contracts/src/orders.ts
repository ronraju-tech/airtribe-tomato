import { Paise, Uuid } from './common.js';
import { z } from './zod.js';

/** POST /v1/store/orders (LLD 4.3), sent with an Idempotency-Key header. */
export const PlaceOrderRequest = z
  .object({ quoteId: Uuid, signature: z.string().min(1).max(200), paymentMethod: z.enum(['online', 'cod']), customerNote: z.string().trim().max(300).optional() })
  .openapi('PlaceOrderRequest');

export const PlacedOrder = z
  .object({
    orderId: Uuid,
    number: z.string(),
    status: z.enum(['PENDING_PAYMENT', 'PLACED']),
    payment: z.object({ provider: z.string(), providerOrderId: z.string(), amountPaise: Paise, keyId: z.string() }).nullable(),
  })
  .openapi('PlacedOrder');
export type PlacedOrder = z.infer<typeof PlacedOrder>;

/** Razorpay Checkout success callback body (LLD 4.3). */
export const PaymentVerifyRequest = z
  .object({ razorpayOrderId: z.string().min(1).max(100), razorpayPaymentId: z.string().min(1).max(100), signature: z.string().min(1).max(200) })
  .openapi('PaymentVerifyRequest');
export const OrderStatusResponse = z.object({ orderId: Uuid, status: z.string() }).openapi('OrderStatusResponse');
