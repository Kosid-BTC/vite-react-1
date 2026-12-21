-- Read-only metadata preflight; target ONLY Marketing OS Development roprejhnhoaqlctltwfs.
-- Verify target in dashboard/connector before running. Not a migration or tenant test.
-- False auth grants must not be "fixed" with blanket grants; qualify the intended RPC/API access model.
WITH rpc AS (
 SELECT p.oid, p.oid::regprocedure::text AS signature, p.prosecdef,
        has_function_privilege('authenticated',p.oid,'EXECUTE') AS auth_execute,
        has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
        (SELECT count(*) FROM pg_depend d WHERE d.refclassid='pg_proc'::regclass AND d.refobjid=p.oid) AS catalog_dependents,
        (SELECT count(*) FROM pg_proc q JOIN pg_namespace n ON n.oid=q.pronamespace
          WHERE n.nspname IN ('public','marketing_os') AND q.oid<>p.oid AND q.prokind='f'
          AND q.prosrc ILIKE '%ensure_default_workspace%') AS textual_callers,
        p.prosrc ILIKE '%order by%limit 1%' AS implicit_first_selection,
        p.prosrc ILIKE '%create_workspace(%' AS implicit_creation
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='public' AND p.proname='ensure_default_workspace' AND p.pronargs=0
), relations AS (
 SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity,
        has_table_privilege('authenticated',c.oid,'SELECT') AS auth_select,
        has_table_privilege('authenticated',c.oid,'INSERT') AS auth_insert,
        has_table_privilege('authenticated',c.oid,'UPDATE') AS auth_update,
        has_table_privilege('authenticated',c.oid,'DELETE') AS auth_delete,
        (SELECT count(*) FROM pg_policy p WHERE p.polrelid=c.oid) AS policy_count
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relname IN ('workspaces','workspace_members','workspace_state')
)
SELECT current_user AS audit_session,
       current_setting('server_version') AS pg_version,
       (SELECT jsonb_build_object('superuser',rolsuper,'createdb',rolcreatedb,'createrole',rolcreaterole,'bypassrls',rolbypassrls)
          FROM pg_roles WHERE rolname=current_user) AS role_flags,
       COALESCE((SELECT jsonb_agg(to_jsonb(rpc)) FROM rpc),'[]'::jsonb) AS legacy_rpc,
       COALESCE((SELECT jsonb_agg(to_jsonb(relations) ORDER BY relname) FROM relations),'[]'::jsonb) AS workspace_grants,
       CASE WHEN EXISTS (SELECT 1 FROM rpc WHERE auth_execute AND (implicit_first_selection OR implicit_creation))
            THEN 'FAIL_LEGACY_RPC_REACHABLE' ELSE 'UNVERIFIED_RUNTIME_REQUIRED' END AS explicit_workspace_gate;
