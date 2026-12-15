# CEO AI Thailand: ซื้อ Skill แยกจากค่าสมาชิก

**Development-only candidate.** The Skill QA orchestrator is not deployed as a hosted endpoint,
provisioned as a migration, or connected to live Stripe. This draft also contains a
small source guard for the legacy webhook; it is not deployed.
PR #50 (subscription work) is unchanged. Never copy Stripe credentials, products,
Prices, or database migrations from MeeSamud, Finance Cloud, or Business 24 Steps.

## What this branch demonstrates

- Existing account → choose a named Skill → see full THB amount, tax, and “จ่ายครั้งเดียว ไม่ต่ออายุ”
  before “ซื้อ Skill นี้” → Stripe Checkout → “กำลังยืนยันการชำระ” → server-confirmed unlock.
  Existing subscription and plan-included features are not modified.
- Owner and membership come from a server adapter, not browser input. Catalog, stable
  purchase intent, one-time price, known tax treatment, Stripe account and isolated
  Preview/Sandbox are checked before generating a Checkout URL.
- Only completed and paid sessions are considered. Dedicated signature verification
  and authenticated Stripe API readback must confirm expected Session, Customer, price,
  product, quantity, amount, currency, tax, PaymentIntent and captured charge.
  Pending, wrong or refunded payments grant nothing.
- Double-submit/retries are scoped to the same Checkout slot; database transaction
  required to distinguish separately delivered events from a new purchase.
- Tested with Node fixture suite: `node --test docs/security/qa/ceo-skill-billing/skill-billing.test.mjs`.
  These synthetic tests do not establish Stripe protocol, local PostgreSQL constraints,
  deployed access control, hosted checkout, invoicing, or readiness to accept money.

## Adapter contract and go-live gates

1. Identify an authorized CEO Stripe account and isolated Sandbox. The connector
   exposed an existing B.Training account used by MeeSamud; it did not establish
   a separate authorized CEO context. Read approved Skill list/seller/VAT/reversal
   policy and independently confirm approved one-time THB price and product IDs.
   There are no default Skills or invented live prices in this branch.
2. Bind the product backend to a verified disposable project and exact Preview
   origin before any mutation. This candidate does not implement SQL or gateways.
   Use server-authenticated internal DB operations; restrict clients to effective
   entitlement reads for verified membership, deny all direct client writes.
   Purchase slots must be atomically unique per account/mode/workspace/skill
   while unresolved. Pin offer+Customer on intent; conditionally bind Session,
   record event, session, PaymentIntent and grant in a transaction. Protect against
   double grant from concurrent events and different IDs for one payment.
   Retrying provider create after its retention window is not allowed without
   authoritative session reconciliation. Store only necessary IDs and financial
   figures; do not persist raw payloads or secrets. Provide an audited refund and
   dispute path before launch, preserving the recurring plan.
3. Route Skill checkout to a dedicated signed destination. The inspected subscription
   handler's checkout.session.completed block infers a plan from rounded paid amount
   and does not verify paid status there. A separate destination alone does not
   guarantee event separation on the same Stripe account. Before creating any Skill
   Session on a Stripe account receiving legacy subscription events, verify the
   draft's explicit Skill purchase-kind exclusion and paid-only gate in Sandbox.
   The legacy amount mapping is unchanged; replacing it with trusted session/price
   mapping remains separate hardening. Validate legitimate paid legacy events still work. Do not deploy from this draft to production and do not reuse old static
   Payment Links. Never use success_redirect as proof or represent a Stripe receipt
   as Thai tax invoice without approved verification.
4. Pin Stripe readback API version and record endpoint event version separately.
   Retest actual tax/readback and expansion on the target API version rather than
   assuming fixtures reflect provider behavior. Test against the approved account
   with the chosen one-time Prices, Taxes, Customer binding, restricted key permission
   and a dedicated signing secret. Do not broaden account-wide API versions or
   change existing subscription pricing/secrets to make these tests pass.
5. Exact-SHA, authenticated Preview with tenant A success, B reject/wrong-role,
   separately repeated and concurrent webhooks, duplicate checkout, pending,
   amount/Price mismatch, VAT and expected documents, and cancellation/refund/dispute.
   Review real mobile UX and verify pre-existing plan-included features. Do not open
   Live until these pass; keep new checkout independently disableable, with webhook
   still fulfilling payments started before closing and an approved rollback.

Stripe references: [Checkout fulfillment](https://docs.stripe.com/checkout/fulfillment),
[Checkout Session API](https://docs.stripe.com/api/checkout/sessions/create),
[Stripe webhooks](https://docs.stripe.com/webhooks).

### Expiry and access-source acceptance

- A replacement is allowed only after trusted Session readback matches the exact
  pinned account/mode/intent/customer/amount, shows expired and unpaid, has no
  PaymentIntent, and has no enabled Stripe recovery link. For any linked intent,
  unknown, or complete payment, reconcile without releasing the slot. Implement
  `releaseExpiredIntent` as an atomic scoped compare-and-swap; keep the original
  row, reject if a grant/settlement already exists, and never reuse its ID.
  Atomic reservation after release must return the same replacement for concurrent
  callers, and Stripe create uses the replacement's stable idempotency key.
- Production acceptance must seed independent plan and standalone Skill grant
  sources. Plan changes must not remove a still-valid standalone grant; reversal
  of a standalone grant must not remove access that the plan still includes,
  and a replayed payment must not revive a conclusively reversed grant. These
  database/entitlement cases remain pending, not covered by the expiry mocks.
