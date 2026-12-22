-- Development candidate: explicit authorization-denied SQLSTATE; preserve membership predicate and ACL.
begin;
create or replace function public.list_members(p_workspace uuid)
returns table (user_id uuid, email text, role text, created_at timestamptz)
language plpgsql security definer set search_path = public, auth as $$
begin
  if not public.is_member(p_workspace) then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;
  return query
    select m.user_id, u.email::text, m.role, m.created_at
    from public.workspace_members m
    join auth.users u on u.id = m.user_id
    where m.workspace_id = p_workspace
    order by m.created_at;
end;
$$;
revoke execute on function public.list_members(uuid) from anon, public;
grant execute on function public.list_members(uuid) to authenticated;
commit;
