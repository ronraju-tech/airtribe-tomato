# T12 spike: delivery partner APIs (Shadowfax, Porter, Borzo, Rapido)

Status: desk research only, and it is not enough to pick the two partners. None of the four publishes open,
self-serve API docs that we could reach; access goes through their sales teams. The comparison below needs a
call with each partner and sandbox credentials, which only the business owner can arrange.

## What public sources say (third-party, read 2026-12-19)

| Partner | Bike, on-demand | Business API | Notes |
|---|---|---|---|
| Shadowfax | Yes for quick commerce; one source calls its bike service fixed, not on-demand | Yes, via merchant account; aggregators list create, cancel, webhook tracking, POD | Strongest coverage claims (18,000+ pin codes) |
| Porter | Yes (bikes in 22+ cities) | "Porter Enterprise" with API integration | Price depends on vehicle, distance and city |
| Borzo | Yes, bikes are its core | API integration for business accounts | Fixed-price 60 minute product; multi-stop |
| Rapido | Bike parcels | No public API found | Phone or app booking only in sources read |

Sources: [ClickPost on Shadowfax](https://www.clickpost.ai/carrier-integration/shadowfax),
[MOVER: Borzo alternatives](https://mover.delivery/blog/borzo-alternatives-in-india),
[Gonukkad: hyperlocal apps](https://www.gonukkad.com/blog/best-hyperlocal-delivery-apps-for-small-businesses-in-india),
[1D2C: quick commerce checklist](https://1d2c.com/blog/building-quick-commerce-checklist). These are vendor and aggregator pages, not partner docs.

## What this means for the build

- The `DeliveryProvider` port in the LLD (quote, createJob, cancelJob, getStatus, verifyWebhook, parseWebhook) covers every capability these partners advertise, so T35 can proceed with the fake 3PL.
- Rapido has no API we could find; drop it from the shortlist unless their sales team offers one.
- Own-rider mode (already in the LLD) is the fallback if partner onboarding is slow.

## Questions for each partner (owner to send)

1. Sandbox access and API docs; webhook events and signature scheme; IP allow list.
2. Bike availability and assignment SLA in the launch city; cancellation fees.
3. Pricing per km and minimums; COD support and remittance timing.
4. Billing model: invoice to the platform, or per restaurant (HLD open question 2).
