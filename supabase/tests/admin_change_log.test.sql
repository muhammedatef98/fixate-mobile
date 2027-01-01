-- Local test for 20270101080000_admin_change_log.sql.
-- Run with supabase/tests/run.sh (throwaway Postgres, never the live project).
\set ON_ERROR_STOP on
\set QUIET on
set client_min_messages = warning;

do $$ begin
  create role anon; create role authenticated; create role service_role;
exception when duplicate_object then null; end $$;
create schema auth;
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table public.users (id uuid primary key, name text, is_admin boolean default false, account_status text default 'active', is_verified boolean);
create table public.admin_audit_log (actor_id uuid, action text, target_type text, target_id text, details jsonb);
create table public.moderation_logs (actor_id uuid, action text);
create table public.platform_settings (key text primary key, value jsonb, updated_at timestamptz);
create table public.commission_settings (id uuid primary key default gen_random_uuid(), technician_pct numeric);
create table public.pricing_rules (id uuid primary key default gen_random_uuid(), model text, price numeric, active boolean, repair_type text);
create table public.pricing_addons (id uuid, name_ar text, price numeric, active boolean);
create table public.discount_codes (id uuid, code text, discount_type text, discount_value numeric, max_discount numeric, usage_limit int, used_count int, per_user_limit int, expires_at timestamptz, is_active boolean);
create table public.payment_methods (id uuid, name_ar text, enabled boolean, is_coming_soon boolean, show_in_request_step boolean, show_in_payment_page boolean);
create table public.offers (id uuid, title text, discount_pct int, valid_until timestamptz, is_active boolean);
create table public.invoices (id uuid, invoice_number text, status text);
create table public.technician_withdrawals (id uuid, status text, amount numeric);
create table public.technician_wallet_entries (id uuid, amount numeric, kind text);
create table public.technicians (id uuid, full_name text, verification_status text, technician_status text);
create table public.couriers (id uuid, verification_status text, courier_status text);
create table public.user_verifications (id uuid, status text);
create function public.is_admin(uid uuid) returns boolean language sql stable security definer as
  $$ select coalesce((select is_admin from public.users where id = uid), false) $$;
create function public.has_admin_permission(uid uuid, perm text) returns boolean language sql stable security definer as
  $$ select public.is_admin(uid) $$;
alter table public.moderation_logs enable row level security;
grant usage on schema public, auth to authenticated;
grant all on all tables in schema public to authenticated;
revoke all on public.admin_audit_log from authenticated;

\ir ../migrations/20270101080000_admin_change_log.sql
\ir ../migrations/20270101080000_admin_change_log.sql

insert into public.users (id, name, is_admin) values
  ('00000000-0000-0000-0000-00000000000a', 'admin', true), ('00000000-0000-0000-0000-00000000000b', 'customer', false);
insert into public.platform_settings values ('fee', '10', now());
insert into public.discount_codes (id, code, used_count, is_active) values (gen_random_uuid(), 'SAVE', 0, true);
do $$ begin assert (select count(*) from public.admin_audit_log) = 0, 'server jobs are not logged'; end $$;

set role authenticated;
set test.uid = '00000000-0000-0000-0000-00000000000b';
update public.discount_codes set used_count = 1, is_active = false;
set test.uid = '00000000-0000-0000-0000-00000000000a';
update public.platform_settings set updated_at = now();   -- nothing worth recording
update public.discount_codes set used_count = 2;
update public.platform_settings set value = '25' where key = 'fee';
update public.users set account_status = 'blocked', name = 'x' where name = 'customer';
insert into public.pricing_rules (model, price, active) values ('iPhone 15', 300, true);
delete from public.pricing_rules;
reset role;

do $$
declare r record;
begin
  assert (select count(*) from public.admin_audit_log) = 4, 'only real admin changes are logged';
  select * into r from public.admin_audit_log where target_type = 'platform_settings';
  assert r.action = 'data.update' and r.target_id = 'fee' and r.actor_id = '00000000-0000-0000-0000-00000000000a';
  assert r.details = '{"label":"fee","changed":{"value":[10,25]}}'::jsonb, r.details::text;
  select * into r from public.admin_audit_log where target_type = 'users';
  assert r.details = '{"changed":{"account_status":["active","blocked"]}}'::jsonb, r.details::text;
  assert (select array_agg(action order by action) from public.admin_audit_log where target_type = 'pricing_rules') = array['data.delete','data.insert'];
end $$;

set role authenticated;
insert into public.moderation_logs values ('00000000-0000-0000-0000-00000000000a', 'mine');
do $$ begin
  insert into public.moderation_logs values ('00000000-0000-0000-0000-00000000000b', 'forged');
  raise exception 'forged entry accepted';
exception when insufficient_privilege then null; end $$;
reset role;

\ir ../rollback/20270101080000_admin_change_log.sql
do $$ begin assert not exists (select 1 from pg_trigger where tgname = 'log_admin_change_trg'); end $$;
\echo 'admin_change_log: ok'
