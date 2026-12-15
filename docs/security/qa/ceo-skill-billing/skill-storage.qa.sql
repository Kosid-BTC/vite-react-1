-- QA review only. Not an application migration. Run only in a disposable, isolated Postgres DB.
BEGIN;
CREATE SCHEMA ceo_skill_qa;
REVOKE ALL ON SCHEMA ceo_skill_qa FROM PUBLIC;
CREATE TABLE ceo_skill_qa.intent (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  skill_id text NOT NULL CHECK (skill_id ~ '^[a-z0-9][a-z0-9_-]{0,63}$'),
  account_id text NOT NULL CHECK (account_id ~ '^acct_[A-Za-z0-9_]{1,200}$'),
  livemode boolean NOT NULL CHECK (livemode = false),
  offer jsonb NOT NULL CHECK (jsonb_typeof(offer) = 'object'),
  session_id text CHECK (session_id ~ '^cs_test_[A-Za-z0-9_]{1,200}$'),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  released_at timestamptz,
  UNIQUE (account_id, livemode, session_id),
  UNIQUE (account_id, livemode, id)
);
CREATE UNIQUE INDEX ceo_skill_qa_open_slot ON ceo_skill_qa.intent
  (account_id, livemode, workspace_id, skill_id) WHERE released_at IS NULL;
CREATE TABLE ceo_skill_qa.purchase (
  account_id text NOT NULL,
  livemode boolean NOT NULL CHECK (livemode = false),
  payment_id text NOT NULL CHECK (payment_id ~ '^pi_[A-Za-z0-9_]{1,200}$'),
  intent_id uuid NOT NULL UNIQUE,
  state text NOT NULL CHECK (state IN ('paid','reversed')),
  PRIMARY KEY (account_id, livemode, payment_id),
  FOREIGN KEY (account_id, livemode, intent_id) REFERENCES ceo_skill_qa.intent(account_id, livemode, id)
);
ALTER TABLE ceo_skill_qa.intent ENABLE ROW LEVEL SECURITY;
ALTER TABLE ceo_skill_qa.purchase ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA ceo_skill_qa FROM PUBLIC;

CREATE FUNCTION ceo_skill_qa.reserve(
  a_account text, a_workspace uuid, a_skill text, a_offer jsonb
) RETURNS TABLE(id uuid, session_id text, can_create_session boolean)
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = pg_catalog AS $$
  -- ON CONFLICT locks the winner; the no-op update returns that row to a concurrent loser.
  INSERT INTO ceo_skill_qa.intent AS i(account_id, livemode, workspace_id, skill_id, offer)
    VALUES(a_account, false, a_workspace, a_skill, a_offer)
    ON CONFLICT (account_id, livemode, workspace_id, skill_id) WHERE released_at IS NULL
      DO UPDATE SET offer = i.offer
      WHERE i.offer = excluded.offer
    RETURNING i.id,i.session_id,i.session_id IS NULL
      AND i.created_at > statement_timestamp() - interval '12 hours';
$$;

CREATE FUNCTION ceo_skill_qa.bind(a_intent uuid,a_account text,a_session text)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = pg_catalog AS $$
  WITH bound AS (
    UPDATE ceo_skill_qa.intent AS i SET session_id = a_session
    WHERE i.id = a_intent AND i.account_id = a_account AND NOT i.livemode
      AND i.released_at IS NULL AND a_session IS NOT NULL
      AND (i.session_id IS NULL OR i.session_id = a_session)
    RETURNING 1
  ) SELECT EXISTS (SELECT 1 FROM bound);
$$;

CREATE FUNCTION ceo_skill_qa.apply_payment(
  a_account text, a_intent uuid, a_session text, a_workspace uuid, a_skill text,
  a_payment text, a_reversal boolean
) RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE
  v_current ceo_skill_qa.purchase%ROWTYPE;
  v_rows integer;
BEGIN
  IF a_reversal IS NULL THEN RETURN 'invalid'; END IF;
  -- Every apply to this intent serializes on the same row, including reversal-before-grant.
  PERFORM 1 FROM ceo_skill_qa.intent AS i
   WHERE i.account_id = a_account AND NOT i.livemode AND i.id = a_intent
     AND i.session_id = a_session AND i.workspace_id = a_workspace AND i.skill_id = a_skill
     AND i.released_at IS NULL
   FOR UPDATE;
  IF NOT FOUND THEN RETURN 'intent_scope_mismatch'; END IF;

  INSERT INTO ceo_skill_qa.purchase(account_id, livemode, payment_id, intent_id, state)
     VALUES (a_account,false,a_payment,a_intent,CASE WHEN a_reversal THEN 'reversed' ELSE 'paid' END)
     ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows = 1 THEN RETURN CASE WHEN a_reversal THEN 'reversed' ELSE 'granted' END; END IF;

  SELECT p.* INTO v_current FROM ceo_skill_qa.purchase p
   WHERE p.account_id = a_account AND NOT p.livemode AND p.payment_id = a_payment;
  IF NOT FOUND OR v_current.intent_id <> a_intent THEN RETURN 'payment_scope_conflict'; END IF;
  IF v_current.state = 'reversed' THEN RETURN 'terminal_reversal'; END IF;
  IF NOT a_reversal THEN RETURN 'duplicate'; END IF;
  UPDATE ceo_skill_qa.purchase AS p SET state = 'reversed'
   WHERE p.account_id = a_account AND NOT p.livemode AND p.payment_id = a_payment AND p.intent_id = a_intent;
  RETURN 'reversed';
END;
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA ceo_skill_qa FROM PUBLIC;
COMMIT;
