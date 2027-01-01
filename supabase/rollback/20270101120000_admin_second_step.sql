-- Undoes 20270101120000_admin_second_step.sql. Redeploy the previous push-dispatch,
-- notify-segment and send-technician-approval-email first: the new ones call my_second_step().
create or replace function public.is_admin(uid uuid)
returns boolean language sql stable security definer set search_path to 'public'
as $function$
  select
    coalesce((select u.is_admin from public.users u where u.id = uid), false)
    or exists (
      select 1 from public._effective_admin_perms(uid) p where p = 'full_admin_access'
    );
$function$;
create or replace function public.has_admin_permission(uid uuid, perm text)
returns boolean language sql stable security definer set search_path to 'public'
as $function$
  select
    coalesce((select u.is_admin from public.users u where u.id = uid), false)
    or exists (
      select 1 from public._effective_admin_perms(uid) p
      where p = 'full_admin_access' or p = perm
    );
$function$;
drop function if exists public.my_second_step();
drop function if exists public._second_step_ok(uuid);
drop policy if exists delivery_zones_admin_write on public.delivery_zones;
create policy delivery_zones_admin_write on public.delivery_zones for all
  using (exists (select 1 from public.users where users.id = (select auth.uid()) and users.is_admin = true));
