-- Read-only catalog diagnostic. No row data, no DDL/DML.
-- Baseline: recorded migration 20261120130606 and its observed validated Production CHECK.
-- PASS qualifies only this CHECK definition; it is not migration, RLS, or runtime acceptance.
-- Run against an explicitly identified database; treat every non-PASS result as a release blocker.
-- Do not apply the recorded migration until backup, isolated restore and rollback gates pass.
WITH actual AS (
  SELECT pg_get_constraintdef(c.oid) AS definition, c.convalidated AS validated
  FROM pg_catalog.pg_constraint c
  JOIN pg_catalog.pg_class t ON t.oid = c.conrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
  WHERE n.nspname = 'public'
    AND t.relname = 'marketing_behavior_events'
    AND c.conname = 'marketing_behavior_events_topic_check'
    AND c.contype = 'c'
), expected AS (
  SELECT $contract$CHECK ((topic = ANY (ARRAY['business_validation'::text, 'first_customer'::text, 'content_marketing'::text, 'business_systems'::text, 'start'::text, 'side_income'::text, 'money'::text])))$contract$ AS definition
)
SELECT CASE
  WHEN (SELECT count(*) FROM actual) <> 1 THEN 'FAIL_MISSING_OR_AMBIGUOUS'
  WHEN NOT COALESCE((SELECT validated FROM actual LIMIT 1), false) THEN 'FAIL_NOT_VALIDATED'
  WHEN (SELECT definition FROM actual LIMIT 1) IS DISTINCT FROM expected.definition THEN 'FAIL_DEFINITION_DRIFT'
  ELSE 'PASS'
END AS status,
(SELECT definition FROM actual LIMIT 1) AS observed_definition,
expected.definition AS expected_definition
FROM expected;
