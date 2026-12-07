\set ON_ERROR_STOP on
-- ONLY run in a disposable local PostgreSQL 17 database named marketing_os_fk_regression.
-- No production/recovery connection. All objects are temporary, all data synthetic.
BEGIN;
DO $guard$
BEGIN
  IF current_database() <> 'marketing_os_fk_regression'
    OR current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999
    OR (inet_server_addr() IS NOT NULL AND inet_server_addr() NOT IN ('127.0.0.1'::inet,'::1'::inet)) THEN
    RAISE EXCEPTION 'DISPOSABLE LOCAL PG17 ONLY';
  END IF;
END $guard$;
DO $tests$
DECLARE
  field text;
  rejected boolean;
  n int;
BEGIN
  FOREACH field IN ARRAY ARRAY['content_version_id','audience_segment_id','message_pillar_id','offer_id','cta_id'] LOOP
    CREATE TEMP TABLE fk_parent (id int, workspace_id int, PRIMARY KEY(id,workspace_id)) ON COMMIT DROP;
    INSERT INTO pg_temp.fk_parent VALUES(1,1),(2,1),(3,1);
    EXECUTE format('CREATE TEMP TABLE fk_unsafe(id int PRIMARY KEY,%1$I int,workspace_id int NOT NULL, FOREIGN KEY(%1$I,workspace_id) REFERENCES pg_temp.fk_parent(id,workspace_id) ON DELETE SET NULL) ON COMMIT DROP',field);
    EXECUTE format('CREATE TEMP TABLE fk_retain(id int PRIMARY KEY,%1$I int,workspace_id int NOT NULL, FOREIGN KEY(%1$I,workspace_id) REFERENCES pg_temp.fk_parent(id,workspace_id) ON DELETE NO ACTION) ON COMMIT DROP',field);
    EXECUTE format('CREATE TEMP TABLE fk_detach(id int PRIMARY KEY,%1$I int,workspace_id int NOT NULL, FOREIGN KEY(%1$I,workspace_id) REFERENCES pg_temp.fk_parent(id,workspace_id) ON DELETE SET NULL (%1$I)) ON COMMIT DROP',field);
    INSERT INTO pg_temp.fk_unsafe VALUES(10,1,1);
    INSERT INTO pg_temp.fk_retain VALUES(20,2,1);
    INSERT INTO pg_temp.fk_detach VALUES(30,3,1);
    rejected := false;
    BEGIN DELETE FROM pg_temp.fk_parent WHERE id=1 AND workspace_id=1;
    EXCEPTION WHEN not_null_violation THEN rejected := true; END;
    IF NOT rejected THEN RAISE EXCEPTION '% unsafe source did not reject deletion (23502)',field; END IF;
    EXECUTE format('SELECT count(*) FROM pg_temp.fk_unsafe WHERE %I=1 AND workspace_id=1',field) INTO n;
    IF n<>1 THEN RAISE EXCEPTION '% unsafe failed delete did not preserve row',field; END IF;
    rejected := false;
    BEGIN DELETE FROM pg_temp.fk_parent WHERE id=2 AND workspace_id=1;
    EXCEPTION WHEN foreign_key_violation THEN rejected := true; END;
    IF NOT rejected THEN RAISE EXCEPTION '% NO ACTION did not preserve evidence (23503)',field; END IF;
    EXECUTE format('SELECT count(*) FROM pg_temp.fk_retain WHERE %I=2 AND workspace_id=1',field) INTO n;
    IF n<>1 THEN RAISE EXCEPTION '% evidence row changed',field; END IF;
    rejected := false;
    BEGIN INSERT INTO pg_temp.fk_retain VALUES(21,2,2);
    EXCEPTION WHEN foreign_key_violation THEN rejected := true; END;
    IF NOT rejected THEN RAISE EXCEPTION '% cross-tenant insert accepted',field; END IF;
    DELETE FROM pg_temp.fk_parent WHERE id=3 AND workspace_id=1;
    EXECUTE format('SELECT count(*) FROM pg_temp.fk_detach WHERE %I IS NULL AND workspace_id=1',field) INTO n;
    IF n<>1 THEN RAISE EXCEPTION '% explicit detachment changed tenant or lost row',field; END IF;
    RAISE NOTICE 'PASS %: unsafe 23502, retain 23503, cross-tenant 23503, column-specific detach',field;
    DROP TABLE pg_temp.fk_unsafe,pg_temp.fk_retain,pg_temp.fk_detach,pg_temp.fk_parent;
  END LOOP;
  CREATE TEMP TABLE version_parent(id int,item_id int,workspace_id int,PRIMARY KEY(id,item_id,workspace_id)) ON COMMIT DROP;
  CREATE TEMP TABLE version_link(id int PRIMARY KEY,version_id int,item_id int,workspace_id int NOT NULL,CHECK(version_id IS NULL OR item_id IS NOT NULL),FOREIGN KEY(version_id,item_id,workspace_id) REFERENCES pg_temp.version_parent(id,item_id,workspace_id) ON DELETE NO ACTION) ON COMMIT DROP;
  INSERT INTO pg_temp.version_parent VALUES(1,10,1);
  INSERT INTO pg_temp.version_link VALUES(1,1,10,1);
  rejected := false;
  BEGIN INSERT INTO pg_temp.version_link VALUES(2,1,99,1);
  EXCEPTION WHEN foreign_key_violation THEN rejected := true; END;
  IF NOT rejected THEN RAISE EXCEPTION 'cross-item binding accepted'; END IF;
  rejected := false;
  BEGIN INSERT INTO pg_temp.version_link VALUES(3,1,10,2);
  EXCEPTION WHEN foreign_key_violation THEN rejected := true; END;
  IF NOT rejected THEN RAISE EXCEPTION 'cross-tenant version binding accepted'; END IF;
  -- Recovery catalog: content_item_id is nullable; the validated check closes MATCH SIMPLE's NULL bypass.
  rejected := false;
  BEGIN INSERT INTO pg_temp.version_link VALUES(4,1,NULL,1);
  EXCEPTION WHEN check_violation THEN rejected := true; END;
  IF NOT rejected THEN RAISE EXCEPTION 'version without content item bypassed binding'; END IF;
  INSERT INTO pg_temp.version_link VALUES(5,NULL,NULL,1);
  SELECT count(*) INTO n FROM pg_temp.version_link WHERE id=5 AND version_id IS NULL AND item_id IS NULL AND workspace_id=1;
  IF n<>1 THEN RAISE EXCEPTION 'optional unbound tracking context not preserved'; END IF;
  RAISE NOTICE 'PASS nullable content-item guard and optional unbound context';
  RAISE NOTICE 'PASS stronger content-item and workspace binding';
END $tests$;
ROLLBACK;
