-- A stolen password or SMS code must not be enough to run the service.
-- Once an admin has an authenticator app, the database answers "not an admin"
-- until the session has passed the second step. Every policy and function
-- already asks is_admin() or has_admin_permission(), so both checks live there.

-- Only judges a person's own request. The server's jobs, and questions about
-- someone else, get the plain answer.
create or replace function public._second_step_ok(uid uuid)
returns boolean language sql stable security definer set search_path to ''
as $function$
  select uid is distinct from auth.uid()
    or coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
    or not (
      exists (select 1 from auth.mfa_factors f where f.user_id = uid and f.status = 'verified')
      -- Turned on after every admin has set theirs up; then having none is refused too.
      or exists (select 1 from public.platform_settings s
                 where s.key = 'admin_second_step_required' and s.value = 'true'::jsonb)
    );
$function$;
revoke all on function public._second_step_ok(uuid) from public, anon, authenticated;

create or replace function public.is_admin(uid uuid)
returns boolean language sql stable security definer set search_path to 'public'
as $function$
  select case when
    coalesce((select u.is_admin from public.users u where u.id = uid), false)
    or exists (
      select 1 from public._effective_admin_perms(uid) p where p = 'full_admin_access'
    )
  then public._second_step_ok(uid) else false end;
$function$;

create or replace function public.has_admin_permission(uid uuid, perm text)
returns boolean language sql stable security definer set search_path to 'public'
as $function$
  select case when
    coalesce((select u.is_admin from public.users u where u.id = uid), false)
    or exists (
      select 1 from public._effective_admin_perms(uid) p
      where p = 'full_admin_access' or p = perm
    )
  then public._second_step_ok(uid) else false end;
$function$;

-- What the admin screens should ask the signed-in person for:
-- none (not staff), setup (should add an authenticator), required (must add one),
-- code (has one, must type its code), ok.
create or replace function public.my_second_step()
returns text language sql stable security definer set search_path to ''
as $function$
  select case
    when cardinality(public.my_admin_permissions()) = 0 then 'none'
    when coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2' then 'ok'
    when exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified') then 'code'
    when public._second_step_ok(auth.uid()) then 'setup'
    else 'required' end;
$function$;
revoke all on function public.my_second_step() from public, anon;
grant execute on function public.my_second_step() to authenticated;

-- The one policy that read users.is_admin directly and so skipped the check.
drop policy if exists delivery_zones_admin_write on public.delivery_zones;
create policy delivery_zones_admin_write on public.delivery_zones for all to authenticated
  using (public.is_admin((select auth.uid()))) with check (public.is_admin((select auth.uid())));
