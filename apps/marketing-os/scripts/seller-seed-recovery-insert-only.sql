-- DEVELOPMENT RECOVERY ONLY; not a migration and never run on Production.
-- Historical version 20261116014116 is immutable. Its conflict UPDATE can
-- overwrite existing evidence/status and reactivate a segment. Do not replay
-- that version against an existing canonical seller. This separate operation
-- is an insert-only alternative for an owner-attested, approved recovery.
-- Preconditions: backup/restore/rollback/security gates PASS; trusted owner
-- attestation and single recovery writer verified outside SQL; within the
-- approved transaction set LOCAL marketing_os.attested_workspace_id and
-- marketing_os.attested_brand_id to the attested UUIDs. These settings bind
-- the intended target, not prove ownership. No automatic migration execution.
-- First qualify with rollback-only rehearsal. Never create missing prerequisites.
do $$
declare
  target_workspace_id uuid;
  target_brand_id uuid;
  workspace_matches bigint;
  attested_workspace_id uuid;
  attested_brand_id uuid;
  brand_matches bigint;
begin
  -- Cooperative writer exclusion in this same transaction; not authorization.
  if not pg_try_advisory_xact_lock(2061206, 40117) then
    raise exception 'Marketing OS recovery writer already active' using errcode = '55P03';
  end if;
  attested_workspace_id := nullif(current_setting('marketing_os.attested_workspace_id', true), '')::uuid;
  attested_brand_id := nullif(current_setting('marketing_os.attested_brand_id', true), '')::uuid;
  if attested_workspace_id is null or attested_brand_id is null then
    raise exception 'owner-attested target IDs required' using errcode = '42501';
  end if;
  select count(*)
    into workspace_matches
  from public.workspaces w
  where w.slug = 'ceo-ai-thailand';

  if workspace_matches = 0 then
    raise exception 'seller hypothesis seed blocked: workspace slug ceo-ai-thailand not found; no workspace or brand rows created' using errcode = 'P0002';
  elsif workspace_matches > 1 then
    raise exception 'seller hypothesis seed blocked: expected exactly one workspace with slug ceo-ai-thailand, found %', workspace_matches;
  else
    select w.id
      into target_workspace_id
    from public.workspaces w
    where w.slug = 'ceo-ai-thailand';

    select count(*)
      into brand_matches
    from public.marketing_brands b
    where b.workspace_id = target_workspace_id
      and b.name = 'CEO AI Thailand';

    if brand_matches = 0 then
      raise exception 'seller hypothesis seed blocked: brand CEO AI Thailand not found in canonical workspace; no brand row created' using errcode = 'P0002';
    elsif brand_matches > 1 then
      raise exception 'seller hypothesis seed blocked: expected exactly one CEO AI Thailand brand in workspace %, found %', target_workspace_id, brand_matches;
    else
      select b.id
        into target_brand_id
      from public.marketing_brands b
      where b.workspace_id = target_workspace_id
        and b.name = 'CEO AI Thailand';

      if target_workspace_id is distinct from attested_workspace_id or target_brand_id is distinct from attested_brand_id then
        raise exception 'owner-attested target does not match canonical workspace and brand' using errcode = '42501';
      end if;
      insert into public.marketing_audience_segments (
        workspace_id,
        brand_id,
        code,
        name,
        description,
        evidence_status,
        active
      )
      values (
        target_workspace_id,
        target_brand_id,
        'seller',
        'เจ้าของที่มีของขายแล้ว แต่ลูกค้าหาไม่เจอ',
        'Pain: การถูกค้นพบและเข้าถึงลูกค้า แตกต่างจาก growth ซึ่งเน้นการเติบโตอย่างมีระบบและลดการพึ่งพาเจ้าของ',
        'hypothesis',
        true
      )
      on conflict (brand_id, code) do nothing;
    end if;
  end if;
end
$$;
