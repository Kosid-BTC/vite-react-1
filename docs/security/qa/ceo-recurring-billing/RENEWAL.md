# CEO monthly renewal decision (QA only)

Run `node --test docs/security/qa/ceo-recurring-billing/renewal-policy.test.mjs`.

**Not wired into the existing webhook, not a migration, not a Production approval.**
The contract accepts a normalized, independently read-back Stripe invoice with exactly one verified successful allocation and one recurring line. It does not accept manual paid markings, credits, prorations, disputed/refunded payment, or grants based on the success URL. It will not change legacy rights or skip an unverified billing period. Cancellation/refund revocation, multiple allocations, discounts, tax credits and plan swaps need their own policy.

Production integration still needs signed webhook + pinned account and API readback, trusted exact Checkout-to-workspace mapping (not event metadata), and atomic persistence. The transaction must lock the trusted mapping and current right, deduplicate by account/mode + event and by invoice/payment and subscription/line/period, enforce any paid-through expectation, and write event/entitlement together. Test conflicting commits with separate connections and an authoritative isolated Stripe Sandbox before calling this complete. If an earlier paid period arrives after a later period was held for a gap, replay the held event after reconciling the missing period. Do not acknowledge or drop retryable conflicts silently. Preserve legacy rights during deployment and rollback.

Stripe references: https://docs.stripe.com/billing/subscriptions/webhooks and https://docs.stripe.com/api/invoices/object.
