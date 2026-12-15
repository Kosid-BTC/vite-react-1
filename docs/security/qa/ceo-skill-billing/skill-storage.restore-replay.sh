#!/usr/bin/env bash
# Isolated local restore drill. No remote database, credentials or Stripe endpoints.
# Production receipts and legacy access are not proven by this drill: the schema has no
# receipt outbox and the legacy row is synthetic. Never reopen Checkout from a stale
# backup until later provider reversals and receipt-idempotency evidence are reconciled.
set -euo pipefail
for cmd in initdb pg_ctl createdb psql pg_dump pg_restore; do
  command -v "$cmd" >/dev/null || { echo "Missing PostgreSQL tool: $cmd" >&2; exit 69; }
done
here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
sandbox="$(mktemp -d /tmp/ceo-sm-XXXXXX)"
trap 'pg_ctl -D "$sandbox/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf -- "$sandbox"' EXIT
initdb -D "$sandbox/data" --auth=trust --username=postgres --no-locale >/dev/null
# Unix socket inside a private mktemp directory. No TCP listener.
pg_ctl -D "$sandbox/data" -l "$sandbox/postgres.log" -o "-k $sandbox -c listen_addresses=''" -w start >/dev/null
export PGHOST="$sandbox" PGUSER=postgres PGPORT=5432
unset PGHOSTADDR PGOPTIONS PGSERVICE PGSERVICEFILE
createdb ceo_seed
createdb ceo_after
psql -X -v ON_ERROR_STOP=1 -d ceo_seed -f "$here/skill-storage.qa.sql" >/dev/null
psql -X -v ON_ERROR_STOP=1 -d ceo_seed -f "$here/skill-storage.assertions.sql" >/dev/null
psql -X -v ON_ERROR_STOP=1 -d ceo_seed >/dev/null <<'SQL'
INSERT INTO ceo_skill_qa.intent(id,workspace_id,skill_id,account_id,livemode,offer,session_id) VALUES
 ('aaaaaaaa-0000-4000-8000-000000000001','11111111-1111-4111-8111-111111111111','legacy-fixture','acct_restore',false,'{}','cs_test_first'),
 ('aaaaaaaa-0000-4000-8000-000000000002','22222222-2222-4222-8222-222222222222','legacy-fixture','acct_restore',false,'{}','cs_test_second');
CREATE TABLE public.synthetic_legacy_plan(workspace_id uuid PRIMARY KEY, plan text NOT NULL);
INSERT INTO public.synthetic_legacy_plan VALUES ('11111111-1111-4111-8111-111111111111','legacy-scale');
INSERT INTO ceo_skill_qa.purchase VALUES
 ('acct_restore',false,'pi_refunded','aaaaaaaa-0000-4000-8000-000000000001','reversed'),
 ('acct_restore',false,'pi_paid','aaaaaaaa-0000-4000-8000-000000000002','paid');
SQL
pg_dump --format=custom --file="$sandbox/seed.dump" ceo_seed
pg_restore --no-owner --exit-on-error --dbname=ceo_after "$sandbox/seed.dump"
psql -X -v ON_ERROR_STOP=1 -d ceo_after <<'SQL'
DO $drill$
DECLARE
  a uuid := '11111111-1111-4111-8111-111111111111';
  b uuid := '22222222-2222-4222-8222-222222222222';
  i uuid := 'aaaaaaaa-0000-4000-8000-000000000001';
  j uuid := 'aaaaaaaa-0000-4000-8000-000000000002';
  account text := 'acct_restore';
BEGIN
  IF ceo_skill_qa.apply_payment(account,i,'cs_test_first',a,'legacy-fixture','pi_refunded',false)
    IS DISTINCT FROM 'terminal_reversal' THEN RAISE EXCEPTION 'restored refund was not terminal'; END IF;
  IF ceo_skill_qa.apply_payment(account,j,'cs_test_second',b,'legacy-fixture','pi_paid',false)
    IS DISTINCT FROM 'duplicate' THEN RAISE EXCEPTION 'restored paid event emitted a new grant/receipt candidate'; END IF;
  IF ceo_skill_qa.apply_payment(account,j,'cs_test_second',a,'legacy-fixture','pi_paid',false)
    IS DISTINCT FROM 'intent_scope_mismatch' THEN RAISE EXCEPTION 'tenant boundary lost'; END IF;
  IF ceo_skill_qa.apply_payment(account,j,'cs_test_second',b,'legacy-fixture','pi_refunded',false)
    IS DISTINCT FROM 'payment_scope_conflict' THEN RAISE EXCEPTION 'payment leaked across tenants'; END IF;
  IF (SELECT plan FROM public.synthetic_legacy_plan WHERE workspace_id = a) IS DISTINCT FROM 'legacy-scale'
    THEN RAISE EXCEPTION 'legacy plan not preserved'; END IF;
  IF (SELECT count(*) FROM ceo_skill_qa.purchase WHERE state='paid') <> 1
    OR (SELECT count(*) FROM ceo_skill_qa.purchase WHERE state='reversed') <> 1
    THEN RAISE EXCEPTION 'restored ledger changed during replay'; END IF;
END
$drill$;
SQL
echo "PASS: isolated dump/restore and 6 replay checks"
