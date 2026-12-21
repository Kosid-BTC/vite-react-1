-- Additive guard candidate; only after source/catalog parity and recovery qualification.
begin;
CREATE OR REPLACE FUNCTION public.release_quota(p_project_key text, p_units integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not is_service_role() then
    raise exception 'คืนโควตาได้จากฝั่ง server เท่านั้น';
  end if;
  if p_units is null or p_units <= 0 then
    raise exception using errcode = '22023', message = 'quota units and limits must be positive';
  end if;

  update youtube_quota
     set used = greatest(used - p_units, 0), updated_at = now()
   where project_key = p_project_key and quota_date = quota_day();
end;
$function$;

CREATE OR REPLACE FUNCTION public.reserve_quota(p_project_key text, p_units integer, p_daily_limit integer DEFAULT 10000)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_day date := quota_day();
  v_used integer;
begin
  if not is_service_role() then
    raise exception 'จองโควตาได้จากฝั่ง server เท่านั้น';
  end if;
  if p_units is null or p_units <= 0 or p_daily_limit is null or p_daily_limit <= 0 then
    raise exception using errcode = '22023', message = 'quota units and limits must be positive';
  end if;

  insert into youtube_quota (project_key, quota_date, used)
  values (p_project_key, v_day, 0)
  on conflict (project_key, quota_date) do nothing;

  -- ล็อกแถวไว้ก่อน กันสอง worker จองพร้อมกันจนเกินเพดาน
  select used into v_used
    from youtube_quota
   where project_key = p_project_key and quota_date = v_day
   for update;

  if v_used + p_units > p_daily_limit then
    return false;
  end if;

  update youtube_quota
     set used = v_used + p_units, updated_at = now()
   where project_key = p_project_key and quota_date = v_day;

  return true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.reserve_quota_for_channel(p_channel_id uuid, p_units integer)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_pinned text;
  v_limit integer;
begin
  if not is_service_role() then
    raise exception 'จองโควตาได้จากฝั่ง server เท่านั้น';
  end if;
  if p_units is null or p_units <= 0 then
    raise exception using errcode = '22023', message = 'quota units and limits must be positive';
  end if;

  select c.quota_project_key into v_pinned
    from channels c where c.id = p_channel_id;

  -- ช่องที่ไม่มีอยู่ต้องฟ้อง ไม่ใช่ตกไปกินโควตาคลังกลางเงียบ ๆ
  -- (ไม่งั้น id ที่พิมพ์ผิดหรือช่องที่ถูกลบแล้วจะเผาโควตาของลูกค้ารายอื่น)
  if not found then
    raise exception 'ไม่พบช่อง %', p_channel_id;
  end if;

  if v_pinned is not null then
    select daily_limit into v_limit from youtube_projects where key = v_pinned;
    -- project ที่ลูกค้าปักหมุดอาจยังไม่ได้ลงทะเบียนในคลัง ใช้เพดานมาตรฐาน
    if reserve_quota(v_pinned, p_units, coalesce(v_limit, 10000)) then
      return v_pinned;
    end if;
    return null;
  end if;

  return reserve_quota_from_pool(p_units);
end;
$function$;

CREATE OR REPLACE FUNCTION public.reserve_quota_from_pool(p_units integer)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_day date := quota_day();
  v_project record;
begin
  if not is_service_role() then
    raise exception 'จองโควตาได้จากฝั่ง server เท่านั้น';
  end if;
  if p_units is null or p_units <= 0 then
    raise exception using errcode = '22023', message = 'quota units and limits must be positive';
  end if;

  for v_project in
    select p.key, p.daily_limit, coalesce(q.used, 0) as used
      from youtube_projects p
      left join youtube_quota q
        on q.project_key = p.key and q.quota_date = v_day
     where p.enabled
     order by coalesce(q.used, 0) asc, p.key asc
  loop
    -- ข้ามตัวที่เห็น ๆ ว่าไม่พออยู่แล้ว ไม่ต้องไปล็อกแถวให้เปลือง
    if v_project.used + p_units > v_project.daily_limit then
      continue;
    end if;

    if reserve_quota(v_project.key, p_units, v_project.daily_limit) then
      return v_project.key;
    end if;
  end loop;

  return null;
end;
$function$;
revoke execute on function public.channel_refresh_token(p_channel_id uuid) from public, anon, authenticated;
grant execute on function public.channel_refresh_token(p_channel_id uuid) to service_role;
revoke execute on function public.claim_job(p_worker_id text, p_kinds text[]) from public, anon, authenticated;
grant execute on function public.claim_job(p_worker_id text, p_kinds text[]) to service_role;
revoke execute on function public.complete_job(p_job_id uuid, p_ok boolean, p_error text) from public, anon, authenticated;
grant execute on function public.complete_job(p_job_id uuid, p_ok boolean, p_error text) to service_role;
revoke execute on function public.defer_job(p_job_id uuid, p_run_after timestamp with time zone, p_reason text) from public, anon, authenticated;
grant execute on function public.defer_job(p_job_id uuid, p_run_after timestamp with time zone, p_reason text) to service_role;
revoke execute on function public.release_quota(p_project_key text, p_units integer) from public, anon, authenticated;
grant execute on function public.release_quota(p_project_key text, p_units integer) to service_role;
revoke execute on function public.reserve_quota(p_project_key text, p_units integer, p_daily_limit integer) from public, anon, authenticated;
grant execute on function public.reserve_quota(p_project_key text, p_units integer, p_daily_limit integer) to service_role;
revoke execute on function public.reserve_quota_for_channel(p_channel_id uuid, p_units integer) from public, anon, authenticated;
grant execute on function public.reserve_quota_for_channel(p_channel_id uuid, p_units integer) to service_role;
revoke execute on function public.reserve_quota_from_pool(p_units integer) from public, anon, authenticated;
grant execute on function public.reserve_quota_from_pool(p_units integer) to service_role;
commit;
