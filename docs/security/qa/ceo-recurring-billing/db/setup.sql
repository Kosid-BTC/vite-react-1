-- Disposable QA database only. Not a migration. No application tables touched.
BEGIN;
CREATE SCHEMA ceo_recurring_billing_qa;
REVOKE ALL ON SCHEMA ceo_recurring_billing_qa FROM PUBLIC;

CREATE TABLE ceo_recurring_billing_qa.checkout_mapping (
  workspace text PRIMARY KEY CHECK (workspace ~ '^[A-Za-z0-9_-]{1,120}$'),
  account text NOT NULL CHECK (account ~ '^acct_[A-Za-z0-9_]{1,115}$'),
  livemode boolean NOT NULL CHECK (livemode IS FALSE),
  customer text NOT NULL CHECK (customer ~ '^cus_[A-Za-z0-9_]{1,116}$'),
  subscription text NOT NULL CHECK (subscription ~ '^sub_[A-Za-z0-9_]{1,116}$'),
  plan text NOT NULL CHECK (plan IN ('growth','scale')),
  price text NOT NULL CHECK (price ~ '^price_[A-Za-z0-9_]{1,114}$'),
  tax_rate text NOT NULL CHECK (tax_rate ~ '^txr_[A-Za-z0-9_]{1,116}$'),
  UNIQUE (account,livemode,subscription)
);
CREATE TABLE ceo_recurring_billing_qa.paid_period (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace text NOT NULL REFERENCES ceo_recurring_billing_qa.checkout_mapping(workspace),
  account text NOT NULL,
  livemode boolean NOT NULL CHECK (livemode IS FALSE),
  customer text NOT NULL,
  subscription text NOT NULL,
  plan text NOT NULL CHECK (plan IN ('growth','scale')),
  price text NOT NULL,
  tax_rate text NOT NULL,
  invoice text NOT NULL CHECK (invoice ~ '^in_[A-Za-z0-9_]{1,117}$'),
  payment text NOT NULL CHECK (payment ~ '^pi_[A-Za-z0-9_]{1,117}$'),
  invoice_line text NOT NULL CHECK (invoice_line ~ '^il_[A-Za-z0-9_]{1,117}$'),
  period_start bigint NOT NULL CHECK (period_start BETWEEN 1 AND 9999999999),
  paid_through bigint NOT NULL CHECK (paid_through BETWEEN 1 AND 9999999999 AND paid_through > period_start),
  net bigint NOT NULL,
  tax bigint NOT NULL,
  total bigint NOT NULL,
  CHECK (net = CASE plan WHEN 'growth' THEN 149000 ELSE 590000 END AND tax = net*7/100 AND total=net+tax),
  UNIQUE (account,livemode,invoice),
  UNIQUE (account,livemode,payment),
  UNIQUE (account,livemode,invoice_line),
  UNIQUE (account,livemode,subscription,period_start),
  UNIQUE (account,livemode,subscription,paid_through)
);
CREATE TABLE ceo_recurring_billing_qa.accepted_event (
  account text NOT NULL,
  livemode boolean NOT NULL CHECK (livemode IS FALSE),
  event_id text NOT NULL CHECK (event_id ~ '^evt_[A-Za-z0-9_]{1,116}$'),
  period_id bigint NOT NULL REFERENCES ceo_recurring_billing_qa.paid_period(id),
  PRIMARY KEY (account,livemode,event_id)
);
CREATE TABLE ceo_recurring_billing_qa.entitlement (
  workspace text PRIMARY KEY REFERENCES ceo_recurring_billing_qa.checkout_mapping(workspace),
  account text NOT NULL,
  livemode boolean NOT NULL CHECK (livemode IS FALSE),
  customer text NOT NULL,
  subscription text NOT NULL,
  plan text NOT NULL CHECK (plan IN ('growth','scale')),
  paid_through bigint NOT NULL CHECK (paid_through BETWEEN 1 AND 9999999999),
  period_id bigint NOT NULL REFERENCES ceo_recurring_billing_qa.paid_period(id)
);

