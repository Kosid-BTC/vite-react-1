# CEO recurring entitlement transaction — isolated QA only

**Not a Supabase migration. Do not run in hosted Development, Staging, or Production.** The only write target is the new `ceo_recurring_billing_qa` schema in a fresh, disposable local database. Neither this schema nor the webhook candidate opens Live Checkout. Do not add it to Data API exposed schemas. It does not read or change `public.workspace_plan`, `workspace_members`, legacy rights, or any Finance Cloud, Marketing OS, or Business 24 Steps data.

## Trusted caller contract

`ceo_recurring_billing_qa.apply_paid_period(event_id text, expected_price text, expected_tax_rate text, decision jsonb)` receives only a `record_paid_period` produced by `../renewal-policy.mjs`, the independently verified Stripe Sandbox event ID, and price/tax from the same trusted server-owned mapping snapshot. Do not pass a raw request or webhook body. First finish signature validation and authoritative invoice/payment readback in the exact Sandbox account. Stage a fixture mapping only; subscription scopes are unique within account and mode and mappings must not be altered by the webhook. Function returns:

- `applied`: event, immutable paid period and QA entitlement committed together.
- `duplicate`: verified identical prior event or an identical invoice delivered under a new event ID; no entitlement write.
- `conflict`: no entitlement change. For stale expectation, reload authoritative state, re-evaluate policy and retry if still eligible. For period gap, retain and reconcile the missing period first; never silently treat a rejected renewal as paid. Unexpected DB errors propagate to force caller retry/alert rather than reporting success.

Workspace/mapping locks serialize changes; different workspaces sharing an account still cannot reuse a provider event, invoice, payment, or line. Mode is false from the incoming decision through storage. Amount constants are exact THB minor units; the policy validates recurring line currency, settlement and tax evidence upstream. Periods must be contiguous and paid-through cannot move backward. A current price/tax change or mapping drift conflicts instead of rewriting existing rights.

No roles are created or granted by setup. The schema, tables, sequence and function revoke PUBLIC. The function uses invoker privileges, so only an explicitly trusted disposable QA harness is in scope. Do not expose this function to user roles. Production needs a separate least-privilege design, migration/backup review, real Sandbox provider E2E, retry/reconciliation operations, and specific release approval.

## Execute automated assertions

Create a completely empty local database on IPv4 loopback named `ceo_recurring_billing_disposable_qa`, with PostgreSQL 17 and a local test owner. Install `pg` into a disposable Node workspace (or point `CEO_QA_PG_MODULE` at that installation). From the source checkout set `CEO_QA_PG_URL` to the test owner's `postgresql://...` loopback DSN via your shell's environment, then run:

```sh
node docs/security/qa/ceo-recurring-billing/db/assertions.mjs
```

The harness refuses non-loopback DSNs and any other database name, applies setup itself, tests true independent connection contention and injected rollback, and leaves only the synthetic QA schema in the disposable database. Dispose of that database after testing. Do not use database roles or credentials from any real environment.
