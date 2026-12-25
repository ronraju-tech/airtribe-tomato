# PRD: Direct ordering platform for small and medium restaurants

## Product summary

We give small and medium restaurants, from single-outlet places to chains of about 30 outlets, their own branded ordering app and website, with delivery handled by plugged-in third-party logistics (3PL) partners, so they can take orders directly instead of paying 20 to 30%+ per order to aggregators.

**One-line pitch:** “Your own Swiggy, for your brand only, live in weeks, without hiring a tech team.”

The product has four parts that work as one system:

1. **Branded ordering** on Android, iOS and web, with menus, outlet selection, payments and order tracking.
2. **Integrated delivery** that books a rider from a 3PL partner automatically when an order is accepted.
3. **Customer engagement**: push notifications, loyalty points, coupons and targeted offers.
4. **Analytics** on dishes, outlets, customers and campaigns, because the brand owns all of its order data.

The product is sold as a configurable platform, not custom software. Every brand runs on the same codebase with its own logo, colours, menu and rules.

## Problem

Small and medium restaurants rely on Zomato and Swiggy for most delivery orders, and those platforms take a large share of each one. Reported commissions run from about 18% to 35% of order value, before ads, discounts and payment fees ([StartupTalky](https://startuptalky.com/food-delivery-apps-charges), [Inc42](https://inc42.com/buzz/rapido-food-delivery-play-ownly-zomato-swiggy-duopoly)).

The commission is only part of the cost. The bigger problems are:

- **No customer relationship.** The aggregator owns the customer’s phone number, order history and attention. A brand cannot message its own regulars.
- **Paying to reach your own fans.** A customer who searches for the brand by name still costs full commission, and the brand often pays for ads to rank on that same page.
- **Discount pressure.** Platform-run discount programmes push restaurants to fund offers they did not design.
- **Thin data.** Restaurants get summary dashboards, not dish-level, customer-level or campaign-level data they can act on.
- **Dependence.** A ranking change or commission hike can cut a restaurant’s delivery revenue overnight, and the restaurant has no fallback channel.

## Target customers

The product serves any independent restaurant or regional brand with steady delivery demand, from a single outlet to about 30 outlets. It comes in three tiers so a small place does not pay for chain features. Above about 30 outlets, brands usually build in-house.

| Tier | Who it fits | What is included | Pricing approach |
| --- | --- | --- | --- |
| Starter | Single-outlet restaurants, cafes, bakeries, small cloud kitchens | Branded web ordering and WhatsApp ordering (no app store app), 3PL delivery, QR codes, coupons, basic reports | No setup fee; low monthly fee plus a per-order fee |
| Growth | 2 to 5 outlets, or a busy single outlet with a loyal base | Everything in Starter, plus native Android and iOS apps, loyalty points, push campaigns, customer segments | Setup fee plus monthly fee per outlet |
| Chain | 6 to 30 outlets, multi-city brands | Everything in Growth, plus multi-outlet routing, central menu, POS integration, advanced analytics, optional managed marketing | Custom fee per outlet plus a per-order fee |

| Persona | Who they are | What they want |
| --- | --- | --- |
| Owner | Runs one outlet or a whole brand, watches margins weekly | Lower commission spend, a channel they control, setup without a tech team |
| Marketing lead | Often the owner, one staff member or an agency | Reach regulars directly, run offers, see what worked |
| Outlet manager | Runs the kitchen and dispatch at one outlet | One screen for all orders, riders that show up on time |
| End customer | A regular who already likes the restaurant | Fast ordering, reliable delivery, rewards for loyalty |

Good-fit categories include neighbourhood restaurants with a strong local following, healthy QSR, regional cuisine, bakeries and dessert shops, cafes, and cloud-kitchen brands. The best fits have many repeat customers and an average order of about ₹300 or more. A single outlet saves less in absolute terms, so the Starter tier must be cheap and need almost no setup.

## Core product (MVP)

The MVP covers the full order loop for delivery and pickup across all of a brand’s outlets, with basic marketing and reporting.

### 1. Customer ordering app and website

- White-label Android and iOS apps and a web ordering site, published under the brand’s name.
- Menu with photos, modifiers, combos, outlet-specific prices and stock-out toggles.
- Automatic outlet selection by delivery address, with serviceability zones per outlet.
- Delivery, takeaway and scheduled orders.
- UPI, cards, wallets and cash on delivery through a payment gateway.
- Live order and rider tracking, reorder in one tap, saved addresses.

### 2. Integrated delivery (3PL)

- When the outlet accepts an order, the system books a rider from a hyperlocal partner (such as Shadowfax, Porter, Borzo or Rapido) through their APIs.
- Rules choose a partner by price, ETA and reliability, and fall back to a second partner if no rider is assigned in a set time.
- Option to use the brand’s own riders for nearby orders.
- Delivery fee shown to the customer can be fixed, distance-based or free above an order value.

### 3. Outlet and brand console

- Order inbox per outlet, with sound alerts, accept/reject and prep timers.
- Ideally one tablet for all channels, so staff do not juggle many devices. The MVP should integrate with common POS systems (for example Petpooja) rather than replace them.
- Central menu management that pushes to all outlets.

### 4. CRM and marketing

- Customer profiles with order history, favourite dishes and lifetime value.
- Push notifications, SMS and WhatsApp campaigns to segments (for example “ordered 3+ times, none in 30 days”).
- Coupons, loyalty points and a referral programme.
- In-store QR codes and packaging inserts that move aggregator customers to the brand app.

### 5. Analytics

- Sales by outlet, hour, channel and dish.
- Repeat rate, cohort retention and customer segments.
- Campaign results: orders, revenue and cost per campaign.
- Delivery performance by 3PL partner: assignment time, delivery time, failures.

## Expanded ideas and roadmap

The product grows from “cheaper delivery channel” into the brand’s operating system for its customers. Each phase starts only when the previous one hits its gate.

1. **Phase 1: Launch (months 0 to 4).** Ordering apps and web, one or two 3PL partners, outlet console, coupons, basic analytics. Gate: 10 paying restaurants (at least 3 of them chains), direct orders at 10% of their delivery volume.
2. **Phase 2: Retention engine (months 4 to 9).** Loyalty tiers, WhatsApp ordering and campaigns, automated win-back journeys, referral rewards, multi-3PL routing. Gate: 30-day repeat rate on direct orders above the brand’s aggregator repeat rate.
3. **Phase 3: Beyond delivery (months 9 to 15).** QR dine-in ordering and payment, table reservations, catering and bulk orders, gift cards, subscriptions or meal plans (strong fit for healthy QSR).
4. **Phase 4: Intelligence and reach (15 months+).** Demand forecasting per outlet, menu engineering suggestions, AI-written campaign copy, ONDC listing so the brand’s menu also appears in other buyer apps, and corporate meal programmes.

Other ideas worth testing:

- **Shared logistics pool.** Pool delivery volume across all client brands in a city to negotiate lower 3PL rates than any single chain gets.
- **Growth-as-a-service.** An optional managed marketing package, because most small chains lack the staff to run campaigns.
- **Aggregator order sync.** Pull Zomato and Swiggy orders into the same console (via POS partners) so the brand sees all channels in one place.

## Business model and unit economics

The direct channel costs a brand roughly half of what an aggregator order costs, but only if the brand brings its own customers. The figures below are illustrative estimates for a ₹500 order, to be validated with pilot data.

| Cost per ₹500 order | Aggregator | Direct app |
| --- | --- | --- |
| Commission or platform fee | ₹125 (25%) | ₹15 (3% platform fee) |
| Payment processing | included or \~2% | ₹10 (\~2%) |
| Delivery | included | ₹35 to ₹70 by distance, part recovered from the customer fee |
| Discounts and ads | often ₹25 to ₹75 | the brand’s own offers, often ₹25 to ₹50 |
| **Approximate total cost** | **₹150 to ₹200** | **₹60 to ₹110** |

Sources: commission range from [StartupTalky](https://startuptalky.com/food-delivery-apps-charges) and [Inc42](https://inc42.com/buzz/rapido-food-delivery-play-ownly-zomato-swiggy-duopoly); 3PL cost of ₹35 to ₹70 per order from a vendor estimate ([Digittrix](https://www.digittrix.com/blogs/best-last-mile-delivery-food-in-india-2026-comparison-pricing-for-b2c-b2b)).

**Proposed pricing (hypothesis to test):**

- One-time setup fee for app store publishing, branding and menu onboarding.
- Monthly subscription per outlet, covering apps, console, CRM and analytics.
- A small per-order fee (2 to 3%) on direct orders, so the vendor earns more only when the brand does.
- Optional add-ons: managed marketing, custom features, premium analytics.

The main sales argument is payback: a restaurant that moves 15% of its delivery orders to direct should cover the platform cost within a few months. The exact break-even depends on the restaurant’s volume, order value and tier.

## Pros

**For the restaurant**

- **Higher margin per order**, roughly ₹50 to ₹90 more on a ₹500 order (see unit economics).
- **Owns the customer**: phone numbers, order history and consent to market to them.
- **Repeat business on its own terms**: loyalty, offers and messages that the brand designs.
- **Better data** to cut slow dishes, staff outlets by hour and judge each campaign.
- **Less dependence** on one or two platforms, and a fallback if commissions rise.
- **A stronger brand**: its own app signals a serious, established brand, even for a single outlet.

**For the platform business**

- **Recurring revenue** from subscriptions plus usage fees.
- **One codebase, many brands**, so each new client costs little to launch.
- **High switching cost** once a brand’s customers and loyalty points live on the platform.
- **Network effects in logistics**: more brands in a city means better 3PL rates for all.
- **Clear, measurable value**: the commission saved is easy to show on a monthly report.

## Cons and risks

The biggest risk is that the brand’s app gets downloaded but not used: savings only appear if customers actually order direct.

| Risk | Why it matters | Mitigation |
| --- | --- | --- |
| Low customer adoption | Customers default to Zomato and Swiggy, where all their restaurants are | Direct-only offers, loyalty, QR codes on packaging, web ordering with no install needed |
| Customer acquisition cost | Every direct customer has to be won by the brand, not the platform | Target existing regulars first; measure cost per acquired customer against commission saved |
| Delivery reliability | 3PL riders can be late or unassigned at peak hours, and the brand takes the blame | Multi-partner fallback, own riders for short trips, clear ETAs, fast refunds |
| Support burden moves to the brand | Refunds, missing items and complaints now come to the restaurant | Built-in support flows, auto-refund rules, a vendor support desk |
| Aggregator reaction | Platforms may lower ranking or push parity rules on brands that steer customers away | Keep aggregators as a discovery channel; avoid aggressive messaging inside aggregator packaging |
| Ongoing cost for small restaurants | Subscription fees hurt if direct volume stays low | A low-cost Starter tier, usage-heavy pricing, a pilot period with clear success criteria |
| Competition | POS vendors, ONDC, Shiprocket fastrr and Rapido’s Ownly offer cheaper channels | Win on retention tools, data and service, not on ordering alone |
| Product sprawl for the vendor | Custom requests from each brand can break the one-codebase model | Configurable platform; custom work priced separately or declined |

Competitor context: ONDC claims commissions of about 8 to 11% versus 25 to 35% on aggregators ([ONDC](https://ondc.org/pages/food-and-beverages.html)). Rapido’s [Ownly](https://inc42.com/buzz/rapido-food-delivery-play-ownly-zomato-swiggy-duopoly) charges restaurants a flat ₹10 to ₹25 delivery fee with zero commission. [Shiprocket fastrr](https://yourstory.com/2026/10/shiprockets-fastrr-food-commerce-restaurant-partnerships) launched direct-ordering and marketing tools for restaurants in October 2026.

## Why small and medium restaurants have not already done this

Most small and medium restaurants know aggregator commissions hurt, but building a direct channel has historically been expensive, slow and risky for a business with one to twenty outlets. The barriers fall into six groups.

1. **Cost and skills.** A custom app with delivery and CRM can cost tens of lakhs to build and needs ongoing maintenance. Small restaurants have no CTO and no product team, and agencies often deliver an app that nobody updates.
2. **Logistics was the hard part.** Until hyperlocal 3PLs offered reliable on-demand APIs, a direct channel meant hiring and managing riders. A fleet is uneconomical at small-restaurant volumes, so delivery stayed with aggregators.
3. **The demand problem.** Aggregators bring new customers; a brand app only serves people who already know the brand. Owners fear building an app that gets 50 downloads and 5 orders a week, and many earlier attempts ended exactly that way. A single outlet feels this most, since its customer base is smallest.
4. **Marketing is a full-time job.** A direct channel only works if someone runs push campaigns, loyalty and offers every week. Small teams are busy running kitchens, so the channel goes quiet.
5. **Operational fear.** Owning delivery means owning every late order, cold food and refund. Aggregators absorb much of that support work today.
6. **Fear of retaliation and habit.** Owners worry that pushing customers off the platforms will hurt their ranking there. Aggregators are also simply easier: one tablet, one payout, no setup.

**What has changed.** Hyperlocal 3PL APIs are now common, UPI makes payments cheap, WhatsApp is a mass-market messaging channel, and white-label platforms let one codebase serve many brands. Restaurant associations have also become more vocal about commissions, and new zero-commission entrants such as ONDC and Rapido’s Ownly have made “leave the aggregators” a mainstream idea. That makes a managed, affordable direct channel realistic for small and medium restaurants for the first time.

**Implication for the product.** Selling software is not enough. The offer has to remove each barrier: low upfront cost, delivery that works on day one, built-in tools to move existing customers across, and optional hands-on marketing support.

## Success metrics, non-goals and open questions

**Success metrics (per client restaurant, first 6 months)**

| Metric | Target |
| --- | --- |
| Direct orders as a share of delivery orders | 15% by month 6 |
| 30-day repeat rate, direct customers | Above the brand’s aggregator repeat rate |
| Rider assigned within 5 minutes of acceptance | 95% of orders |
| Commission saved vs. platform cost | At least 3x |
| Client churn after year 1 | Under 10% |

**Non-goals for the MVP**

- Running our own rider fleet.
- Replacing the restaurant’s POS or kitchen display system.
- A multi-restaurant marketplace app; each app serves one brand.
- Fully custom builds per client.

**Open questions**

- [ ] What pricing mix (setup, subscription, per-order fee) do pilot chains accept?
- [ ] Which 3PL partners give the best peak-hour reliability in our launch cities?
- [ ] Do we offer managed marketing ourselves or through agency partners?
- [ ] Should we list client brands on ONDC from day one for extra reach?
- [ ] Which POS systems must we integrate with first to win our target chains?

## Sources

- [StartupTalky: food delivery app charges](https://startuptalky.com/food-delivery-apps-charges) (2022)
- [Inc42: Rapido’s Ownly food delivery play](https://inc42.com/buzz/rapido-food-delivery-play-ownly-zomato-swiggy-duopoly) (June 2025)
- [YourStory: Shiprocket fastrr restaurant partnerships](https://yourstory.com/2026/10/shiprockets-fastrr-food-commerce-restaurant-partnerships) (October 2026)
- [Digittrix: last-mile food delivery pricing](https://www.digittrix.com/blogs/best-last-mile-delivery-food-in-india-2026-comparison-pricing-for-b2c-b2b) (vendor blog, June 2026)
- [ONDC: food and beverages](https://ondc.org/pages/food-and-beverages.html)
