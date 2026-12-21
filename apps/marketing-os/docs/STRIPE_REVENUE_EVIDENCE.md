# Stripe revenue evidence — offline acceptance contract

Status: QA only / runtime NOT CONFIGURED. No new UI, live credentials, DB changes,
direct access to CEO AI user/auth tables, or production deploy. Recovery-first
and locked V4 gates remain mandatory. This is not an authorization to enable
Stripe Checkout or Marketing OS cross-project access.

## Source and destination

- Payment source: website checkout and subscription fulfillment, tracked in the
  separate website billing recovery PR Kosid-B/vite-react#498. Checkout intent,
  signed webhook, exact price/account/mode validation, and invoice deduplication
  must pass signed Sandbox E2E on the release revision. The ledger's
  recorded_at is ingestion time, not Stripe payment time; its total includes VAT
  and it is not a reconciled sales ledger.
- Exporter: independently authorized server-side Stripe restricted read key,
  pinned dedicated CEO AI account, product/price IDs and catalog digest.
  Read complete paginated provider evidence; reconcile settled payment allocations
  to invoice and product, actual tax components, successful refunds and realized
  dispute losses, excluding non-Stripe/out-of-band paid invoices, test mode,
  other products and failed or pending payments. Unresolved or ambiguous records
  must make the export incomplete. No user identities exported.
- Marketing OS: after the recovery gate, bind the owner-authorized destination
  workspace server-side. Load only the signed aggregate from a protected,
  monotonic snapshot registry (reject replay/regression/revoked mappings).
  Keep the signing key in separate server-only secrets storage, with rotation.
  Validate signature, expected scope, freshness, explicit contiguous coverage,
  and closed reconciliation before calling the calculation. Never accept
  browser-submitted reports or expose an endpoint that signs arbitrary data.
  This script checks an evidence boundary offline; cryptographic provenance alone
  is not evidence that reconciliation or ownership checks actually ran.

## Monetary policy (proposed internal cash-sales KPI, not accounting revenue)

- Minor units: THB satang; Bangkok reporting calendar.
- Paid cash sales excluding VAT = collected gross less actual VAT, less successful
  refunds excluding actual returned VAT, less non-overlapping realized dispute
  loss excluding VAT. Open disputes shown separately. Stripe fees and payout
  timing are separate, not netted into sales. Refunds belong to the actual
  refund period, including prior-period receipts; revenue can therefore be negative.
- Annual target supplied from the approved private plan at runtime (not in this
  public repository). Percent = reconciled cash sales / annual target; distinguish
  it from MRR, accrual revenue, payouts and GA4 estimated conversion.
- Month target pacing is a separate planning input; do not claim a linear
  benchmark is the owner-approved growth ramp.
- Return UNVERIFIED and null actual/progress for missing/unreconciled/stale
  evidence. Zero is meaningful only for a fully reconciled covered period.
  A future year's actual is unavailable. Coverage ends at a Bangkok day boundary,
  exclusive, with monthly buckets for every covered month including zero.
- No client identifiers, raw invoices, payment method data, emails or UTM values
  cross into Marketing OS. Count-based acquisition/attribution remains a separate
  verified data contract; missing attribution stays unknown.

## Safe execution sequence

1. Confirm separate Stripe account/Sandbox and owner-approved recurring catalog,
   annual offer and VAT display; don't change shared account settings or old links.
2. Store restricted test credentials and signing secret in the existing QA vault.
   Verify exact account/mode and webhook API version (PR 498 currently pins legacy
   Acacia versions). Run hosted test checkout, renewal, failure, cancel,
   refund/dispute, ordering/replay, two tenants, and reconciliation. Prove public
   success URL cannot grant entitlement. Fix lifecycle gaps before production.
3. Independently verify refund/dispute/fraud and cancellation/retry behavior.
   Keep accepting valid existing webhook deliveries when new checkouts are paused.
4. Run read-only exporter against Sandbox; reconcile all pages and known reversals,
   sign fixture-free aggregates. Verify Marketing OS owner mapping, recovery and
   security checks first; connect only the verified server-side aggregate contract.
5. Run full CI, exact-SHA authenticated Preview, locked V4 visual and isolation
   tests; only then request production acceptance. Preserve existing member
   entitlements and never open public Marketing OS registration automatically.

Offline test: from apps/marketing-os/scripts:
`node verify-stripe-revenue-evidence.mjs`. Synthetic fixtures only; no
actual transaction, reconciliation, signed Stripe webhook, or runtime integration
was exercised by these tests.
