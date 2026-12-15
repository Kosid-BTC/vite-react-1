# CEO monthly renewal decision (QA only)

Run `node --test docs/security/qa/ceo-recurring-billing/renewal-policy.test.mjs`.

**Not wired into the existing webhook, not a migration, not a Production approval.**
The contract accepts a normalized, independently read-back Stripe invoice with exactly one verified successful allocation and one recurring line. It does not accept manual paid markings, credits, prorations, disputed/refunded payment, or grants based on the success URL. It will not change legacy rights or skip an unverified billing period. Cancellation/refund revocation, multiple allocations, discounts, tax credits and plan swaps need their own policy.

Production integration still needs signed webhook + pinned account and API readback, trusted exact Checkout-to-workspace mapping (not event metadata), and atomic persistence. The transaction must lock the trusted mapping and current right, deduplicate by account/mode + event and by invoice/payment and subscription/line/period, enforce any paid-through expectation, and write event/entitlement together. Test conflicting commits with separate connections and an authoritative isolated Stripe Sandbox before calling this complete. If an earlier paid period arrives after a later period was held for a gap, replay the held event after reconciling the missing period. Do not acknowledge or drop retryable conflicts silently. Preserve legacy rights during deployment and rollback.

Stripe references: https://docs.stripe.com/billing/subscriptions/webhooks and https://docs.stripe.com/api/invoices/object.

## Isolated pipeline evidence

The Acacia adapter uses the Stripe SDK to verify signatures and read back the account, invoice and referenced payment. It must be used only with its pinned SDK/API version and dedicated Sandbox credentials. The database adapter uses the isolated SQL schema in `db/setup.sql`; it does not modify app or legacy entitlement tables. `renewal-integrated.test.mjs` exercises the SDK signature verifier and PostgreSQL with fixture Stripe readbacks, including retry of an out-of-order renewal and cross-workspace metadata ignored. The database assertions separately exercise actual PostgreSQL 17 multi-connection races. None of this proves a hosted endpoint, provider-side readback, delivery routing or a real payment.

Before publishing any endpoint, verify the exact CEO Sandbox account and isolated QA backend, create the server-owned mapping from a verified Checkout/Subscription binding, wire endpoint credentials outside the repository, and run real provider Sandbox first payment, renewal, failure and duplicate delivery. Do not substitute another product's account or database.
