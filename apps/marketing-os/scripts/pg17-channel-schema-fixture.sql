\set ON_ERROR_STOP on
create role anon nologin;
create role authenticated nologin;
create table public.workspaces (id uuid primary key);
create table public.channels (id uuid primary key, org_id uuid not null, name text not null);
insert into public.channels values ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000004','legacy');
create table public.marketing_tracking_links (id uuid primary key, workspace_id uuid not null references public.workspaces(id));
create table public.marketing_content_versions (id uuid primary key, workspace_id uuid not null references public.workspaces(id), unique(id,workspace_id));
create table public.marketing_audience_segments (id uuid primary key, workspace_id uuid not null references public.workspaces(id), unique(id,workspace_id));
create table public.marketing_message_pillars (id uuid primary key, workspace_id uuid not null references public.workspaces(id), unique(id,workspace_id));
create table public.marketing_offers (id uuid primary key, workspace_id uuid not null references public.workspaces(id), unique(id,workspace_id));
create table public.marketing_ctas (id uuid primary key, workspace_id uuid not null references public.workspaces(id), unique(id,workspace_id));
create function public.is_member(w uuid) returns boolean language sql stable as $$ select w::text = current_setting('fixture.workspace', true) $$;
create function public.can_edit_workspace(w uuid) returns boolean language sql stable as $$ select public.is_member(w) $$;
\ir ../../../supabase/migrations/20260909062000_marketing_os_schema_contract_v5.sql
\ir ../../../supabase/migrations/20260909062000_marketing_os_schema_contract_v5.sql
insert into public.workspaces values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
insert into public.marketing_channels(workspace_id,name) values ('00000000-0000-0000-0000-000000000001','A'),('00000000-0000-0000-0000-000000000002','B');
insert into public.marketing_content_versions values ('00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000001');
insert into public.marketing_tracking_links values ('00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000005',null,null,null,null);
set role authenticated;
select set_config('fixture.workspace','00000000-0000-0000-0000-000000000001',false);
do $$ begin
  if (select count(*) from public.marketing_channels) <> 1 or not exists (select 1 from public.marketing_channels where name='A') then raise exception 'fixture RLS read scope'; end if;
  begin
    insert into public.marketing_channels(workspace_id,name) values ('00000000-0000-0000-0000-000000000002','forbidden');
    raise exception 'fixture RLS accepted cross workspace';
  exception when insufficient_privilege then null; end;
  insert into public.marketing_channels(workspace_id,name) values ('00000000-0000-0000-0000-000000000001','allowed');
end $$;
reset role;
delete from public.marketing_content_versions where id='00000000-0000-0000-0000-000000000005';
do $$ begin
  if has_table_privilege('anon','public.marketing_channels','SELECT') then raise exception 'anon grant'; end if;
  if not exists(select 1 from public.channels where name='legacy') or exists(select 1 from information_schema.columns where table_schema='public' and table_name='channels' and column_name='workspace_id') then raise exception 'legacy changed'; end if;
  if not exists(select 1 from public.marketing_tracking_links where content_version_id is null and workspace_id='00000000-0000-0000-0000-000000000001') then raise exception 'context deletion corrupted workspace'; end if;
end $$;
select 'PG17_SCHEMA_FIXTURE_PASS (synthetic authorization, not hosted acceptance)';
