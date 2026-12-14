-- Run after skill-storage.qa.sql in an empty disposable DB as its owner.
BEGIN;
DO $test$
DECLARE
  a uuid := '11111111-1111-4111-8111-111111111111';
  b uuid := '22222222-2222-4222-8222-222222222222';
  first_id uuid;
  other_id uuid;
  offer jsonb := '{"fixture":"one"}';
  account text := 'acct_fixtureCEO';
BEGIN
  SELECT id INTO STRICT first_id FROM ceo_skill_qa.reserve(account,a,'skill-demo',offer);
  IF NOT EXISTS (SELECT 1 FROM ceo_skill_qa.reserve(account,a,'skill-demo',offer) r
                        WHERE r.id = first_id AND r.can_create_session) THEN RAISE EXCEPTION 'intent replay'; END IF;
  IF EXISTS (SELECT 1 FROM ceo_skill_qa.reserve(account,a,'skill-demo','{"fixture":"two"}')) THEN
    RAISE EXCEPTION 'changed offer replaced pinned intent'; END IF;
  SELECT id INTO STRICT other_id FROM ceo_skill_qa.reserve(account,b,'skill-demo',offer);
  IF first_id = other_id THEN RAISE EXCEPTION 'tenant slots mixed'; END IF;
  IF ceo_skill_qa.bind(first_id,account,'cs_test_first') IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'initial session bind'; END IF;
  IF ceo_skill_qa.bind(first_id,account,'cs_test_unexpected') IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'immutable session binding'; END IF;
  IF ceo_skill_qa.bind(other_id,account,'cs_test_other') IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'other tenant session binding'; END IF;
  IF ceo_skill_qa.apply_payment(account,first_id,'cs_test_first',b,'skill-demo','pi_demo',false)
    IS DISTINCT FROM 'intent_scope_mismatch' THEN RAISE EXCEPTION 'cross-tenant grant'; END IF;
  IF ceo_skill_qa.apply_payment(account,first_id,'cs_test_first',a,'skill-demo','pi_demo',true)
    IS DISTINCT FROM 'reversed' THEN RAISE EXCEPTION 'reversal tombstone missing'; END IF;
  IF ceo_skill_qa.apply_payment(account,first_id,'cs_test_first',a,'skill-demo','pi_demo',false)
    IS DISTINCT FROM 'terminal_reversal' THEN RAISE EXCEPTION 'late grant reactivated'; END IF;
  IF ceo_skill_qa.apply_payment(account,other_id,'cs_test_other',b,'skill-demo','pi_demo',false)
    IS DISTINCT FROM 'payment_scope_conflict' THEN RAISE EXCEPTION 'payment reused by another tenant'; END IF;
  IF ceo_skill_qa.apply_payment(account,other_id,'cs_test_other',b,'skill-demo','pi_distinct',false)
    IS DISTINCT FROM 'granted' THEN RAISE EXCEPTION 'separate grant failed'; END IF;
  IF ceo_skill_qa.apply_payment(account,other_id,'cs_test_other',b,'skill-demo','pi_distinct',false)
    IS DISTINCT FROM 'duplicate' THEN RAISE EXCEPTION 'repeated grant not idempotent'; END IF;
  IF ceo_skill_qa.apply_payment(account,other_id,'cs_test_other',b,'skill-demo','pi_wrong',false)
    IS DISTINCT FROM 'payment_scope_conflict' THEN RAISE EXCEPTION 'one intent granted twice'; END IF;
  IF ceo_skill_qa.apply_payment(account,other_id,'cs_test_other',b,'skill-demo','pi_distinct',true)
    IS DISTINCT FROM 'reversed' THEN RAISE EXCEPTION 'reversal after grant failed'; END IF;
  IF EXISTS (SELECT 1 FROM ceo_skill_qa.purchase WHERE state = 'paid') THEN
    RAISE EXCEPTION 'paid row survived reversals'; END IF;
END
$test$;
ROLLBACK;
