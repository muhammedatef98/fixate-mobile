-- Local test for 20270101120000_admin_second_step.sql. Run with supabase/tests/run.sh.
\set ON_ERROR_STOP on
set client_min_messages = warning;
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute 'create role ' || r; end if;
  end loop;
end $$;
create schema auth;
create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('test.jwt', true), '')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
grant usage on schema auth to authenticated;
create table auth.mfa_factors (user_id uuid, status text);
create table public.users (id uuid primary key, is_admin boolean default false);
create table public.platform_settings (key text primary key, value jsonb);
create table public.staff (user_id uuid, perm text);
create table public.delivery_zones (id int);
alter table public.delivery_zones enable row level security;
grant select, insert on public.delivery_zones to authenticated;
create function public._effective_admin_perms(uid uuid) returns setof text language sql stable security definer as
  $$ select perm from public.staff where user_id = uid $$;
create function public.my_admin_permissions() returns text[] language sql stable security definer as $$
  select case when coalesce((select is_admin from public.users where id = auth.uid()), false) then array['full_admin_access']
    else coalesce(array(select public._effective_admin_perms(auth.uid())), array[]::text[]) end $$;
\ir ../migrations/20270101120000_admin_second_step.sql

\set owner '''00000000-0000-4000-8000-000000000001'''
\set agent '''00000000-0000-4000-8000-000000000002'''
\set buyer '''00000000-0000-4000-8000-000000000003'''
insert into public.users values (:owner, true), (:agent, false), (:buyer, false);
insert into public.staff values (:agent, 'support_management');

create function pg_temp.expect(label text, got text, want text) returns void language plpgsql as
  $$ begin if got is distinct from want then raise exception '%: got %, want %', label, got, want; end if; end $$;
create function pg_temp.login(u text, aal text) returns void language sql as
  $$ select set_config('test.jwt', json_build_object('sub', u, 'aal', aal)::text, false) $$;

-- Nobody has an authenticator yet: nothing changes, the screens offer it.
select pg_temp.login(:owner, 'aal1');
select pg_temp.expect('owner before setup', public.is_admin(:owner)::text, 'true');
select pg_temp.expect('owner is offered setup', public.my_second_step(), 'setup');
select pg_temp.login(:buyer, 'aal1');
select pg_temp.expect('customer is not staff', public.my_second_step(), 'none');
select pg_temp.expect('customer is not admin', public.is_admin(:buyer)::text, 'false');

-- A half-finished setup does not lock anyone out.
insert into auth.mfa_factors values (:owner, 'unverified');
select pg_temp.login(:owner, 'aal1');
select pg_temp.expect('unverified factor', public.is_admin(:owner)::text, 'true');

-- With a working authenticator the password alone is refused.
insert into auth.mfa_factors values (:owner, 'verified'), (:agent, 'verified');
select pg_temp.expect('owner password only', public.is_admin(:owner)::text, 'false');
select pg_temp.expect('owner permission, password only', public.has_admin_permission(:owner, 'billing_management')::text, 'false');
select pg_temp.expect('owner is asked for the code', public.my_second_step(), 'code');
select set_config('test.jwt', json_build_object('sub', :owner)::text, false);
select pg_temp.expect('a token without a level', public.is_admin(:owner)::text, 'false');
do $$ begin
  set local role authenticated;
  insert into public.delivery_zones values (1);
  raise exception 'zone written without the second step';
exception when insufficient_privilege then null; end $$;
select pg_temp.login(:owner, 'aal2');
select pg_temp.expect('owner with code', public.is_admin(:owner)::text, 'true');
select pg_temp.expect('owner is through', public.my_second_step(), 'ok');
set role authenticated;
insert into public.delivery_zones values (1);
reset role;

-- Limited staff follow the same rule and gain nothing from it.
select pg_temp.login(:agent, 'aal1');
select pg_temp.expect('agent password only', public.has_admin_permission(:agent, 'support_management')::text, 'false');
select pg_temp.login(:agent, 'aal2');
select pg_temp.expect('agent with code', public.has_admin_permission(:agent, 'support_management')::text, 'true');
select pg_temp.expect('agent is still not an admin', public.is_admin(:agent)::text, 'false');
select pg_temp.login(:buyer, 'aal2');
select pg_temp.expect('a code does not make an admin', public.is_admin(:buyer)::text, 'false');

-- Questions about someone else, and the server's own jobs, are unaffected.
select pg_temp.expect('asked by another person', public.is_admin(:owner)::text, 'true');
select set_config('test.jwt', '', false);
select pg_temp.expect('asked by the server', public.is_admin(:owner)::text, 'true');

-- Once it is required, an admin without an authenticator is refused too.
delete from auth.mfa_factors;
insert into public.platform_settings values ('admin_second_step_required', 'true');
select pg_temp.login(:owner, 'aal1');
select pg_temp.expect('required and missing', public.is_admin(:owner)::text, 'false');
select pg_temp.expect('must set up', public.my_second_step(), 'required');

do $$ begin
  if has_function_privilege('anon', 'public.my_second_step()', 'execute')
     or has_function_privilege('authenticated', 'public._second_step_ok(uuid)', 'execute') then
    raise exception 'grants are too wide';
  end if;
end $$;
\ir ../rollback/20270101120000_admin_second_step.sql
select pg_temp.expect('after rollback', public.is_admin(:owner)::text, 'true');