-- Caller has already verified the signature and read back authoritative provider evidence.
-- p_decision is the output of renewal-policy.mjs, never webhook/browser JSON.
-- SERIALIZATION: one mapping lock per workspace, then state/uniqueness checks and all writes together.
CREATE FUNCTION ceo_recurring_billing_qa.apply_paid_period(
  p_event_id text,p_expected_price text,p_expected_tax_rate text,p_decision jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $fn$
DECLARE
  m ceo_recurring_billing_qa.checkout_mapping%ROWTYPE;
  r ceo_recurring_billing_qa.paid_period%ROWTYPE;
  q ceo_recurring_billing_qa.entitlement%ROWTYPE;
  v_receipt bigint;
  v_prior bigint;
  v_start bigint;
  v_end bigint;
  v_net bigint;
  v_tax bigint;
  v_total bigint;
  v_conflict jsonb := '{"status":"conflict","reason":"receipt_identity_conflict"}';
BEGIN
  IF coalesce(p_event_id,'') !~ '^evt_[A-Za-z0-9_]{1,116}$'
     OR jsonb_typeof(p_decision) IS DISTINCT FROM 'object'
     OR p_decision->>'action' IS DISTINCT FROM 'record_paid_period'
     OR p_decision->'livemode' IS DISTINCT FROM 'false'::jsonb
     OR NOT (p_decision ? 'expectedPreviousPaidThrough')
     OR jsonb_typeof(p_decision->'expectedPreviousPaidThrough') NOT IN ('number','null')
     OR jsonb_typeof(p_decision->'periodStart') IS DISTINCT FROM 'number'
     OR jsonb_typeof(p_decision->'paidThrough') IS DISTINCT FROM 'number'
     OR coalesce(p_decision->>'periodStart','') !~ '^[1-9][0-9]{0,9}$'
     OR coalesce(p_decision->>'paidThrough','') !~ '^[1-9][0-9]{0,9}$'
     OR (p_decision->'expectedPreviousPaidThrough'<>'null'::jsonb
         AND coalesce(p_decision->>'expectedPreviousPaidThrough','') !~ '^[1-9][0-9]{0,9}$')
     OR coalesce(p_decision->>'invoice','') !~ '^in_[A-Za-z0-9_]{1,117}$'
     OR coalesce(p_decision->>'payment','') !~ '^pi_[A-Za-z0-9_]{1,117}$'
     OR coalesce(p_decision->>'invoiceLine','') !~ '^il_[A-Za-z0-9_]{1,117}$'
  THEN RETURN '{"status":"conflict","reason":"invalid_decision"}'; END IF;

  v_start := (p_decision->>'periodStart')::bigint;
  v_end := (p_decision->>'paidThrough')::bigint;
  v_prior := (p_decision->>'expectedPreviousPaidThrough')::bigint;
  IF v_end <= v_start THEN RETURN '{"status":"conflict","reason":"invalid_period"}'; END IF;

  SELECT * INTO m FROM ceo_recurring_billing_qa.checkout_mapping
    WHERE workspace=p_decision->>'workspace' FOR UPDATE;
  IF NOT FOUND OR m.livemode IS DISTINCT FROM false
      OR m.account IS DISTINCT FROM p_decision->>'account'
      OR m.customer IS DISTINCT FROM p_decision->>'customer'
      OR m.subscription IS DISTINCT FROM p_decision->>'subscription'
      OR m.plan IS DISTINCT FROM p_decision->>'plan'
      OR m.price IS DISTINCT FROM p_expected_price
      OR m.tax_rate IS DISTINCT FROM p_expected_tax_rate
  THEN RETURN '{"status":"conflict","reason":"scope_mismatch"}'; END IF;

  v_net := CASE m.plan WHEN 'growth' THEN 149000 ELSE 590000 END;
  v_tax := v_net*7/100; v_total := v_net+v_tax;
  IF p_decision->'net' IS DISTINCT FROM to_jsonb(v_net)
    OR p_decision->'tax' IS DISTINCT FROM to_jsonb(v_tax)
    OR p_decision->'total' IS DISTINCT FROM to_jsonb(v_total)
  THEN RETURN '{"status":"conflict","reason":"amount_mismatch"}'; END IF;

  -- Do not allow a changed receipt to be treated as a harmless duplicate.
  SELECT period_id INTO v_receipt FROM ceo_recurring_billing_qa.accepted_event
    WHERE account=m.account AND livemode=m.livemode AND event_id=p_event_id;
  IF FOUND THEN
    SELECT * INTO r FROM ceo_recurring_billing_qa.paid_period WHERE id=v_receipt;
    IF ROW(r.workspace,r.account,r.livemode,r.customer,r.subscription,r.plan,r.price,r.tax_rate,
           r.invoice,r.payment,r.invoice_line,r.period_start,r.paid_through,r.net,r.tax,r.total)
      IS NOT DISTINCT FROM ROW(m.workspace,m.account,m.livemode,m.customer,m.subscription,m.plan,m.price,m.tax_rate,
           p_decision->>'invoice',p_decision->>'payment',p_decision->>'invoiceLine',v_start,v_end,v_net,v_tax,v_total)
    THEN RETURN jsonb_build_object('status','duplicate','paidThrough',r.paid_through); END IF;
    RETURN v_conflict;
  END IF;

  -- Same invoice under another delivery ID may be safely acknowledged only if its receipt is identical.
  SELECT * INTO r FROM ceo_recurring_billing_qa.paid_period
    WHERE account=m.account AND livemode=m.livemode AND invoice=p_decision->>'invoice';
  IF FOUND THEN
    IF ROW(r.workspace,r.customer,r.subscription,r.plan,r.price,r.tax_rate,r.payment,r.invoice_line,r.period_start,r.paid_through,r.net,r.tax,r.total)
      IS DISTINCT FROM ROW(m.workspace,m.customer,m.subscription,m.plan,m.price,m.tax_rate,
           p_decision->>'payment',p_decision->>'invoiceLine',v_start,v_end,v_net,v_tax,v_total)
    THEN RETURN v_conflict; END IF;
    INSERT INTO ceo_recurring_billing_qa.accepted_event(account,livemode,event_id,period_id)
      VALUES(m.account,m.livemode,p_event_id,r.id);
    RETURN jsonb_build_object('status','duplicate','paidThrough',r.paid_through);
  END IF;

  SELECT * INTO q FROM ceo_recurring_billing_qa.entitlement
    WHERE workspace=m.workspace FOR UPDATE;
  IF FOUND AND (q.account,q.livemode,q.customer,q.subscription,q.plan)
       IS DISTINCT FROM (m.account,m.livemode,m.customer,m.subscription,m.plan)
  THEN RETURN '{"status":"conflict","reason":"existing_scope_mismatch"}'; END IF;
  IF q.paid_through IS NOT NULL THEN
    SELECT * INTO r FROM ceo_recurring_billing_qa.paid_period WHERE id=q.period_id;
    IF NOT FOUND OR r.price IS DISTINCT FROM m.price OR r.tax_rate IS DISTINCT FROM m.tax_rate
    THEN RETURN '{"status":"conflict","reason":"existing_price_tax_mismatch"}'; END IF;
  END IF;
  IF q.paid_through IS DISTINCT FROM v_prior
    THEN RETURN '{"status":"conflict","reason":"stale_expectation"}'; END IF;
  IF q.paid_through IS NOT NULL AND (v_start <> q.paid_through OR v_end <= q.paid_through)
    THEN RETURN '{"status":"conflict","reason":"period_gap_or_overlap"}'; END IF;

  INSERT INTO ceo_recurring_billing_qa.paid_period
    (workspace,account,livemode,customer,subscription,plan,price,tax_rate,invoice,payment,invoice_line,period_start,paid_through,net,tax,total)
    VALUES(m.workspace,m.account,m.livemode,m.customer,m.subscription,m.plan,m.price,m.tax_rate,
      p_decision->>'invoice',p_decision->>'payment',p_decision->>'invoiceLine',v_start,v_end,v_net,v_tax,v_total)
    RETURNING id INTO v_receipt;
  INSERT INTO ceo_recurring_billing_qa.accepted_event(account,livemode,event_id,period_id)
    VALUES(m.account,m.livemode,p_event_id,v_receipt);
  INSERT INTO ceo_recurring_billing_qa.entitlement(workspace,account,livemode,customer,subscription,plan,paid_through,period_id)
    VALUES(m.workspace,m.account,m.livemode,m.customer,m.subscription,m.plan,v_end,v_receipt)
  ON CONFLICT (workspace) DO UPDATE SET paid_through=excluded.paid_through,period_id=excluded.period_id;
  RETURN jsonb_build_object('status','applied','paidThrough',v_end);
EXCEPTION WHEN unique_violation THEN
  -- The block rolls back all its writes before returning, including anything preceding the collision.
  RETURN v_conflict;
END;
$fn$;
REVOKE ALL ON ALL TABLES IN SCHEMA ceo_recurring_billing_qa FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA ceo_recurring_billing_qa FROM PUBLIC;
REVOKE ALL ON FUNCTION ceo_recurring_billing_qa.apply_paid_period(text,text,text,jsonb) FROM PUBLIC;
COMMIT;
