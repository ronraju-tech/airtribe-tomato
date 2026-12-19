# T11 spike: Razorpay Route for the platform fee, split settlement and refund reversal

Status: desk research done from Razorpay's docs (read 2026-12-19). The sandbox half of the spike needs a Razorpay
account with Route enabled, which only the business owner can apply for.

## What the docs confirm

- **Split at order creation works.** The Orders API takes a `transfers` array (`account`, `amount` in paise, `currency: "INR"`,
  optional `on_hold`, `on_hold_until`, `notes`). Whatever is not transferred stays with us, so the platform fee is
  `order amount − transfer amount`. Source: [Create transfers from orders](https://razorpay.com/docs/api/payments/route/create-transfers-orders.md).
- **Fees are not netted for us.** Razorpay charges the gateway fee on the full amount and a transfer fee (plus GST) on each
  transfer; our retained amount is what is left after both. The transfer amount must be set with that in mind. Source: [Route FAQs](https://razorpay.com/docs/payments/route/faqs.md).
- **Orders with transfers cannot use `partial_payment`.** Fine for us; we never take part payments.
- **Refund reversal:** `POST /payments/{id}/refund` with `reverse_all: true` recovers the transferred amount from the linked account
  before refunding the customer. With one linked account per order (our case) this covers full refunds. Source: [Refund and reverse transfer](https://razorpay.com/docs/api/payments/route/refund-payments-and-reverse-transfer.md).
- **Partial refunds are unclear.** One page says `reverse_all` works for partial refunds to a single account; another says it cannot be
  used on partial refunds. The safe design is to call the Reverse a Transfer API for the proportional amount, then refund without `reverse_all`.
- **Reversal after settlement** works "as long as there is a floating balance available" in the linked account. Recovery when the balance is short is not documented.
- **Holding settlement:** `on_hold` / `on_hold_until` per transfer can delay a restaurant's payout, which would let us cover the window in which most refunds happen.
- **Webhooks:** `transfer.processed`, `transfer.failed`, `settlement.processed`. No reversal webhook is documented, so reconciliation (T50) must fetch transfers.
- **Eligibility (RBI):** the platform needs domestic turnover above ₹40 lakh in the current or previous financial year, and Razorpay
  discontinued Route on non-compliant accounts from 1 January 2026. Linked accounts must pass penny testing before transfers work.

## Recommendation

Route fits the fee and refund model on paper, with two changes to the LLD:

1. Do partial refunds as an explicit transfer reversal plus a plain refund (not `reverse_all`).
2. Put transfers `on_hold` until delivery plus a short window (for example 24 hours) so post-settlement reversals are rare.

**Risk that decides it:** the turnover rule. A new platform may not qualify for Route yet. If not, the fallback in the task document applies:
collect on our account and pay restaurants out on a schedule (or use Cashfree's split product) behind the same `PaymentProvider` port.

## Needs the owner

- Apply for Route on the Razorpay account and confirm eligibility.
- Ask Razorpay: settlement schedule for linked accounts, negative-balance recovery, transfer fee rate, and whether `reverse_all` supports partial refunds.
- Then run the sandbox checks: order with transfer, capture, full refund with `reverse_all`, partial refund with transfer reversal, and the webhooks for each.
