# Billing security candidate — acceptance blockers
Status: BLOCKED for production; sandbox checkout API only. Do not deploy to the existing production Supabase project or run production deployment workflows.
## Source identity
Root package ceo-ai-thailand; wrangler.jsonc configures ceoaithailand.org and project waigsnxhrlwtiotspaim. apps/marketing-os is a separate Next.js application. Actual deployed SHA remains UNVERIFIED. Do not sync fork.
## Changes
Checkout accepts monthly Growth 1490 THB and Advanced 5900 THB (legacy internal scale identifier); no new Stripe Product or Price creation. Free requires no checkout. Existing legacy Starter/yearly subscriptions must not be altered by this candidate. Requires explicit sandbox flag, test key, isolated QA project ref, exact HTTPS QA origin, verified user, owner AND membership, existing test Price IDs, validated currency/amount/interval and stable UUID request ID. The idempotency key protects retries of the same logical request only; duplicate subscriptions across distinct requests remain a blocker. Production live keys deliberately rejected.
## Remaining implementation (do not mark complete)
- Frontend integration: stable requestId per checkout attempt, monthly plan mapping, preserve existing users; do not expose live links in QA. No frontend changes in this commit.
- Existing stripe-webhook uses signed raw body but writes client-editable workspace_state, handles checkout and invoice separately, guesses plan from amount and uses read/modify/write dedup. Replace with transactionally unique event/invoice ledger, trusted checkout/customer/subscription mapping and server-owned workspace_plan; verify payment status, price, currency, account and environment. Handle async payment, ordering, cancellation and reconciliation. Do not deploy old webhook to QA with real customer data.
- Customer portal: authorize workspace owner and use server-owned customer mapping. No confirmed portal implementation at inspected path.
- Audit workspace_plan and workspace_members schema, RLS/RPC, effective privileges; preserve existing memberships and legacy plan rights; no business-24steps migrations.
- Marketing OS middleware verifies getUser; tenant access still requires runtime proof. No new identity/data sharing.
## QA configuration (names only)
BILLING_QA_ENABLED=true, BILLING_QA_ORIGIN (approved non-production HTTPS preview), BILLING_QA_PROJECT_REF (isolated project), STRIPE_SECRET_KEY (test), STRIPE_GROWTH_MONTHLY_PRICE_ID, STRIPE_ADVANCED_MONTHLY_PRICE_ID (existing sandbox prices). Never log values of secrets. No live price IDs in sandbox.
## Acceptance evidence required
G01 partial static identity; G02–G12 UNVERIFIED, except known blockers above. Test unauthenticated, invalid body, non-owner member, tenant B, DB errors, wrong origin/project/key, wrong price/currency/interval, stable request retries, duplicate subscription attempts, webhook replay/concurrency, invalid signature, cancellation ordering, portal authorization, legacy entitlement preservation. Run build/lint/typecheck/regression and Edge Function checks; backup and isolated restore before DDL; exact-SHA preview; separate release approval. No runtime tests executed by this change.
## Rollback
Do not merge this candidate until frontend and backend integration is complete. For development only, revert the checkout change and documentation by reviewed PR; no production rollback needed because no deployment was requested or performed.
