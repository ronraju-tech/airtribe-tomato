import { Paise, Uuid } from './common.js';
import { OrderDelivery } from './delivery.js';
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

/** GET /v1/store/orders/{orderId}: the customer's own order (LLD 4.3). Rider info joins with the delivery phase. */
export const StoreOrder = z
  .object({
    id: Uuid, number: z.string(), outletId: Uuid, type: z.enum(['delivery', 'takeaway']), status: z.string(), paymentMethod: z.enum(['online', 'cod']),
    createdAt: z.string(), acceptedAt: z.string().nullable(), prepTimeMin: z.number().int().nullable(), customerNote: z.string().nullable(),
    subtotalPaise: Paise, discountPaise: Paise, packagingPaise: Paise, deliveryFeePaise: Paise, taxPaise: Paise, totalPaise: Paise,
    address: z.object({ label: z.string().nullable().optional(), line1: z.string(), line2: z.string().nullable().optional(), landmark: z.string().nullable().optional(), pincode: z.string().nullable().optional() }).nullable(),
    lines: z.array(z.object({ itemId: Uuid, name: z.string(), qty: z.number().int(), unitPricePaise: Paise, lineTotalPaise: Paise, modifiers: z.array(z.object({ id: Uuid, name: z.string(), pricePaise: Paise })) })),
    timeline: z.array(z.object({ status: z.string(), at: z.string() })),
    delivery: OrderDelivery.nullable(),
  })
  .openapi('StoreOrder');
export type StoreOrder = z.infer<typeof StoreOrder>;
